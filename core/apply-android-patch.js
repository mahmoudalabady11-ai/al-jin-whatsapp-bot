// ─────────────────────────────────────────────
// Al-Jin · scripts/apply-android-patch.js
// Backports the "Android companion" support of qadeerxtechxbaileys 7.0.0-rc18 / RedxBaileys
// (and WhiskeySockets PR #2393 logic) into the installed @whiskeysockets/baileys (rc.14).
// WhatsApp only fans view-once messages out to companions it recognises as Android.
//
//  lib/Utils/browser-utils.js
//    Browsers.android(b)      -> [b, 'Android', '']
//    Browsers.androidPhone(b) -> [b, 'Android', '15']        (browser name FIRST, OS second)
//  lib/Utils/validate-connection.js
//    getUserAgent(): Android -> platform ANDROID, device 'Android' (osVersion/osBuildNumber stay '0.1',
//                    real Android versions break the handshake with a 516 stream error)
//    getClientPayload(): no webInfo for Android (pairing); the login re-adds it
//    getPlatformType('Android') -> ANDROID_PHONE (16)   -> DeviceProps.platformType in generateRegistrationNode
//    generateLoginNode(): post-pairing LOGIN uses Mac identity (env WA_LOGIN_PLATFORM=macos|web|same, default macos)
//  lib/Socket/socket.js  requestPairingCode()
//    companion_platform_id      -> Chrome (1)  (resolved from browser[0] for Android)
//    companion_platform_display -> "Chrome (Android)" (browser[0] (browser[1]) for Android)
//
// Safe by design: idempotent (marker per edit) • backup <file>.android.orig • an edit whose expected
// code is missing is reported, never forced • never throws / never fails npm install.
// Manual run:  node scripts/apply-android-patch.js        (undo: --revert)
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'node_modules', '@whiskeysockets', 'baileys');
const LIB = path.join(PKG, 'lib');
const MARK = 'ALJIN-PATCH:ANDROID';
const say = (m) => console.log(`[android-patch] ${m}`);

const UTILS = path.join(LIB, 'Utils');
const SOCKET = path.join(LIB, 'Socket');
const CFG_ANDROID = "String(config.browser[1]).toLowerCase().includes('android')";
const BR_ANDROID = "String(browser[1]).toLowerCase().includes('android')";
const tagOf = (t) => `/* ${MARK}:${t} */`;

const PATCHES = [
  {
    tag: 'BROWSERS', dir: UTILS, name: 'Browsers.android / Browsers.androidPhone',
    re: /export\s+const\s+Browsers\s*=\s*\{/,
    to: (m) => `${m}\n    ${tagOf('BROWSERS')}\n` +
      `    android: browser => [browser, 'Android', ''],\n` +
      `    androidPhone: browser => [browser, 'Android', '15'],`,
  },
  {
    tag: 'UAPLATFORM', dir: UTILS, soft: true, name: 'user agent platform = ANDROID for Android',
    re: /platform:\s*[^,{}]*?proto\.ClientPayload\.UserAgent\.Platform\.WEB\s*,/,
    to: () => `platform: ${tagOf('UAPLATFORM')} (${CFG_ANDROID} ? proto.ClientPayload.UserAgent.Platform.ANDROID : proto.ClientPayload.UserAgent.Platform.WEB),`,
  },
  {
    tag: 'UADEVICE', dir: UTILS, soft: true, name: "user agent device = 'Android' for Android",
    re: /device:\s*'Desktop'\s*,/,
    to: () => `device: ${tagOf('UADEVICE')} (${CFG_ANDROID} ? 'Android' : 'Desktop'),`,
  },
  {
    // Registration (pairing) declares Android; the LOGIN after pairing keeps the proven Mac/web identity.
    // v39 logged in as Android too and WhatsApp answered 401 "cco" right after pairing.
    tag: 'LOGINFIX', dir: UTILS, name: 'login payload keeps the Mac identity (registration stays Android)',
    re: /(generateLoginNode\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?)\.\.\.getClientPayload\(config\)/,
    to: (m, pre) => `${tagOf('LOGINFIX')}\n` + m.replace(/\.\.\.getClientPayload\(config\)$/, '...__aljinLoginPayload(getClientPayload(config), config)'),
    append: `\n${tagOf('LOGINFIX')}\nfunction __aljinLoginPayload(p, config) {\n` +
      `  const mode = String(process.env.WA_LOGIN_PLATFORM || 'macos').toLowerCase();\n` +
      `  if (mode === 'same' || !/android/i.test(String(config?.browser?.[1]))) return p;\n` +
      `  const P = proto.ClientPayload.UserAgent.Platform;\n` +
      `  const ua = { ...p.userAgent };\n` +
      `  if (mode === 'web') { ua.platform = P.WEB; ua.device = 'Desktop'; }\n` +
      `  else { ua.platform = P.MACOS; ua.device = 'Mac'; ua.osVersion = '14.0.0'; }\n` +
      `  return { ...p, userAgent: ua, webInfo: p.webInfo || { webSubPlatform: proto.ClientPayload.WebInfo.WebSubPlatform.WEB_BROWSER } };\n}\n`,
  },
  {
    // Registration must NOT carry webInfo for Android: with it WhatsApp answered 516 before the code was
    // even accepted (v40 test). v39 omitted it and pairing worked. The LOGIN adds webInfo back (LOGINFIX).
    tag: 'WEBINFO', dir: UTILS, soft: true, name: 'no webInfo in the pairing payload for Android',
    re: /payload\.webInfo\s*=\s*getWebInfo\(config\)\s*;/,
    already: /if\s*\(\s*!\s*config\.browser\[1\][^)]*android[^)]*\)\s*\{\s*payload\.webInfo/i,
    to: () => `${tagOf('WEBINFO')}\n    if (!(${CFG_ANDROID})) {\n        payload.webInfo = getWebInfo(config);\n    }`,
  },
  {
    tag: 'PLATFORMTYPE', dir: UTILS, name: 'getPlatformType("Android") → ANDROID_PHONE (16)',
    re: /(?:const|let)\s+getPlatformType\s*=\s*\(\s*platform\s*\)\s*=>\s*\{/,
    already: /platformType\s*===\s*'ANDROID'/,
    to: (m) => `${m}\n    ${tagOf('PLATFORMTYPE')}\n` +
      `    if (String(platform).toUpperCase() === 'ANDROID') return proto.DeviceProps.PlatformType.ANDROID_PHONE;`,
  },
  {
    tag: 'PAIRID', dir: SOCKET, name: 'requestPairingCode → companion_platform_id = Chrome (1)',
    re: /content:\s*(?:getPlatformId\(\s*browser\[1\]\s*\)|getCompanionPlatformId\(\s*browser\s*\))/,
    to: (m) => `content: ${tagOf('PAIRID')} (${BR_ANDROID} ? ` +
      `(({ Chrome: '1', Edge: '2', Firefox: '3', IE: '4', Opera: '5', Safari: '6' })[browser[0]] || '9') : ${m.replace(/^content:\s*/, '')})`,
  },
  {
    tag: 'PAIRDISPLAY', dir: SOCKET, name: 'requestPairingCode → companion_platform_display = "Chrome (Android)"',
    re: /content:\s*(?:`\$\{browser\[1\]\}\s*\(\$\{browser\[0\]\}\)`|`Chrome \(Ubuntu\)`\s*\/\*\s*ALJIN-PATCH:PAIR-DISPLAY\s*\*\/)/,
    to: () => `content: ${tagOf('PAIRDISPLAY')} (${BR_ANDROID} ? ` +
      '`${browser[0]} (${browser[1]})` : `${browser[1]} (${browser[0]})`)',
  },
];

function findFile(dir, re) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.js')) continue;
    const p = path.join(dir, e.name);
    try { if (re.test(fs.readFileSync(p, 'utf8'))) return p; } catch { /* skip */ }
  }
  return null;
}

const locate = (p) => findFile(p.dir, p.re) || findFile(p.dir, new RegExp(`${MARK}:${p.tag}\\b`)) ||
  (p.already ? findFile(p.dir, p.already) : null);

function main() {
  if (!fs.existsSync(LIB)) return say('Baileys is not installed yet — skipped.');
  const revert = process.argv.includes('--revert');
  let version = '';
  try { version = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).version || ''; } catch { /* ignore */ }

  if (revert) {
    const done = new Set();
    for (const p of PATCHES) {
      const f = locate(p);
      const b = f && `${f}.android.orig`;
      if (b && !done.has(b) && fs.existsSync(b)) { fs.copyFileSync(b, f); fs.unlinkSync(b); done.add(b); say(`reverted ${path.basename(f)}`); }
    }
    return say('revert done.');
  }

  let applied = 0, already = 0, skipped = 0;
  for (const p of PATCHES) {
    const file = locate(p);
    if (!file) {
      if (p.soft) { already++; say(`n/a      ${p.name} — code not found (fine if this Baileys already has it).`); }
      else { skipped++; say(`SKIPPED  ${p.name} — expected code not found in Baileys ${version || '?'}.`); }
      continue;
    }
    const src = fs.readFileSync(file, 'utf8');
    if (src.includes(`${MARK}:${p.tag}`) || (p.already && p.already.test(src))) { already++; continue; }
    if (!p.re.test(src)) {
      if (p.soft) { already++; say(`n/a      ${p.name} — code not found (fine if this Baileys already has it).`); }
      else { skipped++; say(`SKIPPED  ${p.name} — expected code not found.`); }
      continue;
    }
    const backup = `${file}.android.orig`;
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, src);
    let out = src.replace(p.re, (m, ...g) => p.to(m, ...g));
    if (p.append) out += p.append;
    fs.writeFileSync(file, out);
    applied++;
    say(`applied  ${p.name}`);
  }
  say(`done — applied ${applied}, already present ${already}, skipped ${skipped} (Baileys ${version || 'unknown'}).` +
    (applied ? ' Delete the half-made session folder, restart, request a new pairing code.' : ''));
}

try { main(); } catch (e) { say(`skipped (${e?.message || e})`); }
