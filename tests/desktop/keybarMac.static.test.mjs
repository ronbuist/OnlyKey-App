import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  KEYBAR_ARCH,
  appleString,
  checkArchitecture,
  codesignArgs,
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
});
