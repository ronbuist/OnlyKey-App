/**
 * KeyBar: generates THIRD-PARTY-NOTICES.txt, the licenses of the software KeyBar
 * includes that is neither CryptoTrust's (LICENSE.txt) nor part of this fork.
 * About KeyBar shows it; vite.config.ts writes it to dist/keybar/ on every build.
 *
 * - The NW.js runtime: listed here, its license text in resources/licenses/.
 * - npm packages that end up in the app (bundled by Vite into dist/, or copied
 *   into app.nw/node_modules by scripts/release.mjs): every non-dev package in
 *   package-lock.json, with the license file from its folder in node_modules.
 *
 *   node scripts/thirdPartyNotices.mjs > THIRD-PARTY-NOTICES.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LICENSES = path.join(ROOT, 'resources', 'licenses');
const LINE = '='.repeat(78);

const read = (file) => fs.readFileSync(file, 'utf8').trim();
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function runtime(manifest) {
  const nwVersion = manifest.devDependencies.nw;
  return [
    {
      name: `NW.js ${nwVersion}`,
      license: 'MIT',
      url: 'https://nwjs.io',
      note:
        'The runtime KeyBar runs on. NW.js includes Chromium and Node.js; their own\n' +
        'license notices are shipped inside the NW.js framework in the app.',
      text: read(path.join(LICENSES, 'nwjs-LICENSE.txt')),
    },
  ];
}

/** Extra notes for particular packages. */
const NOTES = {
  openpgp: (version) =>
    'Compiled unmodified into KeyBar\'s JavaScript bundle (app.nw/dist/assets).\n' +
    `Source code: https://github.com/openpgpjs/openpgpjs/tree/v${version}\n` +
    'To use another version, change "openpgp" in package.json in the KeyBar source\n' +
    'code (https://github.com/ronbuist/onlykey-app) and build KeyBar again.\n' +
    'The LGPL-3.0 is printed below; it refers to the GNU GPL-3.0, which is printed\n' +
    'at the end of this file.',
};

function findLicenseFile(dir) {
  if (!fs.existsSync(dir)) return null;
  const file = fs.readdirSync(dir).find((name) => /^(licen[cs]e|copying|unlicense)(\.|-|$)/i.test(name));
  return file ? path.join(dir, file) : null;
}

/**
 * For packages that state their license in package.json but ship no license
 * file: the standard text of that license (SPDX license list), with the author
 * as holder.
 */
function standardLicenseText(license, pkg) {
  const template = license && path.join(LICENSES, 'spdx', `${license}.txt`);
  if (!template || !fs.existsSync(template)) {
    return `(The package does not include a license file; its package.json says: ${license || 'nothing'}.)`;
  }
  const author = typeof pkg.author === 'string' ? pkg.author : (pkg.author && pkg.author.name) || 'the package authors';
  return (
    `(The package does not include a license file. Its package.json states "${license}";\n` +
    `the standard ${license} text follows, with the author named in package.json.)\n\n` +
    read(template)
      .replace(/<year>\s*/g, '')
      .replace(/<owner>|<copyright holders>/g, author)
  );
}

export function npmPackages(nodeModulesDir = path.join(ROOT, 'node_modules')) {
  const lock = readJson(path.join(ROOT, 'package-lock.json'));
  return Object.entries(lock.packages)
    .filter(([key, info]) => key && !info.dev && !info.devOptional)
    .map(([key, info]) => {
      const name = key.replace(/^.*node_modules\//, '');
      const dir = path.join(nodeModulesDir, key.replace(/^node_modules\//, ''));
      const licenseFile = findLicenseFile(dir);
      const pkgFile = path.join(dir, 'package.json');
      const pkg = fs.existsSync(pkgFile) ? readJson(pkgFile) : {};
      let license = info.license || pkg.license;
      if (!license && licenseFile && /Permission is hereby granted, free of charge/.test(read(licenseFile))) {
        license = 'MIT, per its license file';
      }
      return {
        name: `${name} ${info.version}`,
        license: license || 'see below',
        url: `https://www.npmjs.com/package/${name}`,
        note: NOTES[name] ? NOTES[name](info.version) : null,
        text: licenseFile ? read(licenseFile) : standardLicenseText(license, pkg),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function entry(item, i) {
  return [
    LINE,
    `${i}. ${item.name}`,
    `   License: ${item.license}`,
    item.url ? `   ${item.url}` : null,
    LINE,
    item.note ? `${item.note}\n` : null,
    item.text,
    '',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export function generateThirdPartyNotices(nodeModulesDir) {
  const manifest = readJson(path.join(ROOT, 'package.json'));
  const items = [...runtime(manifest), ...npmPackages(nodeModulesDir)];
  const usesGpl = items.some((item) => /GPL/.test(item.license));

  return [
    'THIRD-PARTY SOFTWARE NOTICES',
    `${manifest.productName} ${manifest.version}`,
    '',
    `${manifest.productName} includes the software listed below, each under its own license.`,
    'The OnlyKey App code it is based on is covered by LICENSE.txt.',
    '',
    'Contents:',
    ...items.map((item, i) => `  ${i + 1}. ${item.name} (${item.license})`),
    '',
    ...items.map((item, i) => entry(item, i + 1)),
    ...(usesGpl
      ? [LINE, 'GNU GENERAL PUBLIC LICENSE, version 3 (referred to by the LGPL-3.0 above)', LINE, read(path.join(LICENSES, 'GPL-3.0.txt')), '']
      : []),
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(generateThirdPartyNotices(process.argv[2]));
}
