 // core/baileys-android-patch.js
import { proto } from '@whiskeysockets/baileys';

// ---- Configuration ----
const IS_BUSINESS = process.env.WA_BUSINESS_ACCOUNT === '1' || process.env.WA_BUSINESS_ACCOUNT === 'true';

// EXPERIMENT (default OFF): register the device as a real Android companion, keep every LOGIN on the Mac identity.
// WhatsApp only delivers the media of view-once messages to Android companions (Baileys #2930 / PR #2201).
// Needs a fresh pairing. If the login after pairing is rejected (401 -> "logged out"), unset it and re-pair.
const ANDROID_REGISTRATION = process.env.WA_ANDROID_REGISTRATION === '1' || process.env.WA_ANDROID_REGISTRATION === 'true';

// Platform enum values
const PLATFORM = {
  MACOS: 24,          
  SMB_ANDROID: 10,    
  ANDROID_PHONE: 16,  
};

// ---- Patch 1: Force DeviceProps.platformType to ANDROID_PHONE during encoding ----
// Baileys calls proto.DeviceProps.encode() to build the registration node.
// We wrap this function to inject the Android platform type safely.
const originalDevicePropsEncode = proto.DeviceProps.encode;
proto.DeviceProps.encode = function patchedDevicePropsEncode(message) {
  try {
    if (message) {
      // Modify the object in place before it gets encoded to binary
      message.platformType = PLATFORM.ANDROID_PHONE;
    }
  } catch (e) {
    if (process.env.WA_PATCH_DEBUG) console.error('[android-patch] DeviceProps:', e?.message);
  }
  return originalDevicePropsEncode.call(this, message);
};

// ---- Patch 2: Force UserAgent.platform + webInfo on the ClientPayload ----
// This intercepts the payload construction to ensure MACOS (or SMB_ANDROID) 
// is used for the web handshake, preventing 405 errors.
const originalClientPayloadFromObject = proto.ClientPayload.fromObject;
proto.ClientPayload.fromObject = function patchedClientPayloadFromObject(object) {
  try {
    if (object) {
      const targetPlatform = IS_BUSINESS ? PLATFORM.SMB_ANDROID : PLATFORM.MACOS;
      
      // A registration (pairing) payload carries devicePairingData; a login payload does not.
      const isRegistration = !!object.devicePairingData;

      if (ANDROID_REGISTRATION && isRegistration && !IS_BUSINESS) {
        const P = proto.ClientPayload.UserAgent?.Platform;
        if (object.userAgent) {
          object.userAgent.platform = P?.ANDROID ?? 0;
          object.userAgent.device = 'Android';
          object.userAgent.osVersion = '14';
        }
        delete object.webInfo;   // v39: the phone accepted the code only without webInfo for an Android registration
        console.log('[android-patch] registering as an Android companion (WA_ANDROID_REGISTRATION=1)');
      } else {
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
    }
  } catch (e) {
    if (process.env.WA_PATCH_DEBUG) console.error('[android-patch] ClientPayload:', e?.message);
  }
  return originalClientPayloadFromObject.call(this, object);
};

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
