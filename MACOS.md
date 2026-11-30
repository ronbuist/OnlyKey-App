# KeyBar 1.0 on macOS

KeyBar is an unofficial macOS menu-bar version of the OnlyKey App. Version 1.0 is
built on **OnlyKey App 6.0** (upstream `master` after the 6.0.0 tag), which is a
complete rewrite in React, TypeScript and Vite. KeyBar 0.2.0 was based on
OnlyKey App 5.5.0; none of its code could be carried over as is, so every
feature below was built again in 6.0's structure.

## What KeyBar changes

- **Menu bar only.** No Dock icon and no window at start; the main window only
  opens from the menu. Closing the window hides it (the app keeps running so
  the key's clock is set every time you plug it in); *Quit KeyBar* (⌘Q)
  quits. The Dock icon is hidden at runtime with NW.js's
  `setShowInTaskbar(false)`. Don't use `LSUIElement` in `Info.plist` for this:
  Chromium then crashes at startup, and the release script refuses to build it.
- **Menu-bar icon shows the key's state:** greyed out with no OnlyKey, a key
  with a padlock while it is locked, the plain key once it is unlocked, and an
  orange key while newer firmware is available.
- **New firmware never interrupts you.** 6.0 brings the main window to the
  front when its check finds newer firmware; KeyBar doesn't. The icon turns
  orange and the menu gets a line "New firmware available (vX)…" that opens
  the Firmware tab, where the question is waiting. *Later* in that question
  turns the icon back.
- **The menu:** status (e.g. "OnlyKey DUO – locked"), *Unlock OnlyKey…*,
  *Open KeyBar*, shortcuts to Slots, Keys, Backup / Restore, Firmware,
  Preferences, Advanced, Tools and Setup (enabled when that tab is usable),
  *App Settings* (start at login, firmware update check), *About KeyBar*,
  *Quit KeyBar*.
- **Small unlock window.** Plugging in a locked OnlyKey opens a compact window
  for the PIN (OnlyKey DUO), or a reminder to enter it on the key (original
  OnlyKey). It closes by itself once the key is unlocked. *Not now* dismisses
  it until the key is plugged in again; *Unlock OnlyKey…* brings it back. If the
  main window is open, its own lock screen is used instead. A key that needs
  setup or is in firmware update mode opens the main window.
- **About KeyBar:** version, that KeyBar is not endorsed by CryptoTrust, the
  License and the Third-Party Notices.
- **Starts at login** with its own launch agent,
  `~/Library/LaunchAgents/KeyBar.plist` (no Login Item, so no "control System
  Events" prompt). It is on after the first launch until you turn it off in
  *App Settings*. 6.0's own autostart did not start the app after a reboot on
  our test Mac: its `Info.plist` sets `LSFileQuarantineEnabled`, so the
  launch agent the app writes gets the `com.apple.quarantine` attribute, and
  launchd refuses a quarantined agent (`launchctl bootstrap` says only
  "5: Input/output error"; the system log says "Refusing to execute/trust
  quarantined program/file"). KeyBar's `Info.plist` leaves that key out, and
  KeyBar removes the attribute from its agent if it is there.
- **Runs next to the official app** with its own name, bundle ID
  (`net.buist.keybar`), icon, settings folder
  (`~/Library/Application Support/KeyBar`) and launch agent. KeyBar never
  touches the official app's launch agent (`to.crp.onlykey`), Login Items or
  Dock tiles. Only run one of the two at a time: both want the key.
- **No self-update.** 6.0's updater downloads and installs the official
  package, which would replace KeyBar with the official app. New KeyBar
  versions are published on GitHub. The firmware update check stays.
- **NW.js 0.121.0** instead of upstream's 0.104.1: upstream pins 0.104.1 for a
  tray bug on Windows only. Fall back to 0.120.0 if 0.121.0 misbehaves.
- **Apple Silicon (arm64) only.**

## Where the KeyBar code is

Upstream files are changed as little as possible, so a later 6.0.x can be
merged in without redoing the work. KeyBar's own code is in new files:

| File | What |
|------|------|
| `keybarAutostart.cjs` | `KeyBar.plist` launch agent, first-run default |
| `keybarMenu.cjs` | menu, status text, icon state |
| `keybarUnlockWindow.cjs` | when the unlock window opens and closes |
| `keybarAboutWindow.cjs` | About window |
| `src/desktop/keybarTrayHost.ts` | the page side: key state, tab switching, PIN |
| `public/keybar/` | unlock and About windows (HTML, CSS, JS) |
| `resources/keybar/` | icons (SVG sources and PNGs) |
| `scripts/keybarMac.mjs` | arm64 check, signing, DMG |
| `scripts/thirdPartyNotices.mjs` | `THIRD-PARTY-NOTICES.txt` |

In upstream files, KeyBar changes are marked with a `KeyBar` comment. The
biggest are in `desktopBg.cjs` (menu-bar mode, which on macOS is every launch,
and the hooks for the files above) and in `buildMacDmg` in
`scripts/release.mjs`.

The menu and the tray live in the desktop shell (`desktopBg.cjs`), which runs
in NW.js's Node context; the key's state lives in the React page
(`useDeviceStore`). The page registers `keybarTrayState()`,
`keybarShowTab()` and `keybarUnlock()` on its window, and the shell reads the
state twice a second and rebuilds the menu only when it changed. The unlock
window never talks to the key: a PIN goes to the page, which sends it through
`OnlyKeyDevice` like 6.0's lock screen.

## Building on your Mac

Requirements: an Apple Silicon Mac with macOS 11 or later, the Xcode command
line tools (`xcode-select --install`, for `codesign` and `lipo`),
and Node.js 20.19 or later (Vite 7). Built and tested with Node.js 22 LTS.

```sh
git clone https://github.com/ronbuist/onlykey-app.git
cd onlykey-app
git switch keybar-1.0
npm install          # also downloads NW.js for `npm start`
npm start            # try it from the source folder
npm test             # unit and desktop tests
npm run release      # build the app and the DMG
```

`npm start` is a development run: everything works except starting at login,
which only the built app offers.

`npm run release` produces:

- `releases/KeyBar.app`, ready to drag to `/Applications`
- `releases/KeyBar_1.0.0_arm64.dmg`: the app, a shortcut to Applications and
  `LICENSE.txt` in a compact window. The build asks Finder to arrange that
  window; the first time, macOS asks whether the terminal may control Finder
  (if you decline, the DMG gets Finder's default layout).

It downloads the official NW.js arm64 build from `dl.nwjs.io` (cached in
`tmp/nwjs-official/`) and checks that the executable really is arm64. The DMG
is built with `diskutil image` on macOS 14 and later (macOS 27 deprecates
`hdiutil`), and with `hdiutil` on older versions.

The *Build Release* workflow on GitHub (Actions → Build Release → Run
workflow) builds the same DMG on a GitHub Apple Silicon runner, with Finder's
default layout.

### Signing

Upstream's build does not sign; KeyBar's does. The app is signed ad-hoc
(`codesign --sign -`), which is what Apple Silicon needs to run it on the Mac
that built it. A copy on another Mac is blocked the first time: allow it under
System Settings → Privacy & Security → *Open Anyway*.

The app and all its NW.js helper apps are signed with the **Hardened Runtime**,
like the official app, so other programs can't inject code into KeyBar or
attach a debugger to it. The entitlements (`resources/osx/entitlements.plist`)
are the same as the official app's. The build checks that every part got the
Hardened Runtime.

- `HARDENED_RUNTIME=0 npm run release` signs without it (troubleshooting).
- `CODESIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" npm run release`
  signs with a Developer ID (notarization is not set up).

To check a build:

    codesign -dv --verbose=4 releases/KeyBar.app 2>&1 | grep -E "Signature|flags"

shows `Signature=adhoc` and `flags=0x10002(adhoc,runtime)`.

### Upgrading from KeyBar 0.2.0

- Back up `~/Library/Application Support/KeyBar` first: 1.0 uses the same
  folder, and its newer Chromium may upgrade it in a way 0.2.0 can't read.
- Quit 0.2.0 and replace `/Applications/KeyBar.app`. 1.0 updates the existing
  `KeyBar.plist` in place, so starting at login stays as it was.

## Security

- **Content Security Policy** on the unlock and About windows: they only load
  files from KeyBar itself, and their scripts are separate files (no
  `'unsafe-inline'`). About opens only `http(s)` links in the browser.
- **The PIN** typed in the unlock window is handed to the page and sent to the
  key; it is not logged or kept.
- **Firmware** comes only from GitHub's release hosts over HTTPS, and 6.0
  checks every file's SHA-256 against the digest GitHub publishes for the
  release. (0.2.0 also capped the download at 10 MB; 6.0 has no explicit size
  limit.)
- **Logging:** a scan of 6.0's log calls found only connection and
  device-type details, no PINs, passwords or keys. 0.2.0's `--keybar-debug`
  switch (warnings and errors only in release builds) is not part of 1.0.
- **Dependencies:** `js-sha256` is updated from 0.9.0 to 1.1.0 (no `eval`, no
  deprecated `Buffer()`; same hashes, checked on 708 inputs). Chromium's
  on-device AI model service is switched off (`OptimizationGuideOnDeviceModel`
  in `chromium-args`). `npm audit` reports 0 vulnerabilities.
- **Licenses:** `LICENSE.txt` has KeyBar's header above CryptoTrust's license
  (which is word for word the same in 6.0). `THIRD-PARTY-NOTICES.txt` lists
  NW.js and every npm package in the app; the build writes both next to the
  About window.

## Troubleshooting

- KeyBar does not start at login: `launchctl print gui/$(id -u)/KeyBar`
  should find the service. If not, `launchctl bootstrap gui/$(id -u)
  ~/Library/LaunchAgents/KeyBar.plist` loads it by hand, and
  `log show --last 2m --predicate 'process == "launchd"' | grep -i keybar`
  shows why launchd refuses it.
- `npm run start:debug` starts with DevTools and tray logging
  (`tmp/tray-debug.log`).
- To see the built app's log, quit KeyBar and run
  `"/Applications/KeyBar.app/Contents/MacOS/KeyBar" --enable-logging=stderr`.
- Harmless lines in a development run's terminal: `zip.cc … app.nw …
  FILE_ERROR_NOT_FOUND` (NW.js looks for a packaged app first),
  `localStorage is not available because --localstorage-file was not provided`
  (Node.js inside NW.js 0.121; the shell does not use it),
  `CompositorAnimationObserver is active for too long` and `Window move
  completed without beginning` (Chromium and macOS).
