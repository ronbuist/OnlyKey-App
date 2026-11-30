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
}

const TABS: readonly KeybarTab[] = ['setup', 'slots', 'keys', 'backup', 'firmware', 'preferences', 'advanced', 'tools'];

declare global {
  interface Window {
    keybarTrayState?: () => KeybarTrayState;
    keybarShowTab?: (tab: string) => boolean;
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
  };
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
}
