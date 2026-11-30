/**
 * KeyBar: the small unlock window (public/keybar/unlock.html), as in 0.2.0.
 *
 * - Opens by itself when a set-up OnlyKey is plugged in locked and the main
 *   window is not open (the main window has its own lock screen).
 * - "Unlock OnlyKey…" in the menu opens it at any time while the key is locked.
 * - Closes by itself once the key is unlocked or removed.
 * - "Not now" closes it until the key is plugged in again.
 * - A key in firmware update mode or one that still needs setup opens the main
 *   window instead (once per insertion), where that work is done.
 *
 * The window never talks to the key. A DUO PIN typed there goes to the main
 * page (keybarUnlock in src/desktop/keybarTrayHost.ts), which sends it through
 * OnlyKeyDevice like LockScreen.tsx does. Nothing here logs or keeps the PIN.
 */
'use strict';

const WINDOW_WIDTH = 380;
const HEIGHT_DUO = 255;
const HEIGHT_CLASSIC = 200;

/** The key is set up and locked: the unlock window has something to do. */
function wantsUnlock(s) {
  return !!(s && s.connected && s.known && s.locked && s.initialized && !s.bootloader);
}

/** Setup or a firmware update: work for the main window. */
function wantsMainWindow(s) {
  return !!(s && s.connected && s.known && (s.bootloader || !s.initialized));
}

/**
 * What to do on a state change (pure, unit-tested).
 * @param {object} prev  previous device state (or null)
 * @param {object} next  new device state
 * @param {{ windowOpen: boolean, mainVisible: boolean, handledThisInsertion: boolean }} ctx
 * @returns {{ action: 'open' | 'close' | 'show-main' | 'update' | 'none', newInsertion: boolean }}
 */
function decide(prev, next, ctx) {
  const newInsertion = !!(next && next.connected) && !(prev && prev.connected);
  const handled = newInsertion ? false : ctx.handledThisInsertion;

  if (!next || !next.connected) return { action: ctx.windowOpen ? 'close' : 'none', newInsertion };
  if (wantsMainWindow(next)) {
    if (ctx.windowOpen) return { action: 'close', newInsertion };
    if (!handled && !ctx.mainVisible) return { action: 'show-main', newInsertion };
    return { action: 'none', newInsertion };
  }
  if (!wantsUnlock(next) || next.configMode) {
    // Unlocked (or config mode, which the main window handles).
    return { action: ctx.windowOpen ? 'close' : 'none', newInsertion };
  }
  if (ctx.windowOpen) return { action: 'update', newInsertion };
  if (!handled && !ctx.mainVisible) return { action: 'open', newInsertion };
  return { action: 'none', newInsertion };
}

/**
 * @param {object} deps
 * @param {object} deps.nwApi                 the global `nw`
 * @param {() => string|null} deps.unlockUrl  absolute URL of keybar/unlock.html
 * @param {() => boolean} deps.isMainVisible
 * @param {() => void} deps.showMainWindow
 * @param {(pin: string) => Promise<boolean>} deps.submitPin
 * @param {(msg: string, data?: object) => void} [deps.log]
 */
function createUnlockWindowController(deps) {
  const log = deps.log || (() => {});
  let win = null;
  let opening = false;
  let ready = false;
  let prev = null;
  let current = null;
  let handledThisInsertion = false;

  function push() {
    if (!win || !ready || !current) return;
    try {
      const page = win.window;
      if (page && typeof page.updateUnlock === 'function') {
        page.updateUnlock({ duo: !!current.duo, pinProblem: current.pinProblem || null });
      }
    } catch (error) {
      log('unlock window update failed', { error: String(error) });
    }
  }

  function close() {
    const w = win;
    win = null;
    ready = false;
    if (!w) return;
    try {
      w.close(true);
    } catch {
      // already closed
    }
  }

  function open() {
    if (!wantsUnlock(current)) return;
    handledThisInsertion = true;
    if (win) {
      try {
        win.show();
        win.focus();
      } catch {
        // ignore
      }
      push();
      return;
    }
    if (opening) return;
    const url = deps.unlockUrl();
    if (!url) {
      log('unlock window: no URL, showing the main window');
      deps.showMainWindow();
      return;
    }
    opening = true;
    deps.nwApi.Window.open(
      url,
      {
        id: 'keybar-unlock',
        title: 'Unlock OnlyKey',
        width: WINDOW_WIDTH,
        height: current.duo ? HEIGHT_DUO : HEIGHT_CLASSIC,
        resizable: false,
        position: 'center',
        focus: true,
        show: true,
        show_in_taskbar: false,
      },
      (w) => {
        opening = false;
        // The key may have been unlocked or removed while the window was opening.
        if (!wantsUnlock(current)) {
          try {
            w.close(true);
          } catch {
            // ignore
          }
          return;
        }
        win = w;
        ready = false;
        w.on('loaded', () => {
          if (win !== w) return;
          const page = w.window;
          if (page && typeof page.initUnlock === 'function') {
            page.initUnlock({
              submitPin: (pin) => Promise.resolve(deps.submitPin(String(pin))).then((sent) => sent !== false),
              openMainWindow: () => {
                close();
                deps.showMainWindow();
              },
              notNow: () => close(),
            });
          }
          ready = true;
          push();
          try {
            w.focus();
          } catch {
            // ignore
          }
        });
        w.on('closed', () => {
          if (win === w) {
            win = null;
            ready = false;
          }
        });
      },
    );
  }

  /** Called with every state poll; acts only on what changed. */
  function onState(next) {
    current = next;
    const { action, newInsertion } = decide(prev, next, {
      windowOpen: !!win || opening,
      mainVisible: deps.isMainVisible(),
      handledThisInsertion,
    });
    if (newInsertion) handledThisInsertion = false;
    prev = next;
    if (action === 'open') open();
    else if (action === 'close') close();
    else if (action === 'update') push();
    else if (action === 'show-main') {
      handledThisInsertion = true;
      deps.showMainWindow();
    }
  }

  /** "Unlock OnlyKey…" in the menu: also after "Not now". */
  function openFromMenu() {
    if (!wantsUnlock(current)) {
      deps.showMainWindow();
      return;
    }
    open();
  }

  return { onState, openFromMenu, close, isOpen: () => !!win };
}

module.exports = { wantsUnlock, wantsMainWindow, decide, createUnlockWindowController };
