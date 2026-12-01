export const DEVICE_OS = process.env.WA_DEVICE_OS || 'Android';
export const DEVICE_VERSION = process.env.WA_DEVICE_VERSION || '13';
// Must be ['Android', 'Android', ...] so WhatsApp treats it as a mobile companion, not Chrome Web
export const DEVICE_BROWSER = [DEVICE_OS, 'Android', DEVICE_VERSION];
