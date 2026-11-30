import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  KEYBAR_ARCH,
  appleString,
  attachedDevice,
  copyIntoVolume,
  checkArchitecture,
  codesignArgs,
  dmgCommands,
  dmgTool,
  finderLayoutScript,
  hasHardenedRuntime,
} from '../../scripts/keybarMac.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('KeyBar macOS build', () => {
  it('builds for Apple Silicon only', () => {
    expect(KEYBAR_ARCH).toBe('arm64');
    expect(() => checkArchitecture('/x/KeyBar', 'arm64', vi.fn(() => 'arm64'))).not.toThrow();
    expect(() => checkArchitecture('/x/KeyBar', 'arm64', vi.fn(() => 'x86_64'))).toThrow(/Expected a arm64 build/);
  });

  it('signs ad-hoc with the Hardened Runtime by default', () => {
    expect(codesignArgs({}, '/e.plist')).toEqual({
      identity: '-',
      hardened: true,
      args: ['--force', '--deep', '--sign', '-', '--options', 'runtime', '--entitlements', '/e.plist'],
    });
  });

  it('CODESIGN_IDENTITY and HARDENED_RUNTIME=0 change that', () => {
    const r = codesignArgs({ CODESIGN_IDENTITY: 'Developer ID Application: Ron', HARDENED_RUNTIME: '0' }, '/e.plist');
    expect(r).toMatchObject({ identity: 'Developer ID Application: Ron', hardened: false });
    expect(r.args).not.toContain('runtime');
  });

  it('recognises the runtime flag in codesign -dv output', () => {
    expect(hasHardenedRuntime('CodeDirectory v=20500 size=1 flags=0x10002(adhoc,runtime) hashes=1')).toBe(true);
    expect(hasHardenedRuntime('CodeDirectory v=20400 size=1 flags=0x2(adhoc) hashes=1')).toBe(false);
    expect(hasHardenedRuntime('')).toBe(false);
  });

  it('escapes AppleScript strings in the Finder layout script', () => {
    expect(appleString('a"b\\c')).toBe('"a\\"b\\\\c"');
    const script = finderLayoutScript('/tmp/my "mount"', 'KeyBar.app');
    expect(script).toContain('POSIX file "/tmp/my \\"mount\\""');
    expect(script).toContain('set position of item "KeyBar.app" of dmgFolder to {130, 110}');
    expect(script).toContain('set position of item "LICENSE.txt" of dmgFolder to {240, 255}');
  });

  it('uses the same entitlements as the official app', () => {
    const plist = fs.readFileSync(path.join(rootDir, 'resources', 'osx', 'entitlements.plist'), 'utf8');
    for (const key of [
      'com.apple.security.cs.allow-jit',
      'com.apple.security.cs.allow-unsigned-executable-memory',
      'com.apple.security.cs.disable-library-validation',
    ]) {
      expect(plist).toContain(`<key>${key}</key>`);
    }
  });

  it('uses diskutil image from macOS 14 on, hdiutil before', () => {
    expect(dmgTool('27.2.1')).toBe('diskutil');
    expect(dmgTool('14.0')).toBe('diskutil');
    expect(dmgTool('13.6.9')).toBe('hdiutil');
    expect(dmgTool('')).toBe('hdiutil');
  });

  const p = {
    volumeName: 'KeyBar',
    stagingDir: '/w/dmg-root',
    sizeMb: 300,
    rwDmg: '/w/rw.dmg',
    mountPoint: '/w/dmg-mount',
    dmgPath: '/r/KeyBar_1.0.0_arm64.dmg',
  };

  it('diskutil: blank APFS image, attach at the mount point, eject, ULFO', () => {
    const c = dmgCommands('diskutil', p);
    expect(c.create).toEqual(['diskutil', ['image', 'create', 'blank', '--fs', 'APFS', '--volumeName', 'KeyBar', '--size', String(300 * 1024 * 1024), '/w/rw.dmg']]);
    expect(c.copyIn).toBe(true);
    expect(c.attach).toEqual(['diskutil', ['image', 'attach', '--mountPoint', '/w/dmg-mount', '/w/rw.dmg']]);
    expect(c.detach('/dev/disk5', false)).toEqual([['diskutil', ['eject', '/dev/disk5']]]);
    expect(c.detach('/dev/disk5', true)).toEqual([
      ['diskutil', ['unmountDisk', 'force', '/dev/disk5']],
      ['diskutil', ['eject', '/dev/disk5']],
    ]);
    expect(c.convert).toEqual(['diskutil', ['image', 'create', 'from', '--format', 'ULFO', '/w/rw.dmg', '/r/KeyBar_1.0.0_arm64.dmg']]);
  });

  it('hdiutil (macOS 13 and older): unchanged from before', () => {
    const c = dmgCommands('hdiutil', p);
    expect(c.create[1]).toEqual(expect.arrayContaining(['-srcfolder', '/w/dmg-root', '-fs', 'HFS+', '-format', 'UDRW', '-size', '300m']));
    expect(c.copyIn).toBe(false);
    expect(c.detach('/w/dmg-mount', true)).toEqual([['hdiutil', ['detach', '-force', '/w/dmg-mount']]]);
    expect(c.convert[1]).toEqual(expect.arrayContaining(['convert', '-format', 'UDZO']));
  });

  it('reads the device from attach output', () => {
    expect(attachedDevice('/dev/disk7\tGUID_partition_scheme\t\n/dev/disk8s1\t41504653-0000\t/w/dmg-mount')).toBe('/dev/disk7');
    expect(attachedDevice('')).toBeNull();
  });

  it('recreates the Applications shortcut as a link instead of copying what it points to', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-dmg-'));
    try {
      const staging = path.join(tmp, 'staging');
      const volume = path.join(tmp, 'volume');
      const fakeApplications = path.join(tmp, 'Applications');
      fs.mkdirSync(path.join(staging, 'KeyBar.app'), { recursive: true });
      fs.mkdirSync(volume);
      fs.mkdirSync(path.join(fakeApplications, 'Numbers.app'), { recursive: true });
      fs.writeFileSync(path.join(staging, 'LICENSE.txt'), 'license');
      fs.symlinkSync(fakeApplications, path.join(staging, 'Applications'));

      const copy = vi.fn();
      copyIntoVolume(staging, volume, copy);

      expect(copy.mock.calls.map(([src]) => path.basename(src)).sort()).toEqual(['KeyBar.app', 'LICENSE.txt']);
      const link = path.join(volume, 'Applications');
      expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(link)).toBe(fakeApplications);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
