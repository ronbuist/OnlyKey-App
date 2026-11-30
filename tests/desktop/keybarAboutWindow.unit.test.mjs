import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const about = require(path.join(rootDir, 'keybarAboutWindow.cjs'));

function setup() {
  const listeners = new Map();
  const page = { initAbout: vi.fn() };
  const win = {
    window: page,
    on: vi.fn((event, cb) => listeners.set(event, cb)),
    close: vi.fn(() => listeners.get('closed')?.()),
    show: vi.fn(),
    focus: vi.fn(),
  };
  const nwApi = {
    App: { manifest: { version: '1.0.0', version_name: '1.0.0 (based on OnlyKey App 6.0.0)' } },
    Shell: { openExternal: vi.fn() },
    Window: { open: vi.fn((url, options, cb) => cb(win)) },
  };
  const controller = about.createAboutWindowController({ nwApi, aboutUrl: () => 'chrome-extension://abc/dist/keybar/about.html' });
  return { controller, nwApi, win, page, listeners };
}

describe('About window', () => {
  it('opens once, passes the version, and closes', () => {
    const { controller, nwApi, page, listeners, win } = setup();
    controller.open();
    controller.open();
    expect(nwApi.Window.open).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalled();
    listeners.get('loaded')();
    const bridge = page.initAbout.mock.calls[0][0];
    expect(bridge.version).toBe('1.0.0 (based on OnlyKey App 6.0.0)');
    bridge.close();
    expect(controller.isOpen()).toBe(false);
  });

  it('only opens web links in the browser', () => {
    const { controller, nwApi, page, listeners } = setup();
    controller.open();
    listeners.get('loaded')();
    const bridge = page.initAbout.mock.calls[0][0];
    bridge.openExternal('https://github.com/ronbuist/onlykey-app');
    bridge.openExternal('file:///etc/passwd');
    bridge.openExternal('javascript:alert(1)');
    expect(nwApi.Shell.openExternal.mock.calls).toEqual([['https://github.com/ronbuist/onlykey-app']]);
  });

  it('about.html has a strict CSP and no inline script', () => {
    const html = fs.readFileSync(path.join(rootDir, 'public', 'keybar', 'about.html'), 'utf8');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('unsafe-inline');
    expect(html).toContain('<script src="about.js"></script>');
  });
});

describe('LICENSE.txt and third-party notices', () => {
  it('LICENSE.txt has the KeyBar header above the CryptoTrust license', () => {
    const text = fs.readFileSync(path.join(rootDir, 'LICENSE.txt'), 'utf8');
    expect(text.startsWith('KeyBar\n')).toBe(true);
    expect(text).toContain('not affiliated with or\nendorsed by CryptoTrust LLC');
    expect(text).toContain('Copyright (c) 2017, CryptoTrust LLC.');
  });

  it('lists NW.js and every runtime npm package, with the GPL for OpenPGP.js', async () => {
    const { generateThirdPartyNotices } = await import(path.join(rootDir, 'scripts', 'thirdPartyNotices.mjs'));
    const text = generateThirdPartyNotices();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(text).toContain(`NW.js ${pkg.devDependencies.nw} (MIT)`);
    for (const dep of Object.keys(pkg.dependencies)) expect(text).toMatch(new RegExp(`\\d+\\. ${dep} `));
    expect(text).toContain('GNU GENERAL PUBLIC LICENSE');
    expect(text).not.toContain('does not include a license file; its package.json says: nothing');
  });
});
