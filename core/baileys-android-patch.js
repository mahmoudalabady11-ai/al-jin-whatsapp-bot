// core/baileys-android-patch.js — FIXED (was: import BA from → now: import * as BA)
// ================================================================================================
// The previous version used `import BA from '@whiskeysockets/baileys'` which gets makeWASocket
// (the default export, a function) instead of the module namespace. That made BA.Browsers and
// BA.proto undefined, causing pickBrowser() to throw silently inside the wrapper's try/catch.
// Net result: wrapper returned the unwrapped socket and identity stayed Safari.
//
// Fix: `import * as BA from '@whiskeysockets/baileys'` to get the full namespace.
// ================================================================================================

import * as BA from '@whiskeysockets/baileys';

const proto = BA.proto || BA.default?.proto;
const Browsers = BA.Browsers || BA.default?.Browsers;

// Prove the module loaded correctly — this prints once at import, so you'll see it in the log
console.log(
  `[android-ua] module loaded — Browsers=${Browsers ? 'yes' : 'NO!'} proto=${proto ? 'yes' : 'NO!'} ` +
  `macOS=${typeof Browsers?.macOS} android=${typeof Browsers?.android} androidPhone=${typeof Browsers?.androidPhone}`
);

const dbg = (...a) => { if (process.env.WA_PATCH_DEBUG) console.error('[android-patch]', ...a); };
const off = (v) => ['0', 'false', 'off'].includes(String(v).toLowerCase());
const ENABLED = !off(process.env.WA_UA_ANDROID ?? '1');

// ── Browser tuple per connect ────────────────────────────────────────────────────────────────────
// Fresh pair → Safari (proven; Android at pairing → 516)
// After registration → Android (proven; matches stablebail's wire payload)
function pickBrowser(registered) {
  if (!registered) {
    if (typeof Browsers?.macOS === 'function') return Browsers.macOS('Safari');
    return ['Safari', 'Mac OS', '10.15.7'];
  }
  if (typeof Browsers?.androidPhone === 'function') return Browsers.androidPhone('Chrome'); // stablebail
  if (typeof Browsers?.android === 'function') return Browsers.android('Chrome');           // stock 7.1.1
  return ['Chrome', 'Android', '15'];
}

// ── Proto hook: force device='Android' on LOGIN only ─────────────────────────────────────────────
// Browsers.android gives platform=0 but device=Desktop — need device='Android' for the login stanza.
// Registration must stay Safari (platform=14, device=Desktop) or the server returns 516.
let hasRegistered = false;

function setupProtoHooks() {
  if (!proto?.ClientPayload?.fromObject) {
    console.log('[android-ua] proto.ClientPayload.fromObject missing — UA hook NOT installed (identity will not switch)');
    return;
  }
  const origFrom = proto.ClientPayload.fromObject;
  proto.ClientPayload.fromObject = function (obj) {
    try {
      const isReg = !!(obj?.devicePairingData || obj?.regData);
      if (!isReg && hasRegistered && obj?.userAgent) {
        const before = `platform=${obj.userAgent.platform} device=${obj.userAgent.device} os=${obj.userAgent.osVersion}`;
        obj.userAgent.platform = 0;              // ANDROID
        obj.userAgent.device = 'Android';        // ← fixes Browsers.android's Desktop bug
        obj.userAgent.osVersion = '0.1';
        obj.userAgent.osBuildNumber = '0.1';
        delete obj.webInfo;
        console.log(`[android-ua] login payload: ${before} → platform=0(ANDROID) device=Android os=0.1 (webInfo removed)`);
      }
    } catch (e) {
      console.log('[android-ua] proto hook error:', e?.message);
    }
    return origFrom.call(this, obj);
  };
  console.log('[android-ua] proto.ClientPayload.fromObject hook installed');
}

setupProtoHooks();

// ── Wrapper ──────────────────────────────────────────────────────────────────────────────────────
function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    console.log(`[android-ua] wrapper invoked, ENABLED=${ENABLED}, registered=${!!(config?.auth?.creds?.registered)}`);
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
    } catch (e) {
      console.log('[android-ua] wrapper error:', e?.message);   // ← NO SILENT SWALLOW
      cfg = config;
    }
    return makeWASocket(cfg);
  };
}

export { applyAndroidCompanionPatch, pickBrowser };
export default applyAndroidCompanionPatch;
