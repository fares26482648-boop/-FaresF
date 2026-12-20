/**
 * Paid "speed boost" access. Payment is arranged by WhatsApp; the owner then
 * issues a short code bound to the player's ID and an expiry day.
 * NOTE: the check is client-side, so it is a convenience gate, not tamper-proof.
 */
export const VPN_PRICE_EGP_PER_DAY = 40;
export const VPN_WHATSAPP_NUMBER = '201286117083';
const VPN_SECRET = 'fr-boost-2026';
const DAY_MS = 86_400_000;
const STORAGE_KEY = 'fr_vpn_until_day';

function hash6(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6);
}

/** Owner side: code that unlocks `days` days (from today) for `playerId`. */
export function makeVpnCode(playerId: string, days: number, nowMs = Date.now()): string {
  const safeDays = Math.max(1, Math.min(365, Math.round(days)));
  const expiryDay = Math.floor(nowMs / DAY_MS) + safeDays;
  const dayPart = expiryDay.toString(36).toUpperCase();
  return `${dayPart}-${hash6(`${playerId}|${dayPart}|${VPN_SECRET}`)}`;
}

/** Player side: returns the expiry day number, or null for an invalid code. */
export function parseVpnCode(playerId: string, rawCode: string, nowMs = Date.now()): number | null {
  const [dayPart, sig] = rawCode.trim().toUpperCase().split('-');
  if (!dayPart || !sig) return null;
  if (hash6(`${playerId}|${dayPart}|${VPN_SECRET}`) !== sig) return null;
  const expiryDay = parseInt(dayPart, 36);
  if (!Number.isFinite(expiryDay) || expiryDay * DAY_MS <= nowMs) return null;
  return expiryDay;
}

export function redeemVpnCode(playerId: string, rawCode: string): boolean {
  const expiryDay = parseVpnCode(playerId, rawCode);
  if (expiryDay === null) return false;
  try {
    localStorage.setItem(`${STORAGE_KEY}:${playerId}`, String(expiryDay));
  } catch {
    return false;
  }
  return true;
}

/** Whole days left (0 when inactive). */
export function vpnDaysLeft(playerId: string, nowMs = Date.now()): number {
  try {
    const day = Number(localStorage.getItem(`${STORAGE_KEY}:${playerId}`) || 0);
    return Math.max(0, Math.ceil((day * DAY_MS - nowMs) / DAY_MS));
  } catch {
    return 0;
  }
}

export function vpnWhatsappUrl(playerId: string, playerName: string): string {
  const text = `السلام عليكم، عايز أشترك في تعزيز السرعة (${VPN_PRICE_EGP_PER_DAY} جنيه لليوم).\nالاسم: ${playerName}\nID: ${playerId}`;
  return `https://wa.me/${VPN_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
