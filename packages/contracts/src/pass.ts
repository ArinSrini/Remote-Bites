import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Rotating pickup pass.
 *
 * At checkout the server gives the diner a random per-order secret. The app then
 * derives a fresh code every PASS_WINDOW_SECONDS, offline, like a TOTP:
 *
 *   payload = "rb1.<orderId>.<window>"
 *   mac     = HMAC-SHA256(secret, payload), first 10 bytes, hex
 *   QR      = payload + "." + mac
 *
 * The merchant app scans it and the server recomputes the MAC, accepting the
 * current window and one either side for clock skew. A screenshot stops working
 * within a minute, and the secret never leaves the diner's device and the server.
 */
export const PASS_WINDOW_SECONDS = 30;
const PREFIX = 'rb1';

export function passWindow(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / PASS_WINDOW_SECONDS);
}

export function secondsLeftInWindow(nowMs: number = Date.now()): number {
  const s = Math.floor(nowMs / 1000);
  return PASS_WINDOW_SECONDS - (s % PASS_WINDOW_SECONDS);
}

function mac(secretHex: string, payload: string): string {
  return bytesToHex(hmac(sha256, hexToBytes(secretHex), utf8ToBytes(payload))).slice(0, 20);
}

export function buildPassToken(secretHex: string, orderId: string, window: number = passWindow()): string {
  const payload = `${PREFIX}.${orderId}.${window}`;
  return `${payload}.${mac(secretHex, payload)}`;
}

export interface ParsedPass {
  orderId: string;
  window: number;
  mac: string;
}

export function parsePassToken(token: string): ParsedPass | null {
  const parts = token.trim().split('.');
  if (parts.length !== 4 || parts[0] !== PREFIX) return null;
  const window = Number(parts[2]);
  if (!Number.isInteger(window) || !parts[1] || !parts[3]) return null;
  return { orderId: parts[1], window, mac: parts[3] };
}

/** Constant-time compare of two equal-length hex strings. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function verifyPassToken(
  secretHex: string,
  token: string,
  nowMs: number = Date.now(),
  skewWindows = 1,
): boolean {
  const parsed = parsePassToken(token);
  if (!parsed) return false;
  const current = passWindow(nowMs);
  if (Math.abs(parsed.window - current) > skewWindows) return false;
  const expected = mac(secretHex, `${PREFIX}.${parsed.orderId}.${parsed.window}`);
  return safeEqual(expected, parsed.mac);
}
