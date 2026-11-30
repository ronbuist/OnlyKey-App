import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('desktop bootstrap static checks', () => {
  it('index.html boots desktopBg from the main window', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    expect(html).toContain("require(require('path').join(appRoot, 'desktopBg.cjs'))");
    expect(html).toContain('desktopApi.start()');
    expect(html).toContain('launchedHiddenToTray');
    expect(html).toContain('shouldKeepWindowHidden');
    expect(html).toContain('NW desktop bootstrap');
  });

  it('desktopInject.js also starts desktopBg as a secondary path', () => {
    const inject = fs.readFileSync(path.join(rootDir, 'desktopInject.js'), 'utf8');
    expect(inject).toContain('desktopBg.cjs');
    expect(inject).toContain('desktop.start');
    expect(inject).toContain('applyLaunchVisibility');
    expect(inject).toContain('shouldKeepWindowHidden');
  });

  it('desktopInject.js prefers a relative require so Finder launches still boot', () => {
    const inject = fs.readFileSync(path.join(rootDir, 'desktopInject.js'), 'utf8');
    expect(inject).toContain("require('./desktopBg.cjs')");
  });

  it('KeyBar: Info.plist does not quarantine the files the app writes', () => {
    // With LSFileQuarantineEnabled the launch agent KeyBar writes gets
    // com.apple.quarantine, and launchd refuses to load it (error 5).
    const plist = fs.readFileSync(path.join(rootDir, 'resources', 'osx', 'Info.plist'), 'utf8');
    expect(plist).not.toContain('LSFileQuarantineEnabled');
  });

  it('KeyBar: menu-bar mode hides the Dock icon at runtime, not with LSUIElement', () => {
    const plist = fs.readFileSync(path.join(rootDir, 'resources', 'osx', 'Info.plist'), 'utf8');
    const shell = fs.readFileSync(path.join(rootDir, 'desktopBg.cjs'), 'utf8');
    expect(plist).not.toMatch(/LSUIElement|LSBackgroundOnly/);
    expect(shell).toContain('const keybarMenuBarOnly = osx;');
    expect(shell).toContain('setShowInTaskbar(false)');
  });

  it('macOS Info.plist uses a unique bundle id', () => {
    const plist = fs.readFileSync(path.join(rootDir, 'resources', 'osx', 'Info.plist'), 'utf8');
    expect(plist).toContain('net.buist.keybar');
    expect(plist).not.toContain('com.intel.nw');
  });

  it('explains the System Events prompt in the Mac plist and the confirm dialog', () => {
    const purpose = 'OnlyKey uses this once to remove login items left by older versions, so the app starts once in the tray.';
    const plist = fs.readFileSync(path.join(rootDir, 'resources', 'osx', 'Info.plist'), 'utf8');
    const dialog = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LoginItemAccessHost.tsx'), 'utf8');
    const shell = fs.readFileSync(path.join(rootDir, 'desktopBg.cjs'), 'utf8');
    // KeyBar never asks System Events for Login Items (keybarAutostart.cjs), so
    // its Info.plist has no purpose string for that prompt.
    expect(plist).not.toContain('<key>NSAppleEventsUsageDescription</key>');
    expect(shell).toContain('createKeybarAutostart');
    expect(dialog).toContain(purpose);
    expect(dialog).toContain('ConfirmDialog');
    expect(shell).toContain('onlykeyAskLoginItemAccess');
    expect(shell).toContain('appPageWindow');
    expect(shell).not.toContain('document.createElement');
    expect(shell).toContain('skipLoginItems');
    expect(shell).toContain('shouldDeferMacLoginItems');
  });

  it('linux launcher asks a running instance to show unless autostart is hidden', () => {
    const launch = fs.readFileSync(path.join(rootDir, 'resources', 'linux', 'onlykey-launch'), 'utf8');
    expect(launch).toContain('tray-command.json');
    expect(launch).toContain('--hidden');
    expect(launch).toContain('request_show');
  });

  it('KeyBar menu-bar icons are 36x36 px marked as 144 dpi (18 pt, Retina)', () => {
    // Without the 144 dpi mark macOS draws a 36 px icon at 36 pt: twice the size.
    for (const icon of ['keybar-tray.png', 'keybar-tray-disconnected.png', 'keybar-tray-locked.png', 'keybar-tray-update.png']) {
      const png = fs.readFileSync(path.join(rootDir, 'resources', 'keybar', icon));
      expect(png.readUInt32BE(16), `${icon} width`).toBe(36);
      expect(png.readUInt32BE(20), `${icon} height`).toBe(36);
      const phys = png.indexOf('pHYs');
      expect(phys, `${icon} has no pHYs (dpi) chunk`).toBeGreaterThan(0);
      const pxPerMetre = png.readUInt32BE(phys + 4);
      expect(Math.round(pxPerMetre * 0.0254), `${icon} dpi`).toBe(144);
    }
  });

  it("KeyBar: Chromium's on-device AI model service is switched off", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const args = pkg['chromium-args'];
    // Chromium uses only the last --disable-features, so keep everything in one.
    expect(args.match(/--disable-features=/g)).toHaveLength(1);
    expect(args).toMatch(/--disable-features=\S*\bOptimizationGuideOnDeviceModel\b/);
    expect(args).toMatch(/--disable-features=\S*\bCalculateNativeWinOcclusion\b/);
  });

  it('KeyBar: the sidebar shows KeyBar, not the OnlyKey logo (LICENSE.txt clauses 4 and 5)', () => {
    const app = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
    expect(app).not.toMatch(/onlykey-logo/i);
    expect(app).toContain('keybar-brand');
    expect(app).toContain('./keybar/keybar-icon.png');
    expect(fs.existsSync(path.join(rootDir, 'public', 'images', 'onlykey-logo_full.png'))).toBe(false);
    expect(fs.existsSync(path.join(rootDir, 'public', 'keybar', 'keybar-icon.png'))).toBe(true);
  });

  it('KeyBar: on macOS its temp folders are its own, not the official app\'s', () => {
    const shell = fs.readFileSync(path.join(rootDir, 'desktopBg.cjs'), 'utf8');
    expect(shell).toContain("return os.platform() === 'darwin' ? keybarName : upstreamName;");
    expect(shell).not.toMatch(/'\.config', 'OnlyKey', 'app-tmp'/);
    expect(shell).not.toMatch(/os\.tmpdir\(\), 'onlykey-app'/);
  });

  it('tray icon assets exist', () => {
    for (const icon of ['keybar-tray.png', 'keybar-tray-disconnected.png', 'keybar-tray-locked.png', 'keybar-tray-update.png']) {
      expect(fs.existsSync(path.join(rootDir, 'resources', 'keybar', icon))).toBe(true);
    }
  });

  it('package.json boots tray from inject_js_start (nw-tray-example pattern)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(pkg['bg-script']).toBeUndefined();
    expect(pkg.window?.inject_js_start).toBe('desktopInject.js');
    expect(pkg.window?.show).toBe(false);
    expect(pkg.devDependencies?.nw).toBe('0.121.0');
    expect(pkg.scripts?.['verify:tray']).toBe('node scripts/verify-tray.mjs');
    expect(fs.existsSync(path.join(rootDir, 'desktopBg.cjs'))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, 'desktopInject.js'))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, 'docs', 'desktop-tray.md'))).toBe(true);
    expect(fs.readFileSync(path.join(rootDir, 'desktopBg.cjs'), 'utf8')).toContain(
      'docs/desktop-tray.md'
    );
  });

  it('built dist/index.html preserves the NW desktop bootstrap', () => {
    const distIndex = path.join(rootDir, 'dist', 'index.html');
    expect(fs.existsSync(distIndex), 'dist/index.html missing — run npm run build').toBe(true);
    const html = fs.readFileSync(distIndex, 'utf8');
    expect(html).toContain("require(require('path').join(appRoot, 'desktopBg.cjs'))");
    expect(html).toContain('desktopApi.start()');
  });
});