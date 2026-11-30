import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const uw = require(path.join(rootDir, 'keybarUnlockWindow.cjs'));

const gone = { connected: false };
const locked = (extra = {}) => ({ connected: true, known: true, duo: true, initialized: true, locked: true, ...extra });
const unlocked = () => locked({ locked: false });
const ctx = (extra = {}) => ({ windowOpen: false, mainVisible: false, handledThisInsertion: false, ...extra });

describe('decide', () => {
  it('opens when a locked key is plugged in and the main window is closed', () => {
    expect(uw.decide(gone, locked(), ctx())).toEqual({ action: 'open', newInsertion: true });
  });

  it('leaves it to the main window when that is open', () => {
    expect(uw.decide(gone, locked(), ctx({ mainVisible: true })).action).toBe('none');
  });

  it('does not reopen after Not now until the key is plugged in again', () => {
    expect(uw.decide(locked(), locked(), ctx({ handledThisInsertion: true })).action).toBe('none');
    expect(uw.decide(gone, locked(), ctx({ handledThisInsertion: true })).action).toBe('open');
  });

  it('closes on unlock and on removal; updates while open and locked', () => {
    expect(uw.decide(locked(), unlocked(), ctx({ windowOpen: true })).action).toBe('close');
    expect(uw.decide(locked(), gone, ctx({ windowOpen: true })).action).toBe('close');
    expect(uw.decide(locked(), locked({ pinProblem: 'incorrect' }), ctx({ windowOpen: true })).action).toBe('update');
  });

  it('waits until the device type is known', () => {
    expect(uw.decide(gone, locked({ known: false }), ctx()).action).toBe('none');
  });

  it('opens the main window once for setup or firmware update mode', () => {
    expect(uw.decide(gone, locked({ initialized: false }), ctx()).action).toBe('show-main');
    expect(uw.decide(gone, locked({ bootloader: true }), ctx()).action).toBe('show-main');
    expect(uw.decide(locked({ bootloader: true }), locked({ bootloader: true }), ctx({ handledThisInsertion: true })).action).toBe('none');
  });

  it('leaves config mode to the main window', () => {
    expect(uw.decide(gone, locked({ configMode: true }), ctx()).action).toBe('none');
  });
});

describe('createUnlockWindowController', () => {
  function setup(opts = {}) {
    const listeners = new Map();
    const page = { initUnlock: vi.fn(), updateUnlock: vi.fn() };
    const win = {
      window: page,
      on: vi.fn((event, cb) => listeners.set(event, cb)),
      close: vi.fn(() => listeners.get('closed')?.()),
      show: vi.fn(),
      focus: vi.fn(),
    };
    const nwApi = { Window: { open: vi.fn((url, options, cb) => cb(win)) } };
    const deps = {
      nwApi,
      unlockUrl: () => 'chrome-extension://abc/dist/keybar/unlock.html',
      isMainVisible: () => !!opts.mainVisible,
      showMainWindow: vi.fn(),
      submitPin: vi.fn(async () => true),
    };
    const controller = uw.createUnlockWindowController(deps);
    return { controller, deps, nwApi, win, page, listeners };
  }

  it('opens the window, hands over the bridge and the state, and closes on unlock', async () => {
    const { controller, nwApi, win, page, listeners, deps } = setup();
    controller.onState(locked());
    expect(nwApi.Window.open).toHaveBeenCalledTimes(1);
    const [url, options] = nwApi.Window.open.mock.calls[0];
    expect(url).toBe('chrome-extension://abc/dist/keybar/unlock.html');
    expect(options).toMatchObject({ id: 'keybar-unlock', show_in_taskbar: false, height: 255 });
    listeners.get('loaded')();
    expect(page.updateUnlock).toHaveBeenCalledWith({ duo: true, pinProblem: null });

    const bridge = page.initUnlock.mock.calls[0][0];
    await expect(bridge.submitPin('123456')).resolves.toBe(true);
    expect(deps.submitPin).toHaveBeenCalledWith('123456');

    controller.onState(locked({ pinProblem: 'incorrect' }));
    expect(page.updateUnlock).toHaveBeenLastCalledWith({ duo: true, pinProblem: 'incorrect' });

    controller.onState(unlocked());
    expect(win.close).toHaveBeenCalledWith(true);
    expect(controller.isOpen()).toBe(false);
  });

  it('Not now keeps it closed until the key is plugged in again; the menu still opens it', () => {
    const { controller, nwApi, page, listeners } = setup();
    controller.onState(locked());
    listeners.get('loaded')();
    page.initUnlock.mock.calls[0][0].notNow();
    controller.onState(locked());
    expect(nwApi.Window.open).toHaveBeenCalledTimes(1);
    controller.openFromMenu();
    expect(nwApi.Window.open).toHaveBeenCalledTimes(2);
    controller.onState(gone);
    controller.onState(locked());
    expect(nwApi.Window.open).toHaveBeenCalledTimes(3);
  });

  it('Open KeyBar closes it and shows the main window', () => {
    const { controller, page, listeners, deps, win } = setup();
    controller.onState(locked());
    listeners.get('loaded')();
    page.initUnlock.mock.calls[0][0].openMainWindow();
    expect(win.close).toHaveBeenCalled();
    expect(deps.showMainWindow).toHaveBeenCalled();
  });

  it('Unlock… in the menu shows the main window when there is nothing to unlock', () => {
    const { controller, nwApi, deps } = setup();
    controller.onState(unlocked());
    controller.openFromMenu();
    expect(nwApi.Window.open).not.toHaveBeenCalled();
    expect(deps.showMainWindow).toHaveBeenCalled();
  });

  it('uses the smaller window for a classic OnlyKey', () => {
    const { controller, nwApi } = setup();
    controller.onState(locked({ duo: false }));
    expect(nwApi.Window.open.mock.calls[0][1].height).toBe(200);
  });
});

describe('unlock.html', () => {
  it('has a strict Content Security Policy without inline scripts', () => {
    const html = fs.readFileSync(path.join(rootDir, 'public', 'keybar', 'unlock.html'), 'utf8');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'self'");
    expect(html).not.toContain('unsafe-inline');
    expect(html).not.toMatch(/<script>(?!\s*<\/script>)/);
    expect(html).toContain('<script src="unlock.js"></script>');
  });
});
