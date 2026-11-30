/**
 * KeyBar: start at login with its own launch agent.
 *
 *   ~/Library/LaunchAgents/KeyBar.plist  (label "KeyBar")
 *   → /Applications/KeyBar.app/Contents/MacOS/KeyBar --hidden --onlykey-autostart
 *
 * This replaces loginAutostart.cjs on macOS, because that module manages the
 * official app: it writes to.crp.onlykey.plist, deletes every other launch agent
 * that mentions to.crp.onlykey or "OnlyKey App.app", deletes Login Items through
 * System Events and removes "OnlyKey App" tiles from the Dock. KeyBar runs next
 * to the official app and must not touch any of that.
 *
 * KeyBar 0.2.0 wrote the same file (label and path), so an existing 0.2.0
 * setting carries over. KeyBar 0.1.x ("OnlyKey Menu Bar") used another file,
 * which is removed. No Login Items, no AppleScript, no permission prompts.
 *
 * The agent starts the executable itself, not `open -gj`: that is what 0.2.0
 * did, and it works. KeyBar has no Dock icon, so the Dock-tile problem that
 * made the official app switch to `open` does not apply.
 *
 * launchd refuses an agent whose plist has the com.apple.quarantine attribute
 * ("Refusing to execute/trust quarantined program/file", error 5 from
 * launchctl). An app with LSFileQuarantineEnabled in its Info.plist gets that
 * attribute on every file it writes, so KeyBar's Info.plist no longer sets it,
 * the agent is written as a new file, and any quarantine attribute is removed;
 * repair() fixes an agent that already has it.
 *
 * Autostart is on after the first launch (0.2.0 behaviour), until the user
 * turns it off. "First launch" is remembered with a marker file in KeyBar's
 * settings folder (nw.App.dataPath): the desktop shell runs in NW.js's Node
 * context, which has no access to the page's localStorage.
 *
 * Exposes the subset of the loginAutostart.cjs interface that desktopBg.cjs
 * uses: repair, enable, disable, isEnabled, name; plus isFirstRun.
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEYBAR_LABEL = 'KeyBar';
const OLD_AGENT_FILES = ['OnlyKey Menu Bar.plist'];
const AUTOSTART_ARGS = ['--hidden', '--onlykey-autostart'];
const CHOICE_MARKER = 'keybar-autostart-chosen';
const QUARANTINE = 'com.apple.quarantine';

/** The outer .app bundle in a path like /Applications/KeyBar.app/Contents/Frameworks/…. */
function bundleRoot(execPath) {
  const match = /^(.+?\.app)(?:\/|$)/.exec(String(execPath || '').replace(/\\/g, '/'));
  return match ? match[1] : null;
}

/**
 * A development run (npm start) uses node_modules/nw/…/nwjs.app. Starting that
 * at login opens a bare NW.js, so autostart is only offered for a packaged app.
 */
function isPackagedBundle(bundlePath) {
  return !!bundlePath && !bundlePath.includes('/node_modules/');
}

/** The executable that the agent starts: Contents/MacOS/<bundle name without .app>. */
function executableFor(bundlePath) {
  const name = path.posix.basename(bundlePath, '.app');
  return path.posix.join(bundlePath, 'Contents', 'MacOS', name);
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function agentPlist(executable, label = KEYBAR_LABEL) {
  const args = [executable, ...AUTOSTART_ARGS].map((arg) => `    <string>${xmlEscape(arg)}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(label)}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
</dict>
</plist>
`;
}

/** True when an existing agent already starts this executable with the autostart arguments. */
function agentIsCurrent(text, executable) {
  const body = String(text || '');
  return body.includes(`<string>${xmlEscape(executable)}</string>`) && AUTOSTART_ARGS.every((arg) => body.includes(arg));
}

/**
 * @param {{ execPath?: string, homedir?: string, dataDir?: string, fs?: typeof fs, allowWrites?: boolean,
 *           xattr?: (args: string[]) => void }} options  xattr: runs /usr/bin/xattr (throws on failure)
 */
function createKeybarAutostart(options = {}) {
  const execPath = options.execPath || process.execPath;
  const fileSystem = options.fs || fs;
  const home = options.homedir || os.homedir();
  const allowWrites = options.allowWrites !== false;
  const bundlePath = bundleRoot(execPath);
  const packaged = isPackagedBundle(bundlePath);
  const executable = bundlePath ? executableFor(bundlePath) : null;
  const agentsDir = path.join(home, 'Library', 'LaunchAgents');
  const agentPath = path.join(agentsDir, `${KEYBAR_LABEL}.plist`);
  const markerPath = options.dataDir ? path.join(options.dataDir, CHOICE_MARKER) : null;
  const xattr =
    options.xattr ||
    (process.platform === 'darwin' ? (args) => execFileSync('/usr/bin/xattr', args, { stdio: 'ignore' }) : null);

  /** The file carries com.apple.quarantine, which makes launchd refuse it. */
  function isQuarantined(file) {
    if (!xattr) return false;
    try {
      xattr(['-p', QUARANTINE, file]);
      return true;
    } catch {
      return false;
    }
  }

  function clearQuarantine(file) {
    if (!xattr || !isQuarantined(file)) return;
    try {
      xattr(['-d', QUARANTINE, file]);
    } catch (error) {
      console.warn('KeyBar: could not remove the quarantine attribute from', file, error);
    }
  }

  /** Remembers that autostart has been set once (by default or by the user). */
  function markChosen() {
    if (!allowWrites || !markerPath) return;
    try {
      fileSystem.mkdirSync(path.dirname(markerPath), { recursive: true });
      fileSystem.writeFileSync(markerPath, 'KeyBar turned autostart on or off at least once.\n', 'utf8');
    } catch (error) {
      console.warn('KeyBar: could not write', markerPath, error);
    }
  }

  /**
   * Nothing has been chosen yet: no marker and no agent (an agent means
   * 0.2.0 or the user already turned autostart on).
   */
  function isFirstRun() {
    if (!markerPath) return false;
    try {
      if (fileSystem.existsSync(markerPath)) return false;
    } catch {
      return false;
    }
    if (readAgent() !== null) {
      markChosen();
      return false;
    }
    return true;
  }

  function readAgent() {
    try {
      return fileSystem.readFileSync(agentPath, 'utf8');
    } catch {
      return null;
    }
  }

  function removeOldAgents() {
    if (!allowWrites) return [];
    const removed = [];
    for (const file of OLD_AGENT_FILES) {
      const target = path.join(agentsDir, file);
      try {
        if (fileSystem.existsSync(target)) {
          fileSystem.unlinkSync(target);
          removed.push(file);
        }
      } catch (error) {
        console.warn('KeyBar: could not remove old launch agent', target, error);
      }
    }
    return removed;
  }

  /** A new file (an overwritten one keeps its attributes), without quarantine. */
  function writeAgent() {
    fileSystem.mkdirSync(agentsDir, { recursive: true });
    try {
      if (fileSystem.existsSync(agentPath)) fileSystem.unlinkSync(agentPath);
    } catch {
      // writeFileSync below reports a real problem
    }
    fileSystem.writeFileSync(agentPath, agentPlist(executable), { encoding: 'utf8', mode: 0o644 });
    clearQuarantine(agentPath);
  }

  function isEnabled() {
    return Promise.resolve(readAgent() !== null);
  }

  /**
   * Keep an existing agent pointing at this copy of KeyBar (it was moved, or
   * it is a 0.2.0 agent without the autostart arguments). Never turns
   * autostart on by itself: no agent means the user turned it off.
   */
  function repair() {
    return Promise.resolve().then(() => {
      const removed = removeOldAgents();
      const text = readAgent();
      if (text === null) return { changed: removed.length > 0, enabled: false, removed };
      if (!allowWrites || !packaged || (agentIsCurrent(text, executable) && !isQuarantined(agentPath))) {
        return { changed: removed.length > 0, enabled: true, removed };
      }
      writeAgent();
      return { changed: true, enabled: true, removed };
    });
  }

  function enable() {
    return Promise.resolve().then(() => {
      if (!allowWrites) return;
      if (!packaged) {
        console.warn('KeyBar: autostart is only available in the packaged app, not in a development run.');
        return;
      }
      removeOldAgents();
      writeAgent();
      markChosen();
    });
  }

  function disable() {
    return Promise.resolve().then(() => {
      if (!allowWrites) return;
      try {
        if (fileSystem.existsSync(agentPath)) fileSystem.unlinkSync(agentPath);
      } catch (error) {
        console.error('KeyBar: could not remove launch agent', agentPath, error);
        throw error;
      }
      markChosen();
    });
  }

  return { repair, enable, disable, isEnabled, isFirstRun, name: KEYBAR_LABEL, keybar: true, agentPath, packaged };
}

module.exports = {
  KEYBAR_LABEL,
  AUTOSTART_ARGS,
  CHOICE_MARKER,
  QUARANTINE,
  bundleRoot,
  isPackagedBundle,
  executableFor,
  agentPlist,
  agentIsCurrent,
  createKeybarAutostart,
};
