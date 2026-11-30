import { beforeEach, describe, expect, it } from 'vitest';
import { useDeviceStore } from '../../store/useDeviceStore';
import { DeviceType } from '../../api/device/types';
import { keybarShowTab, keybarTrayState, registerKeybarTrayHost } from '../keybarTrayHost';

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
    });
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
  });
});
