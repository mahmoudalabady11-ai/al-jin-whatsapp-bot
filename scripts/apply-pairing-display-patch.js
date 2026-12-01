// Al-Jin · scripts/apply-pairing-display-patch.js
// Keeps the Android device identity (needed for view-once) but sends WhatsApp a believable
// pairing-code display name ("Chrome (Ubuntu)") instead of "Chrome (Android)".
// Safe: skips if the line isn't found, keeps a backup, undo with --revert, never throws.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Socket', 'socket.js');
const BACKUP = `${TARGET}.display.orig`;
const MARKER = 'ALJIN-PATCH:PAIR-DISPLAY';
const say = (m) => console.log(`[pair-display-patch] ${m}`);
const RE = /content:\s*`\$\{browser\[1\]\}\s*\(\$\{browser\[0\]\}\)`/;

try {
  if (!fs.existsSync(TARGET)) throw new Error('Baileys not installed yet');
  if (process.argv.includes('--revert')) {
    if (!fs.existsSync(BACKUP)) throw new Error('no backup');
    fs.copyFileSync(BACKUP, TARGET); say('reverted.');
  } else {
    const src = fs.readFileSync(TARGET, 'utf8');
    if (src.includes(MARKER)) say('already applied.');
    else if (!RE.test(src)) say('display line not recognised in this Baileys build — skipped.');
    else {
      if (!fs.existsSync(BACKUP)) fs.writeFileSync(BACKUP, src);
      fs.writeFileSync(TARGET, src.replace(RE, `content: \`Chrome (Ubuntu)\` /* ${MARKER} */`));
      say('applied. Delete the half-made session folder, restart, request a new code.');
    }
  }
} catch (e) { say(`skipped (${e.message})`); }
