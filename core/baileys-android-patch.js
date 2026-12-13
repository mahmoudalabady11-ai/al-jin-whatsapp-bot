// core/baileys-android-patch.js — TESTED WORKING VERSION
// ================================================================================================
// Stock Baileys 7.1.1 CAN decrypt view-once. Proven by /home/container/stock-vv-test.mjs
// which saved a 55,074-byte JPEG on 2026-12-13.
//
// Key discoveries from that test:
//   1. Browsers.androidPhone() does NOT exist in stock Baileys — only Browsers.android()
//   2. Browsers.android('Chrome') returns ["Chrome","Android",""] — an empty third element
//   3. Browsers.android produces platform=0 (ANDROID) but device=Desktop — we fix device via proto hook
//   4. WhatsApp only checks the LOGIN user-agent for view-once fanout, not DeviceProps
//   5. creds.platform must be 'android' after registration — stock Baileys leaves it unset
// ================================================================================================

import BA from '@whiskeysockets/baileys';

const proto = BA.proto || BA.default?.proto;
const { Browsers } = BA;

const dbg = (...a) => { if (process.env.WA_PATCH_DEBUG) console.error('[android-patch]', ...a); };
const off = (v) => ['0', 'false', 'off'].includes(String(v).toLowerCase());
const ENABLED = !off(process.env.WA_UA_ANDROID ?? '1');

// ── Browser tuple per connect ────────────────────────────────────────────────────────────────────
// Fresh pair: Safari (proven — Android at pairing gives 516)
// After registration: Android (proven — matches stablebail's wire payload)
function pickBrowser(registered) {
  if (!registered) return Browsers.macOS('Safari');
  if (typeof Browsers.android === 'function') return Browsers.android('Chrome');
  return ['Chrome', 'Android', '15'];   // manual fallback if .android is missing
}

// ── Proto hook: force device='Android' on LOGIN only ─────────────────────────────────────────────
// Browsers.android gives platform=0 but device=Desktop — the login stanza needs device='Android'.
// Registration must stay Safari (platform=14, device=Desktop) or the server returns 516.
let hasRegistered = false;

function setupProtoHooks() {
  if (!proto?.ClientPayload?.fromObject) {
    dbg('ClientPayload.fromObject missing — proto hook skipped');
    return;
  }
  const origFrom = proto.ClientPayload.fromObject;
  proto.ClientPayload.fromObject = function (obj) {
    try {
      const isReg = !!(obj?.devicePairingData || obj?.regData);
      if (!isReg && hasRegistered && obj?.userAgent) {
        const before = `platform=${obj.userAgent.platform} device=${obj.userAgent.device} os=${obj.userAgent.osVersion}`;
        obj.userAgent.platform = 0;              // ANDROID
        obj.userAgent.device = 'Android';        // ← the fix for Browsers.android's Desktop bug
        obj.userAgent.osVersion = '0.1';
        obj.userAgent.osBuildNumber = '0.1';
        delete obj.webInfo;
        console.log(`[android-ua] login payload: ${before} → platform=0(ANDROID) device=Android os=0.1 (webInfo removed)`);
      }
    } catch (e) { dbg('ClientPayload:', e?.message); }
    return origFrom.call(this, obj);
  };
}

setupProtoHooks();

// ── Wrapper: swaps browser tuple per connect ─────────────────────────────────────────────────────
function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    let cfg = config;
    try {
      if (ENABLED && config) {
        const registered = !!(config?.auth?.creds?.registered);
        if (registered) hasRegistered = true;
        const browser = pickBrowser(registered);
        cfg = { ...config, browser };
        console.log(`[android-ua] browser=${JSON.stringify(browser)} registered=${registered} hasRegistered=${hasRegistered}`);
        const v = (process.env.WA_VERSION || '').split(',').map(Number);
        if (v.length === 3 && v.every(Number.isFinite)) cfg.version = v;
      }
    } catch (e) { dbg('wrapper:', e?.message); cfg = config; }
    return makeWASocket(cfg);
  };
}

export { applyAndroidCompanionPatch, pickBrowser };
export default applyAndroidCompanionPatch;
