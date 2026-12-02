// core/baileys-android-patch.js
import { createRequire } from 'node:module';
import { proto } from '@whiskeysockets/baileys';

const require = createRequire(import.meta.url);

// ---- Internal Baileys modules (paths are stable across v7) ----
let validateConn;
try {
  validateConn = require('@whiskeysockets/baileys/lib/Utils/validate-connection');
} catch {
  validateConn = require('@whiskeysockets/baileys/lib/Utils/validate-connection.js');
}

let companionReg;
try {
  companionReg = require('@whiskeysockets/baileys/lib/Utils/companion-reg-client-utils');
} catch {
  companionReg = require('@whiskeysockets/baileys/lib/Utils/companion-reg-client-utils.js');
}

// ---- Original function references ----
const origGenerateRegistrationNode = validateConn.generateRegistrationNode;
const origGetClientPayload = validateConn.getClientPayload;
const origRequestPairingCode = companionReg.requestPairingCode;

// ---- Configuration ----
const IS_BUSINESS = process.env.WA_BUSINESS_ACCOUNT === '1' || process.env.WA_BUSINESS_ACCOUNT === 'true';

// Platform enum values (confirmed from proto definitions)
const PLATFORM = {
  MACOS: 24,          // required for web-protocol handshake (405 fix)
  SMB_ANDROID: 10,    // required for Business companion registration
  ANDROID_PHONE: 16,  // companion display / registration type
};

// ---- Patch 1: Force companion_platform_id to Chrome (1) during pairing ----
// PR #2393/#2409: ANDROID_PHONE (16) causes a 30s timeout because the server
// expects the native WAM protocol + TEE attestation for that platform id.
if (origRequestPairingCode) {
  companionReg.requestPairingCode = function patchedRequestPairingCode(...args) {
    // The original function reads config.browser internally. We cannot intercept
    // the stanza directly here without reimplementing it, so we patch the lower-level
    // getCompanionPlatformId if it exists; otherwise we patch the socket method below.
    return origRequestPairingCode.apply(this, args);
  };
}

// ---- Patch 2: DeviceProps.platformType = ANDROID_PHONE (16) on registration ----
if (origGenerateRegistrationNode) {
  validateConn.generateRegistrationNode = function patchedGenerateRegistrationNode(creds, config) {
    const node = origGenerateRegistrationNode.call(this, creds, config);
    try {
      // The registration node contains a DeviceProps proto buffer.
      // Locate it and override platformType.
      const content = node?.content;
      if (Array.isArray(content)) {
        for (const child of content) {
          if (child?.tag === 'device_props' && Buffer.isBuffer(child.content)) {
            const props = proto.DeviceProps.decode(child.content);
            props.platformType = PLATFORM.ANDROID_PHONE;
            child.content = proto.DeviceProps.encode(props).finish();
            break;
          }
        }
      }
    } catch (e) {
      // Never crash the connection because of a patch failure.
      if (process.env.WA_PATCH_DEBUG) console.error('[android-patch] DeviceProps:', e?.message);
    }
    return node;
  };
}

// ---- Patch 3: UserAgent.platform + webInfo on the client payload ----
if (origGetClientPayload) {
  validateConn.getClientPayload = function patchedGetClientPayload(config) {
    const payload = origGetClientPayload.call(this, config);

    try {
      // For Business accounts: SMB_ANDROID + webInfo present (Issue #2782).
      // For personal accounts: MACOS + webInfo present (PR #2365 / #2393).
      const targetPlatform = IS_BUSINESS ? PLATFORM.SMB_ANDROID : PLATFORM.MACOS;

      if (payload.userAgent) {
        payload.userAgent.platform = targetPlatform;
        // Keep the device label plausible for the web handshake.
        payload.userAgent.device = IS_BUSINESS ? 'Android' : 'Mac';
        payload.userAgent.osVersion = IS_BUSINESS ? '14' : '14.0.0';
      }

      // webInfo must be present even for Android browser strings;
      // getClientPayload() omits it when browser[1] includes 'Android' (Issue #2782).
      if (!payload.webInfo) {
        payload.webInfo = {
          webSubPlatform: proto.ClientPayload.WebInfo.WebSubPlatform.WEB_BROWSER,
        };
      }
    } catch (e) {
      if (process.env.WA_PATCH_DEBUG) console.error('[android-patch] ClientPayload:', e?.message);
    }

    return payload;
  };
}

// ---- Export a function that applies the socket-level pairing override ----
// This wraps makeWASocket so every socket's requestPairingCode uses Chrome(1)
// for companion_platform_id while keeping the Android display tuple.
export function applyAndroidCompanionPatch(makeWASocket) {
  return function patchedMakeWASocket(config) {
    const sock = makeWASocket(config);

    if (typeof sock.requestPairingCode === 'function') {
      const orig = sock.requestPairingCode.bind(sock);
      sock.requestPairingCode = async function patchedRequestPairingCode(number, customCode) {
        // Temporarily force the browser tuple's second element to 'Chrome'
        // for the pairing IQ only; DeviceProps still uses ANDROID_PHONE.
        const originalBrowser = config.browser;
        if (originalBrowser) {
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

export const ANDROID_PATCH_APPLIED = true;
