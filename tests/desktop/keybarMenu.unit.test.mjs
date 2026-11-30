import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const km = require(path.join(rootDir, 'keybarMenu.cjs'));

const duo = (extra = {}) => ({ connected: true, known: true, duo: true, initialized: true, locked: false, ...extra });

describe('keybarMenu status', () => {
  it('describes each key state like 0.2.0', () => {
    expect(km.describeState(null)).toBe('No OnlyKey connected');
    expect(km.describeState({ connected: false, connecting: true })).toBe('OnlyKey connecting…');
    expect(km.describeState({ connected: true, known: false })).toBe('OnlyKey connecting…');
    expect(km.describeState(duo({ bootloader: true }))).toBe('OnlyKey DUO – firmware update mode');
    expect(km.describeState(duo({ initialized: false }))).toBe('OnlyKey DUO – needs setup');
    expect(km.describeState(duo({ configMode: true }))).toBe('OnlyKey DUO – config mode');
    expect(km.describeState(duo({ locked: true }))).toBe('OnlyKey DUO – locked');
    expect(km.describeState(duo())).toBe('OnlyKey DUO – unlocked');
    expect(km.describeState(duo({ duo: false }))).toBe('OnlyKey – unlocked');
  });

  it('offers Unlock only for a set-up, locked key', () => {
    expect(km.canUnlock(duo({ locked: true }))).toBe(true);
    expect(km.canUnlock(duo())).toBe(false);
    expect(km.canUnlock(duo({ locked: true, initialized: false }))).toBe(false);
    expect(km.canUnlock(duo({ locked: true, bootloader: true }))).toBe(false);
    expect(km.canUnlock({ connected: false })).toBe(false);
  });

  it('enables tab shortcuts by what the window can show', () => {
    expect(km.tabEnabled('tools', null)).toBe(true);
    expect(km.tabEnabled('setup', null)).toBe(false);
    expect(km.tabEnabled('setup', duo({ locked: true }))).toBe(true);
    expect(km.tabEnabled('firmware', duo({ bootloader: true }))).toBe(true);
    expect(km.tabEnabled('slots', duo({ locked: true }))).toBe(false);
    expect(km.tabEnabled('slots', duo())).toBe(true);
  });

  it('greys the icon out only while no key is connected', () => {
    expect(km.iconKind(null)).toBe('disconnected');
    expect(km.iconKind(duo({ locked: true }))).toBe('locked');
    expect(km.iconKind(duo())).toBe('connected');
  });

  it('turns the icon orange and adds a menu line while newer firmware is available', () => {
    expect(km.firmwareUpdateLabel(duo({ firmwareUpdate: 'v3.0.5-prodp' }))).toBe('New firmware available (v3.0.5-prodp)\u2026');
    expect(km.firmwareUpdateLabel(duo({ firmwareUpdate: '3.0.5' }))).toBe('New firmware available (v3.0.5)\u2026');
    expect(km.firmwareUpdateLabel(duo({ firmwareUpdate: '' }))).toBe('New firmware available\u2026');
    expect(km.firmwareUpdateLabel(duo())).toBeNull();
    expect(km.firmwareUpdateLabel({ connected: false, firmwareUpdate: 'v3.0.5' })).toBeNull();
    expect(km.iconKind(duo({ firmwareUpdate: 'v3.0.5' }))).toBe('update');
    // Locked still shows the padlock: unlocking comes first.
    expect(km.iconKind(duo({ locked: true, firmwareUpdate: 'v3.0.5' }))).toBe('locked');
    expect(km.menuSignature(duo())).not.toBe(km.menuSignature(duo({ firmwareUpdate: 'v3.0.5' })));
  });

  it('changes the signature only when the menu would change', () => {
    expect(km.menuSignature(duo())).toBe(km.menuSignature({ ...duo(), connecting: true }));
    expect(km.menuSignature(duo())).not.toBe(km.menuSignature(duo({ locked: true })));
    expect(km.menuSignature(duo(), [true])).not.toBe(km.menuSignature(duo(), [false]));
  });
});

describe('buildKeybarMenu', () => {
  function fakeNw() {
    class Menu {
      constructor() {
        this.items = [];
      }
      append(item) {
        this.items.push(item);
      }
    }
    class MenuItem {
      constructor(opts) {
        Object.assign(this, { enabled: true }, opts);
      }
    }
    return { Menu, MenuItem };
  }

  const actions = () => ({ unlock: vi.fn(), open: vi.fn(), showTab: vi.fn(), about: vi.fn(), quit: vi.fn() });

  it('has the 0.2.0 layout', () => {
    const { labels } = km.buildKeybarMenu(fakeNw(), { state: duo(), settingsItems: [], actions: actions() });
    expect(labels).toEqual([
      'OnlyKey DUO – unlocked',
      'Unlock OnlyKey…',
      'Open KeyBar',
      'Slots…',
      'Keys…',
      'Backup / Restore…',
      'Firmware…',
      'Preferences…',
      'Advanced…',
      'Tools…',
      'Setup…',
      'App Settings',
      'About KeyBar',
      'Quit KeyBar',
    ]);
  });

  it('the firmware line sits under the status and opens the Firmware tab', () => {
    const a = actions();
    const { menu, labels } = km.buildKeybarMenu(fakeNw(), { state: duo({ firmwareUpdate: 'v3.0.5' }), settingsItems: [], actions: a });
    expect(labels.slice(0, 3)).toEqual(['OnlyKey DUO \u2013 unlocked', 'New firmware available (v3.0.5)\u2026', 'Unlock OnlyKey\u2026']);
    menu.items.find((item) => item.label === 'New firmware available (v3.0.5)\u2026').click();
    expect(a.showTab).toHaveBeenCalledWith('firmware');
  });

  it('wires the clicks and puts the settings in a submenu', () => {
    const a = actions();
    const setting = { label: 'Start KeyBar at login' };
    const { menu } = km.buildKeybarMenu(fakeNw(), { state: duo({ locked: true }), settingsItems: [setting], actions: a });
    const byLabel = (label) => menu.items.find((item) => item.label === label);
    expect(byLabel('OnlyKey DUO – locked').enabled).toBe(false);
    byLabel('Unlock OnlyKey…').click();
    byLabel('Keys…').click();
    byLabel('Quit KeyBar').click();
    expect(a.unlock).toHaveBeenCalled();
    expect(a.showTab).toHaveBeenCalledWith('keys');
    expect(a.quit).toHaveBeenCalled();
    expect(byLabel('Quit KeyBar')).toMatchObject({ key: 'q', modifiers: 'cmd' });
    expect(byLabel('App Settings').submenu.items).toEqual([setting]);
  });
});
