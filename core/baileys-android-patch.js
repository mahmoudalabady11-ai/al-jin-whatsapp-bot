// core/baileys-android-patch.js
// Namespace import: if a Baileys release moves/renames `proto`, this file degrades to a no-op
// instead of crashing the whole bot at startup with a missing-export SyntaxError.
import * as BaileysNS from '@whiskeysockets/baileys';
const proto = BaileysNS.proto || BaileysNS.default?.proto;
const dbg = (...a) => { if (process.env.WA_PATCH_DEBUG) console.error('[android-patch]', ...a); };

// Replace obj[key] with a wrapper; never throws (frozen / getter-only / missing → skipped).
function wrap(obj, key, make) {
  try {
    const orig = obj?.[key];
    if (typeof orig !== 'function') return dbg(`${key} not found — skipped`);
    obj[key] = make(orig);
  } catch (e) { dbg(`${key} not patchable — skipped:`, e?.message); }
}

// ---- Configuration ----
const IS_BUSINESS = process.env.WA_BUSINESS_ACCOUNT === '1' || process.env.WA_BUSINESS_ACCOUNT === 'true';

// Platform enum values
const PLATFORM = {
  MACOS: 24,          
  SMB_ANDROID: 10,    
  ANDROID_PHONE: 16,  
};

// ---- Patch 1: Force DeviceProps.platformType to ANDROID_PHONE during encoding ----
// Baileys calls proto.DeviceProps.encode() to build the registration node.
// We wrap this function to inject the Android platform type safely.
wrap(proto?.DeviceProps, 'encode', (orig) => function patchedDevicePropsEncode(message) {
  try {
    if (message) {
      // Modify the object in place before it gets encoded to binary
      message.platformType = PLATFORM.ANDROID_PHONE;
    }
  } catch (e) { dbg('DeviceProps:', e?.message); }
  return orig.call(this, message);
});

// ---- Patch 2: Force UserAgent.platform + webInfo on the ClientPayload ----
// This intercepts the payload construction to ensure MACOS (or SMB_ANDROID) 
// is used for the web handshake, preventing 405 errors.
wrap(proto?.ClientPayload, 'fromObject', (orig) => function patchedClientPayloadFromObject(object) {
  try {
    if (object) {
      const targetPlatform = IS_BUSINESS ? PLATFORM.SMB_ANDROID : PLATFORM.MACOS;

      if (object.userAgent) {
        object.userAgent.platform = targetPlatform;
        object.userAgent.device = IS_BUSINESS ? 'Android' : 'Mac';
        object.userAgent.osVersion = IS_BUSINESS ? '14' : '14.0.0';
      }

      // webInfo must be present even for Android browser strings
      if (!object.webInfo) {
        object.webInfo = {
          webSubPlatform: proto.ClientPayload.WebInfo.WebSubPlatform.WEB_BROWSER,
        };
      }
    }
  } catch (e) { dbg('ClientPayload:', e?.message); }
  return orig.call(this, object);
});

// ---- Patch 3: Socket-level pairing override ----
// Enforces companion_platform_id = Chrome(1) during the pairing code request.
export function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    const sock = makeWASocket(config);

    if (typeof sock.requestPairingCode === 'function') {
      const orig = sock.requestPairingCode.bind(sock);
      sock.requestPairingCode = async function patchedRequestPairingCode(number, customCode) {
        const originalBrowser = config.browser;
        if (originalBrowser) {
          // Force the second element to 'Chrome' for the pairing stanza only
          config.browser = [originalBrowser[0], 'Chrome', originalBrowser[2]];
        }
        try {
          return await orig(number, customCode);
        } finally {
          if (originalBrowser) config.browser = originalBrowser;
        }
      };
    }

    return sock;
  };
}
