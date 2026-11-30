import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ka = require(path.join(rootDir, 'keybarAutostart.cjs'));

const HOME = '/Users/ron';
const AGENTS = `${HOME}/Library/LaunchAgents`;
const KEYBAR_AGENT = `${AGENTS}/KeyBar.plist`;
const EXEC = '/Applications/KeyBar.app/Contents/Frameworks/nwjs Framework.framework/Helpers/nwjs Helper (Renderer).app/Contents/MacOS/nwjs Helper (Renderer)';

/** In-memory file system with just the calls keybarAutostart.cjs makes. */
function memFs(files = {}) {
  const store = new Map(Object.entries(files));
  return {
    store,
    readFileSync(p) {
      if (!store.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return store.get(p);
    },
    writeFileSync(p, text) {
      store.set(p, String(text));
    },
    existsSync(p) {
      return store.has(p);
    },
    unlinkSync(p) {
      store.delete(p);
    },
    mkdirSync() {},
  };
}

function make(files, opts = {}) {
  const fs = memFs(files);
  const autostart = ka.createKeybarAutostart({ execPath: EXEC, homedir: HOME, fs, ...opts });
  return { fs, autostart };
}

// What KeyBar 0.2.0 (auto-launch, useLaunchAgent) left in KeyBar.plist.
const AGENT_0_2_0 = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>KeyBar</string>
<key>ProgramArguments</key><array><string>/Applications/KeyBar.app/Contents/MacOS/KeyBar</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>`;

const OFFICIAL_AGENT = '<plist><string>to.crp.onlykey</string><string>/Applications/OnlyKey App.app</string></plist>';

describe('keybarAutostart helpers', () => {
  it('finds the outer bundle and its executable', () => {
    expect(ka.bundleRoot(EXEC)).toBe('/Applications/KeyBar.app');
    expect(ka.executableFor('/Applications/KeyBar.app')).toBe('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
  });

  it('treats a node_modules NW.js as a development run', () => {
    expect(ka.isPackagedBundle('/Applications/KeyBar.app')).toBe(true);
    expect(ka.isPackagedBundle('/src/keybar/node_modules/nw/nwjs/nwjs.app')).toBe(false);
    expect(ka.isPackagedBundle(null)).toBe(false);
  });

  it('writes a launch agent that starts the executable hidden at login', () => {
    const text = ka.agentPlist('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
    expect(text).toContain('<key>Label</key>\n  <string>KeyBar</string>');
    expect(text).toContain('<string>/Applications/KeyBar.app/Contents/MacOS/KeyBar</string>');
    expect(text).toContain('<string>--hidden</string>');
    expect(text).toContain('<string>--onlykey-autostart</string>');
    expect(text).toContain('<key>RunAtLoad</key>');
    expect(text).not.toContain('/usr/bin/open');
  });

  it('escapes XML in the executable path', () => {
    const text = ka.agentPlist('/Users/a&b/<x>.app/Contents/MacOS/KeyBar');
    expect(text).toContain('/Users/a&amp;b/&lt;x&gt;.app');
    expect(ka.agentIsCurrent(text, '/Users/a&b/<x>.app/Contents/MacOS/KeyBar')).toBe(true);
  });
});

describe('createKeybarAutostart', () => {
  it('enable writes KeyBar.plist; disable removes it; isEnabled follows the file', async () => {
    const { fs, autostart } = make({});
    expect(await autostart.isEnabled()).toBe(false);
    await autostart.enable();
    expect(fs.store.has(KEYBAR_AGENT)).toBe(true);
    expect(await autostart.isEnabled()).toBe(true);
    await autostart.disable();
    expect(fs.store.has(KEYBAR_AGENT)).toBe(false);
    expect(await autostart.isEnabled()).toBe(false);
  });

  it('never touches the official app launch agent', async () => {
    const official = `${AGENTS}/to.crp.onlykey.plist`;
    const { fs, autostart } = make({ [official]: OFFICIAL_AGENT });
    await autostart.enable();
    await autostart.repair();
    await autostart.disable();
    expect(fs.store.get(official)).toBe(OFFICIAL_AGENT);
  });

  it('repair upgrades a 0.2.0 agent in place and keeps autostart on', async () => {
    const { fs, autostart } = make({ [KEYBAR_AGENT]: AGENT_0_2_0 });
    const result = await autostart.repair();
    expect(result).toMatchObject({ changed: true, enabled: true });
    expect(fs.store.get(KEYBAR_AGENT)).toContain('--onlykey-autostart');
  });

  it('repair does not turn autostart on when there is no agent', async () => {
    const { fs, autostart } = make({});
    expect(await autostart.repair()).toMatchObject({ changed: false, enabled: false });
    expect(fs.store.has(KEYBAR_AGENT)).toBe(false);
  });

  it('repair leaves a current agent alone', async () => {
    const current = ka.agentPlist('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
    const { fs, autostart } = make({ [KEYBAR_AGENT]: current });
    expect(await autostart.repair()).toMatchObject({ changed: false, enabled: true });
    expect(fs.store.get(KEYBAR_AGENT)).toBe(current);
  });

  it('repair points the agent at a moved copy of KeyBar', async () => {
    const old = ka.agentPlist('/Users/ron/Downloads/KeyBar.app/Contents/MacOS/KeyBar');
    const { fs, autostart } = make({ [KEYBAR_AGENT]: old });
    await autostart.repair();
    expect(fs.store.get(KEYBAR_AGENT)).toContain('<string>/Applications/KeyBar.app/Contents/MacOS/KeyBar</string>');
  });

  it('removes the 0.1.x "OnlyKey Menu Bar" agent', async () => {
    const oldAgent = `${AGENTS}/OnlyKey Menu Bar.plist`;
    const { fs, autostart } = make({ [oldAgent]: '<plist/>' });
    const result = await autostart.repair();
    expect(result.removed).toEqual(['OnlyKey Menu Bar.plist']);
    expect(fs.store.has(oldAgent)).toBe(false);
  });

  it('does not write anything when writes are off (tests)', async () => {
    const { fs, autostart } = make({ [KEYBAR_AGENT]: AGENT_0_2_0 }, { allowWrites: false });
    await autostart.repair();
    await autostart.enable();
    await autostart.disable();
    expect(fs.store.get(KEYBAR_AGENT)).toBe(AGENT_0_2_0);
  });

  it('does not register a development NW.js at login', async () => {
    const { fs, autostart } = make({}, { execPath: '/src/keybar/node_modules/nw/nwjs/nwjs.app/Contents/MacOS/nwjs' });
    expect(autostart.packaged).toBe(false);
    await autostart.enable();
    expect(fs.store.has(KEYBAR_AGENT)).toBe(false);
  });

  it("is not removed by the official app's launch-agent cleanup", () => {
    const official = require(path.join(rootDir, 'loginAutostart.cjs'));
    const text = ka.agentPlist('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
    expect(
      official.shouldRemoveMacAgent('KeyBar.plist', text, {
        label: 'to.crp.onlykey',
        bundlePath: '/Applications/OnlyKey App.app',
        devMode: false,
      }),
    ).toBe(false);
  });

  it('first run: no marker and no agent; enabling or disabling ends it', async () => {
    const DATA = '/Users/ron/Library/Application Support/KeyBar/Default';
    const marker = `${DATA}/${ka.CHOICE_MARKER}`;
    const { fs, autostart } = make({}, { dataDir: DATA });
    expect(autostart.isFirstRun()).toBe(true);
    await autostart.enable();
    expect(fs.store.has(marker)).toBe(true);
    expect(autostart.isFirstRun()).toBe(false);

    const second = make({}, { dataDir: DATA });
    await second.autostart.disable();
    expect(second.autostart.isFirstRun()).toBe(false);
  });

  it('first run: an existing (0.2.0) agent means the choice was already made', () => {
    const DATA = '/data';
    const { fs, autostart } = make({ [KEYBAR_AGENT]: AGENT_0_2_0 }, { dataDir: DATA });
    expect(autostart.isFirstRun()).toBe(false);
    expect(fs.store.has(`${DATA}/${ka.CHOICE_MARKER}`)).toBe(true);
  });

  it('first run: never true without a settings folder', () => {
    const { autostart } = make({});
    expect(autostart.isFirstRun()).toBe(false);
  });

  /** Fake /usr/bin/xattr: -p throws when the attribute is missing, -d removes it. */
  function fakeXattr(quarantined) {
    return vi.fn(([flag, name, file]) => {
      expect(name).toBe(ka.QUARANTINE);
      if (!quarantined.has(file)) throw new Error('No such xattr');
      if (flag === '-d') quarantined.delete(file);
    });
  }

  it('repair removes quarantine from a current agent (launchd refuses quarantined plists)', async () => {
    const current = ka.agentPlist('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
    const quarantined = new Set([KEYBAR_AGENT]);
    const { fs, autostart } = make({ [KEYBAR_AGENT]: current }, { xattr: fakeXattr(quarantined) });
    expect(await autostart.repair()).toMatchObject({ changed: true, enabled: true });
    expect(quarantined.has(KEYBAR_AGENT)).toBe(false);
    expect(fs.store.get(KEYBAR_AGENT)).toBe(current);
  });

  it('enable writes an agent without quarantine', async () => {
    const quarantined = new Set();
    const xattr = vi.fn(([flag, , file]) => {
      // Simulate LSFileQuarantineEnabled: whatever was just written is quarantined once.
      if (flag === '-p' && !quarantined.has(`seen:${file}`)) {
        quarantined.add(`seen:${file}`);
        return;
      }
      if (flag === '-p') throw new Error('No such xattr');
    });
    const { autostart } = make({}, { xattr });
    await autostart.enable();
    expect(xattr).toHaveBeenCalledWith(['-d', ka.QUARANTINE, KEYBAR_AGENT]);
  });

  it('repair leaves an unquarantined current agent alone', async () => {
    const current = ka.agentPlist('/Applications/KeyBar.app/Contents/MacOS/KeyBar');
    const xattr = fakeXattr(new Set());
    const { autostart } = make({ [KEYBAR_AGENT]: current }, { xattr });
    expect(await autostart.repair()).toMatchObject({ changed: false, enabled: true });
    expect(xattr.mock.calls.some(([flag]) => flag === '-d')).toBe(false);
  });

  it('is marked as the KeyBar implementation for desktopBg.cjs', () => {
    const { autostart } = make({});
    expect(autostart.keybar).toBe(true);
    expect(autostart.name).toBe('KeyBar');
  });
});
