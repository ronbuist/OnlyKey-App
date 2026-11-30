import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeviceStore } from '../../store/useDeviceStore';
import { DeviceType } from '../../api/device/types';
import { firmwareUpdateFrom, keybarShowTab, keybarTrayState, keybarUnlock, pinProblemFrom, registerKeybarTrayHost } from '../keybarTrayHost';

describe('keybarTrayHost', () => {
  beforeEach(() => {
    useDeviceStore.setState({
      isConnected: true,
      isConnecting: false,
      isLocked: false,
      isConfigMode: false,
      isBootloader: false,
      isInitialized: true,
      deviceType: DeviceType.DUO,
      activeTab: 'setup',
    });
  });

  it('reports an unlocked DUO', () => {
    expect(keybarTrayState()).toEqual({
      connected: true,
      connecting: false,
      locked: false,
      initialized: true,
      bootloader: false,
      configMode: false,
      duo: true,
      known: true,
      pinProblem: null,
      firmwareUpdate: null,
    });
  });

  it('reports newer firmware while it is available or downloaded', () => {
    expect(firmwareUpdateFrom({ phase: 'available', latestVersion: 'v3.0.5-prodp' })).toBe('v3.0.5-prodp');
    expect(firmwareUpdateFrom({ phase: 'ready', latestVersion: null })).toBe('');
    expect(firmwareUpdateFrom({ phase: 'idle', latestVersion: 'v3.0.5-prodp' })).toBeNull();
    expect(firmwareUpdateFrom({ phase: 'up-to-date', latestVersion: 'v3.0.4' })).toBeNull();
  });

  it('maps the store PIN error like LockScreen does', () => {
    expect(pinProblemFrom(null)).toBeNull();
    expect(pinProblemFrom('Incorrect PIN, try again')).toBe('incorrect');
    expect(pinProblemFrom('INITIALIZED-D')).toBe('incorrect');
    expect(pinProblemFrom('Exceeded password attempts')).toBe('max-attempts');
    expect(pinProblemFrom('something else')).toBeNull();
  });

  it('sends a DUO PIN through the device and probes the status', async () => {
    const device = { sendPinDUO: vi.fn(async () => {}), refreshStatus: vi.fn(async () => {}) };
    useDeviceStore.setState({ isLocked: true, device: device as never, pinError: 'Incorrect PIN' });
    await expect(keybarUnlock('123456')).resolves.toBe(true);
    expect(device.sendPinDUO).toHaveBeenCalledWith(['123456'], false);
    expect(device.refreshStatus).toHaveBeenCalled();
    expect(useDeviceStore.getState().pinError).toBeNull();
  });

  it('sends nothing when the key is unlocked, not a DUO, or out of attempts', async () => {
    const device = { sendPinDUO: vi.fn(async () => {}), refreshStatus: vi.fn(async () => {}) };
    useDeviceStore.setState({ isLocked: false, device: device as never });
    await expect(keybarUnlock('1')).resolves.toBe(false);
    useDeviceStore.setState({ isLocked: true, deviceType: DeviceType.CLASSIC });
    await expect(keybarUnlock('1')).resolves.toBe(false);
    useDeviceStore.setState({ deviceType: DeviceType.DUO, pinError: 'Exceeded password attempts' });
    await expect(keybarUnlock('1')).resolves.toBe(false);
    expect(device.sendPinDUO).not.toHaveBeenCalled();
  });

  it('reports a bootloader and an unknown device type', () => {
    useDeviceStore.setState({ deviceType: DeviceType.BOOTLOADER });
    expect(keybarTrayState()).toMatchObject({ bootloader: true, duo: false, known: true });
    useDeviceStore.setState({ deviceType: DeviceType.UNKNOWN });
    expect(keybarTrayState().known).toBe(false);
  });

  it('switches tabs and ignores unknown names', () => {
    expect(keybarShowTab('keys')).toBe(true);
    expect(useDeviceStore.getState().activeTab).toBe('keys');
    expect(keybarShowTab('nonsense')).toBe(false);
    expect(useDeviceStore.getState().activeTab).toBe('keys');
  });

  it('registers both functions on the page window', () => {
    const target = {} as Window;
    registerKeybarTrayHost(target);
    expect(typeof target.keybarTrayState).toBe('function');
    expect(typeof target.keybarShowTab).toBe('function');
    expect(typeof target.keybarUnlock).toBe('function');
  });
});
