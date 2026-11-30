/**
 * KeyBar: macOS build steps used by release.mjs (ported from 0.2.0's
 * tasks/release_osx.js).
 *
 * - arm64 only (no universal build)
 * - ad-hoc code signing with the Hardened Runtime, using the same entitlements
 *   as the official OnlyKey App (resources/osx/entitlements.plist), checked on
 *   the app and every NW.js helper app
 *     CODESIGN_IDENTITY="Developer ID Application: …"  sign with a real identity
 *     HARDENED_RUNTIME=0                               sign without the Hardened Runtime
 * - a compact DMG: app on the left, Applications on the right, LICENSE.txt
 *   below them, laid out once by Finder (needs permission for the terminal to
 *   control Finder; without it the DMG gets Finder's default layout)
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const KEYBAR_ARCH = 'arm64';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

/** Fails unless the app's executable is built for `arch`. */
export function checkArchitecture(executable, arch = KEYBAR_ARCH, exec = run) {
  const archs = exec('lipo', ['-archs', executable]);
  console.log(`Executable architecture(s): ${archs}`);
  if (!archs.split(/\s+/).includes(arch)) {
    throw new Error(`Expected a ${arch} build, but ${path.basename(executable)} is "${archs}".`);
  }
}

/** codesign arguments for the app, from the environment. */
export function codesignArgs(env, entitlements) {
  const identity = env.CODESIGN_IDENTITY || '-';
  const hardened = env.HARDENED_RUNTIME !== '0';
  const args = ['--force', '--deep', '--sign', identity];
  if (hardened) args.push('--options', 'runtime', '--entitlements', entitlements);
  return { identity, hardened, args };
}

/** True when `codesign -dv` output shows the Hardened Runtime flag. */
export function hasHardenedRuntime(codesignDetails) {
  return /flags=0x[0-9a-f]*\([^)]*\bruntime\b[^)]*\)/.test(String(codesignDetails || ''));
}

/** Every NW.js helper app in the bundle, once (the framework is reachable through symlinks). */
function helperApps(appDir) {
  const found = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (!entry.isDirectory()) continue;
      if (entry.name.endsWith('.app') && path.basename(dir) === 'Helpers') found.add(fs.realpathSync(full));
      else walk(full);
    }
  };
  walk(path.join(appDir, 'Contents', 'Frameworks'));
  return [...found];
}

/**
 * Changing Info.plist and adding app.nw invalidates NW.js's own signature, and
 * Apple Silicon Macs refuse to start unsigned arm64 code, so the bundle is signed
 * again: ad-hoc ("-") unless CODESIGN_IDENTITY is set. With the Hardened Runtime
 * (like the official app) other programs cannot inject code into KeyBar or attach
 * a debugger to it.
 */
export function signMacApp(appDir, { entitlements, env = process.env } = {}) {
  const { identity, hardened, args } = codesignArgs(env, entitlements);
  console.log(`Code signing with identity "${identity}"${hardened ? ', Hardened Runtime' : ' (no Hardened Runtime)'}…`);
  run('codesign', [...args, appDir]);
  run('codesign', ['--verify', '--deep', '--strict', appDir]);
  if (!hardened) return;

  const helpers = helperApps(appDir);
  for (const bundle of [appDir, ...helpers]) {
    // codesign -dv writes its details to stderr
    const details = spawnSync('codesign', ['-dv', bundle], { encoding: 'utf8' }).stderr || '';
    if (!hasHardenedRuntime(details)) throw new Error(`Hardened Runtime is not set on ${bundle}`);
  }
  console.log(
    `Hardened Runtime set on the app and ${helpers.length} helper apps: ` +
      helpers.map((h) => path.basename(h, '.app')).join(', '),
  );
}

// DMG window layout: a compact window with the app on the left, the Applications
// shortcut on the right and the license centred below them (Finder coordinates,
// icon centres).
export const DMG_LAYOUT = {
  window: { width: 480, height: 380 },
  iconSize: 96,
  app: [130, 110],
  applications: [350, 110],
  license: [240, 255],
};

/** An AppleScript string literal: quotes and backslashes escaped, so a path or name cannot break out of it. */
export function appleString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function finderLayoutScript(mountPoint, appName, layout = DMG_LAYOUT) {
  const [x, y] = [200, 160]; // where the window opens on screen
  return `
    tell application "Finder"
      set dmgFolder to (POSIX file ${appleString(mountPoint)} as alias)
      open dmgFolder
      set w to container window of dmgFolder
      set current view of w to icon view
      set toolbar visible of w to false
      set statusbar visible of w to false
      set bounds of w to {${x}, ${y}, ${x + layout.window.width}, ${y + layout.window.height}}
      set opts to icon view options of w
      set arrangement of opts to not arranged
      set icon size of opts to ${layout.iconSize}
      set text size of opts to 13
      set position of item ${appleString(appName)} of dmgFolder to {${layout.app.join(', ')}}
      set position of item "Applications" of dmgFolder to {${layout.applications.join(', ')}}
      set position of item "LICENSE.txt" of dmgFolder to {${layout.license.join(', ')}}
      update dmgFolder without registering applications
      delay 1
      close w
    end tell`;
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * macOS 27 deprecates hdiutil in favour of `diskutil image`. `diskutil image`
 * can attach images since macOS 13 and create them since macOS 14, so it is
 * used from macOS 14 on; older versions keep hdiutil.
 */
export function dmgTool(productVersion) {
  const major = parseInt(String(productVersion || '').split('.')[0], 10);
  return Number.isFinite(major) && major >= 14 ? 'diskutil' : 'hdiutil';
}

/**
 * The four steps of a DMG build, as argument lists (pure, unit-tested):
 * create a writable image, attach it at `mountPoint`, detach it, and convert
 * it into the compressed read-only DMG.
 *
 * diskutil: a blank APFS image that the files are copied into (`create from
 * <folder>` leaves no room for Finder's .DS_Store), compressed as ULFO (LZFSE,
 * diskutil's default). hdiutil: an HFS+ image made from the folder, UDZO.
 */
export function dmgCommands(tool, { volumeName, stagingDir, sizeMb, rwDmg, mountPoint, dmgPath }) {
  if (tool === 'diskutil') {
    return {
      create: ['diskutil', ['image', 'create', 'blank', '--fs', 'APFS', '--volumeName', volumeName, '--size', String(sizeMb * 1024 * 1024), rwDmg]],
      copyIn: true,
      attach: ['diskutil', ['image', 'attach', '--mountPoint', mountPoint, rwDmg]],
      // `diskutil eject` has no force option: unmount by force first, then eject.
      detach: (target, force) =>
        force ? [['diskutil', ['unmountDisk', 'force', target]], ['diskutil', ['eject', target]]] : [['diskutil', ['eject', target]]],
      convert: ['diskutil', ['image', 'create', 'from', '--format', 'ULFO', rwDmg, dmgPath]],
    };
  }
  return {
    create: ['hdiutil', ['create', '-volname', volumeName, '-srcfolder', stagingDir, '-fs', 'HFS+', '-format', 'UDRW', '-size', `${sizeMb}m`, '-ov', rwDmg]],
    copyIn: false,
    attach: ['hdiutil', ['attach', rwDmg, '-readwrite', '-noverify', '-noautoopen', '-mountpoint', mountPoint]],
    detach: (target, force) => [['hdiutil', force ? ['detach', '-force', target] : ['detach', target]]],
    convert: ['hdiutil', ['convert', rwDmg, '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-o', dmgPath]],
  };
}

/**
 * Copies the staged DMG contents into the mounted volume. Symbolic links (the
 * Applications shortcut) are recreated as links: ditto would follow a link
 * given as its source and copy the whole /Applications folder.
 */
export function copyIntoVolume(staging, volume, copy = (src, dest) => run('ditto', [src, dest])) {
  for (const name of fs.readdirSync(staging)) {
    const src = path.join(staging, name);
    const dest = path.join(volume, name);
    if (fs.lstatSync(src).isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(src), dest);
    else copy(src, dest);
  }
}

/** The image's /dev node from attach output (e.g. "/dev/disk5\t…"), or null. */
export function attachedDevice(output) {
  const match = /\/dev\/disk\d+/.exec(String(output || ''));
  return match ? match[0] : null;
}

function detach(commands, target) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      for (const command of commands.detach(target, attempt === 5)) run(...command);
      return;
    } catch {
      sleepSync(1000); // Finder may still be busy with the volume
    }
  }
}

/**
 * Builds the DMG: a writable image that Finder lays out once (stored in the
 * image's .DS_Store), then compressed read-only. Uses `diskutil image` on
 * macOS 14 and later, hdiutil before that.
 */
export function buildKeybarDmg({ appDir, volumeName, dmgPath, licensePath, workDir }) {
  const appName = path.basename(appDir);
  const staging = path.join(workDir, 'dmg-root');
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  run('ditto', [appDir, path.join(staging, appName)]);
  fs.symlinkSync('/Applications', path.join(staging, 'Applications'));
  // The license must accompany binary distributions (LICENSE.txt, clause 2).
  fs.copyFileSync(licensePath, path.join(staging, 'LICENSE.txt'));

  const tool = dmgTool(run('sw_vers', ['-productVersion']));
  const rwDmg = path.join(workDir, 'rw.dmg');
  const mountPoint = path.join(workDir, 'dmg-mount');
  // Room for the files plus APFS / HFS+ overhead and Finder's .DS_Store.
  const sizeMb = parseInt(run('du', ['-sm', staging]).split(/\s+/)[0], 10) + 50;
  const commands = dmgCommands(tool, { volumeName, stagingDir: staging, sizeMb, rwDmg, mountPoint, dmgPath });

  console.log(`Building DMG with ${tool === 'diskutil' ? 'diskutil image' : 'hdiutil'}…`);
  fs.rmSync(rwDmg, { force: true });
  run(...commands.create);

  // diskutil creates the mount point itself (and removes it on eject); hdiutil wants it to exist.
  fs.rmSync(mountPoint, { recursive: true, force: true });
  if (tool === 'hdiutil') fs.mkdirSync(mountPoint, { recursive: true });
  const device = attachedDevice(run(...commands.attach));
  try {
    if (commands.copyIn) copyIntoVolume(staging, mountPoint);
    try {
      run('osascript', ['-e', finderLayoutScript(mountPoint, appName)]);
      console.log('DMG window arranged.');
    } catch (err) {
      console.warn(
        'Could not arrange the DMG window with Finder (allow the terminal to control Finder in ' +
          'System Settings > Privacy & Security > Automation to get the custom layout). ' +
          'Using the default layout.\n' + (err.stderr || err.message),
      );
    }
    run('sync', []);
  } finally {
    detach(commands, device || mountPoint);
  }

  fs.rmSync(dmgPath, { force: true });
  run(...commands.convert);
  fs.rmSync(rwDmg, { force: true });
  console.log(`DMG ready: ${dmgPath}`);
  return dmgPath;
}
