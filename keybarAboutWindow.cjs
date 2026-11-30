/**
 * KeyBar: the About window (public/keybar/about.html), as in 0.2.0: version,
 * the note that KeyBar is not endorsed by CryptoTrust, the License and the
 * Third-Party Notices.
 */
'use strict';

/** Only web links open in the browser; anything else from the page is ignored. */
function isWebLink(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * @param {object} deps
 * @param {object} deps.nwApi                 the global `nw`
 * @param {() => string|null} deps.aboutUrl   absolute URL of keybar/about.html
 * @param {(msg: string, data?: object) => void} [deps.log]
 */
function createAboutWindowController(deps) {
  const log = deps.log || (() => {});
  let win = null;
  let opening = false;

  function version() {
    const manifest = (deps.nwApi.App && deps.nwApi.App.manifest) || {};
    return manifest.version_name || manifest.version || '';
  }

  function open() {
    if (win) {
      try {
        win.show();
        win.focus();
      } catch {
        // ignore
      }
      return;
    }
    if (opening) return;
    const url = deps.aboutUrl();
    if (!url) {
      log('about window: no URL');
      return;
    }
    opening = true;
    deps.nwApi.Window.open(
      url,
      {
        id: 'keybar-about',
        title: 'About KeyBar',
        width: 460,
        height: 430,
        resizable: false,
        position: 'center',
        focus: true,
        show: true,
        show_in_taskbar: false,
      },
      (w) => {
        opening = false;
        win = w;
        w.on('loaded', () => {
          if (win !== w) return;
          const page = w.window;
          if (page && typeof page.initAbout === 'function') {
            page.initAbout({
              version: version(),
              openExternal: (link) => {
                if (isWebLink(link)) deps.nwApi.Shell.openExternal(String(link));
              },
              close: () => close(),
            });
          }
          try {
            w.focus();
          } catch {
            // ignore
          }
        });
        w.on('closed', () => {
          if (win === w) win = null;
        });
      },
    );
  }

  function close() {
    const w = win;
    win = null;
    if (!w) return;
    try {
      w.close(true);
    } catch {
      // already closed
    }
  }

  return { open, close, isOpen: () => !!win };
}

module.exports = { isWebLink, createAboutWindowController };
