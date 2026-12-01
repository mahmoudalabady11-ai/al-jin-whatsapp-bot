// ─────────────────────────────────────────────
// Al-Jin · core/wa-identity.js
// Device identity shown under WhatsApp → Linked devices.
// [os, browser, version] — browser stays "Chrome" (required by the pairing-code flow),
// the OS is Android. Override with WA_DEVICE_OS / WA_DEVICE_VERSION in .env if ever needed.
// NOTE: WhatsApp only reads this at pairing time → already-linked sessions keep their old name
// until they are re-linked. Nothing else in the bot depends on it.
// ─────────────────────────────────────────────
export const DEVICE_OS = process.env.WA_DEVICE_OS || 'Android';
export const DEVICE_VERSION = process.env.WA_DEVICE_VERSION || '14.0.0';
export const DEVICE_BROWSER = [DEVICE_OS, 'Chrome', DEVICE_VERSION];
