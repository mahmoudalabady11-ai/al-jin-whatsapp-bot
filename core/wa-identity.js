// ─────────────────────────────────────────────
// Al-Jin · core/wa-identity.js
// Device identity shown under WhatsApp → Linked devices, as the 3-part
// [os, browser, version] tuple Baileys sends during pairing.
//
// WhatsApp decides a linked device's view-once trust level AT PAIRING TIME,
// from this tuple's OS string. It is never re-evaluated for an already-linked
// session — changing this file does nothing until that session is unlinked
// and re-paired from scratch. checkIdentityDrift() below exists only to make
// that fact impossible to miss: it stamps the tuple used at first successful
// connection and warns loudly on every later run if the code has since
// changed but the session hasn't been re-paired.
//
// Override with WA_DEVICE_OS / WA_DEVICE_VERSION in .env if ever needed.
// Keep DEVICE_VERSION generic — a real, current Android build number can fail
// WhatsApp's handshake plausibility check.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { sessionPath } from './paths.js';

export const DEVICE_OS = process.env.WA_DEVICE_OS || 'Android';
export const DEVICE_VERSION = process.env.WA_DEVICE_VERSION || '14.0.0';
export const DEVICE_BROWSER = [DEVICE_OS, 'Chrome', DEVICE_VERSION];

function markerFile() {
  // Lives alongside creds.json in the AUTH folder (not /state) on purpose: deleting the
  // auth folder to re-pair — the one real fix for drift — then also clears this marker,
  // so a fresh pairing starts with no stale warning instead of needing a second cleanup step.
  try { return path.join(sessionPath(), 'device-identity.json'); } catch { return null; }
}

/**
 * Call once per session right after `connection === 'open'`.
 * Returns { changed, previous } — `changed: true` means this session was
 * linked under a different identity tuple than the one currently configured,
 * so WhatsApp is still treating it as whatever it was paired as, not as
 * DEVICE_BROWSER. The only fix is to delete that session's auth folder and
 * re-pair; this function cannot do that for you (data loss should always be
 * an explicit, deliberate step), it only tells you that you need to.
 */
export function checkIdentityDrift(log = console.log) {
  const file = markerFile();
  const current = { os: DEVICE_OS, browser: DEVICE_BROWSER[1], version: DEVICE_VERSION, stampedAt: Date.now() };
  if (!file) return { changed: false, previous: null };

  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run for this session */ }

  if (!previous) {
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(current, null, 2)); } catch {}
    return { changed: false, previous: null };
  }

  const changed = previous.os !== current.os || previous.browser !== current.browser;
  if (changed) {
    log(`⚠ device identity changed in code (was "${previous.os}/${previous.browser}", now "${current.os}/${current.browser}") ` +
        `but this session was linked under the OLD identity — WhatsApp still treats it that way. ` +
        `Delete this session's auth folder and re-pair for the new identity to take effect.`);
  } else {
    // keep the version field fresh without re-triggering the warning
    try { fs.writeFileSync(file, JSON.stringify({ ...previous, version: current.version, stampedAt: current.stampedAt }, null, 2)); } catch {}
  }
  return { changed, previous };
}
