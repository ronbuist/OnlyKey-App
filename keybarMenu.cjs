/**
 * KeyBar: the menu-bar menu and icon state (macOS).
 *
 *   OnlyKey DUO – unlocked          (status, not clickable)
 *   ─────────
 *   Unlock OnlyKey…                 (only while a set-up key is locked)
 *   Open KeyBar
 *   ─────────
 *   Slots… Keys… Backup / Restore… Firmware… Preferences… Advanced… Tools… Setup…
 *   ─────────
 *   App Settings ▸                  (start at login, firmware update check)
 *   About KeyBar
 *   ─────────
 *   Quit KeyBar                     ⌘Q
 *
 * The device state lives in the React page (useDeviceStore). The page
 * registers window.keybarTrayState() and window.keybarShowTab(tab)
 * (src/desktop/keybarTrayHost.ts); desktopBg.cjs polls the state and rebuilds
 * this menu only when it changed. A menu is rebuilt and reassigned, never
 * patched in place (docs/desktop-tray.md).
 */
'use strict';

const PRODUCT_NAME = 'KeyBar';

/** Tab id, menu label. Same order as 0.2.0. */
const TAB_ITEMS = [
  ['slots', 'Slots…'],
  ['keys', 'Keys…'],
  ['backup', 'Backup / Restore…'],
  ['firmware', 'Firmware…'],
  ['preferences', 'Preferences…'],
  ['advanced', 'Advanced…'],
  ['tools', 'Tools…'],
  ['setup', 'Setup…'],
];

/** Before the page has reported anything: same as no key connected. */
const NO_DEVICE = Object.freeze({
  connected: false,
  connecting: false,
  locked: true,
  initialized: true,
  bootloader: false,
  configMode: false,
  duo: false,
  known: false,
  pinProblem: null,
});

/** Accepts whatever the page reported and returns a clean snapshot. */
function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return { ...NO_DEVICE };
  return {
    connected: !!raw.connected,
    connecting: !!raw.connecting,
    locked: raw.locked !== false,
    initialized: raw.initialized !== false,
    bootloader: !!raw.bootloader,
    configMode: !!raw.configMode,
    duo: !!raw.duo,
    known: !!raw.known,
    pinProblem: raw.pinProblem === 'incorrect' || raw.pinProblem === 'max-attempts' ? raw.pinProblem : null,
  };
}

function deviceName(s) {
  return s.duo ? 'OnlyKey DUO' : 'OnlyKey';
}

/** The status line at the top of the menu (and the icon tooltip). */
function describeState(raw) {
  const s = normalizeState(raw);
  if (!s.connected) return s.connecting ? 'OnlyKey connecting…' : 'No OnlyKey connected';
  if (!s.known) return 'OnlyKey connecting…';
  if (s.bootloader) return `${deviceName(s)} – firmware update mode`;
  if (!s.initialized) return `${deviceName(s)} – needs setup`;
  if (s.configMode) return `${deviceName(s)} – config mode`;
  if (s.locked) return `${deviceName(s)} – locked`;
  return `${deviceName(s)} – unlocked`;
}

/** Unlock… is only useful for a set-up key that is locked. */
function canUnlock(raw) {
  const s = normalizeState(raw);
  return s.connected && s.known && s.locked && s.initialized && !s.bootloader;
}

/** A set-up, unlocked key: the tabs that need one are usable. */
function isUsable(s) {
  return s.connected && s.known && !s.locked && s.initialized && !s.bootloader;
}

/**
 * Which tab shortcuts are enabled. Tools works without a key; Setup and
 * Firmware are for any connected key (setup, bootloader); the rest need an
 * unlocked key, otherwise the window would only show the lock screen.
 */
function tabEnabled(tab, raw) {
  const s = normalizeState(raw);
  if (tab === 'tools') return true;
  if (tab === 'setup' || tab === 'firmware') return s.connected;
  return isUsable(s);
}

/**
 * Which menu-bar icon to show: greyed out while no key is connected (0.2.0),
 * with a padlock while a set-up key is locked, the plain key once unlocked.
 */
function iconKind(raw) {
  const s = normalizeState(raw);
  if (!s.connected) return 'disconnected';
  return canUnlock(s) ? 'locked' : 'connected';
}

/** Changes only when something visible in the menu or icon changes. */
function menuSignature(raw, extra = []) {
  const s = normalizeState(raw);
  return JSON.stringify([describeState(s), canUnlock(s), TAB_ITEMS.map(([tab]) => tabEnabled(tab, s)), iconKind(s), ...extra]);
}

/**
 * Builds the menu with nw.Menu / nw.MenuItem.
 * @param {object} nwApi  the global `nw`
 * @param {object} opts
 * @param {object} opts.state          device snapshot from the page
 * @param {object[]} opts.settingsItems  nw.MenuItems for the App Settings submenu
 * @param {{ unlock: Function, open: Function, showTab: Function, about: Function, quit: Function }} opts.actions
 * @returns {{ menu: object, labels: string[] }}
 */
function buildKeybarMenu(nwApi, opts) {
  const s = normalizeState(opts.state);
  const actions = opts.actions;
  const menu = new nwApi.Menu();
  const labels = [];
  const add = (item) => {
    menu.append(item);
    if (item.label) labels.push(item.label);
  };
  const separator = () => menu.append(new nwApi.MenuItem({ type: 'separator' }));

  add(new nwApi.MenuItem({ label: describeState(s), enabled: false }));
  separator();
  add(new nwApi.MenuItem({ label: 'Unlock OnlyKey…', enabled: canUnlock(s), click: () => actions.unlock() }));
  add(new nwApi.MenuItem({ label: `Open ${PRODUCT_NAME}`, click: () => actions.open() }));
  separator();
  for (const [tab, label] of TAB_ITEMS) {
    add(new nwApi.MenuItem({ label, enabled: tabEnabled(tab, s), click: () => actions.showTab(tab) }));
  }
  separator();
  const settingsMenu = new nwApi.Menu();
  for (const item of opts.settingsItems || []) settingsMenu.append(item);
  add(new nwApi.MenuItem({ label: 'App Settings', submenu: settingsMenu }));
  add(new nwApi.MenuItem({ label: `About ${PRODUCT_NAME}`, click: () => actions.about() }));
  separator();
  add(new nwApi.MenuItem({ label: `Quit ${PRODUCT_NAME}`, key: 'q', modifiers: 'cmd', click: () => actions.quit() }));
  return { menu, labels };
}

module.exports = {
  PRODUCT_NAME,
  TAB_ITEMS,
  NO_DEVICE,
  normalizeState,
  describeState,
  canUnlock,
  tabEnabled,
  iconKind,
  menuSignature,
  buildKeybarMenu,
};
