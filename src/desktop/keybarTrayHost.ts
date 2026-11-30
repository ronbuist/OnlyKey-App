/**
 * KeyBar: lets the menu-bar menu (keybarMenu.cjs, built by desktopBg.cjs in the
 * desktop shell) read the key's state and open a tab.
 *
 * The document-start shell does not share this page's JavaScript globals, so it
 * reads these functions from the page window (nw.Window.get().window), the same
 * way it reaches LoginItemAccessHost. Only status flags cross over: no labels,
 * PINs or other secrets.
 */
import { useDeviceStore } from '../store/useDeviceStore';
import { useFirmwareUpdateStore } from '../store/useFirmwareUpdateStore';
import { DeviceType } from '../api/device/types';
import { isUninitializedDevice } from '../api/device/deviceTypeFromStatus';

export type KeybarTab = ReturnType<typeof useDeviceStore.getState>['activeTab'];

export interface KeybarTrayState {
  connected: boolean;
  connecting: boolean;
  locked: boolean;
  initialized: boolean;
  bootloader: boolean;
  configMode: boolean;
  duo: boolean;
  /** The device type is known (not still being worked out after plug-in). */
  known: boolean;
  /** The last PIN attempt failed: 'incorrect', or 'max-attempts' until the key is replugged. */
  pinProblem: KeybarPinProblem;
  /**
   * Newer firmware was found (or downloaded and not yet applied): its version,
   * or '' when the version is unknown. null when there is nothing new.
   */
  firmwareUpdate: string | null;
}

/** The firmware check found something newer and the user has not dismissed it. */
export function firmwareUpdateFrom(fw: { phase: string; latestVersion: string | null }): string | null {
  if (fw.phase !== 'available' && fw.phase !== 'ready') return null;
  return fw.latestVersion || '';
}

export type KeybarPinProblem = 'incorrect' | 'max-attempts' | null;

/** Same tests as LockScreen.tsx applies to the store's pinError. */
export function pinProblemFrom(pinError: string | null | undefined): KeybarPinProblem {
  if (!pinError) return null;
  if (pinError.includes('password attempts')) return 'max-attempts';
  if (pinError.includes('Incorrect PIN') || pinError.includes('INITIALIZED-D')) return 'incorrect';
  return null;
}

const TABS: readonly KeybarTab[] = ['setup', 'slots', 'keys', 'backup', 'firmware', 'preferences', 'advanced', 'tools'];

declare global {
  interface Window {
    keybarTrayState?: () => KeybarTrayState;
    keybarShowTab?: (tab: string) => boolean;
    keybarUnlock?: (pin: string) => Promise<boolean>;
  }
}

export function keybarTrayState(): KeybarTrayState {
  const s = useDeviceStore.getState();
  const bootloader = s.isBootloader || s.deviceType === DeviceType.BOOTLOADER;
  return {
    connected: s.isConnected,
    connecting: s.isConnecting,
    locked: s.isLocked,
    initialized: !isUninitializedDevice({ isInitialized: s.isInitialized, deviceType: s.deviceType }),
    bootloader,
    configMode: s.isConfigMode,
    duo: s.deviceType === DeviceType.DUO,
    known: s.deviceType !== DeviceType.UNKNOWN,
    pinProblem: pinProblemFrom(s.pinError),
    firmwareUpdate: firmwareUpdateFrom(useFirmwareUpdateStore.getState()),
  };
}

/**
 * Unlocks an OnlyKey DUO with a PIN typed in KeyBar's small unlock window, the
 * same way LockScreen.tsx does it. The result arrives as a state change
 * (unlocked, or pinProblem). Returns false if nothing was sent. The PIN is
 * never logged or stored.
 */
export async function keybarUnlock(pin: string): Promise<boolean> {
  const s = useDeviceStore.getState();
  const device = s.device;
  if (!device || !pin || !s.isConnected || !s.isLocked || s.deviceType !== DeviceType.DUO) return false;
  if (pinProblemFrom(s.pinError) === 'max-attempts') return false;
  s.clearPinError();
  try {
    await device.sendPinDUO([pin], false);
    // DUO unlock reply is UNLOCKED* on the same request; also probe in case it was missed.
    try {
      await device.refreshStatus();
    } catch {
      // ignore probe errors; statusChange from setPin may already have unlocked
    }
  } catch (err) {
    console.error('KeyBar unlock failed:', err instanceof Error ? err.message : 'unknown error');
  }
  return true;
}

/** Switches the main window to a tab. Returns false for an unknown tab name. */
export function keybarShowTab(tab: string): boolean {
  if (!(TABS as readonly string[]).includes(tab)) return false;
  useDeviceStore.getState().setActiveTab(tab as KeybarTab);
  return true;
}

export function registerKeybarTrayHost(target: Window = window): void {
  target.keybarTrayState = keybarTrayState;
  target.keybarShowTab = keybarShowTab;
  target.keybarUnlock = keybarUnlock;
}
