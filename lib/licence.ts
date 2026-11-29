// Product keys. A key is a short signed certificate (Ed25519): who it is for, which edition, when it was issued and when it ends.
// The app holds only the public half, so it can check a key with no network, and nobody can make a key without the private half.
// (A key checks out on any device. Tying a key to one device needs an online activation service, which this does not have.)
import { ed25519 } from '@noble/curves/ed25519';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const PUBLIC_KEY_HEX = '056658668b5756062763871690ffd44b06b4111757b41368a0067b0ead30f85b';
export const TRIAL_DAYS = 30;
const EPOCH = Date.UTC(2026, 0, 1), DAY = 86400000;
export const EDITIONS = ['', 'Professional', 'Education', 'Team'] as const;
export type Licence = { serial: string; name: string; edition: string; issued: Date; expires: Date | null };
export type KeyFields = { edition: number; issuedDay: number; expiresDay: number; serial: number; name: string };

const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford base 32: no I, L, O or U, so a key read aloud or typed is hard to get wrong
const toB32 = (b: Uint8Array): string => { let out = '', acc = 0, bits = 0; for (const x of b) { acc = (acc << 8) | x; bits += 8; while (bits >= 5) { out += A[(acc >> (bits - 5)) & 31]; bits -= 5; } acc &= (1 << bits) - 1; } if (bits) out += A[(acc << (5 - bits)) & 31]; return out; };
const fromB32 = (s: string): Uint8Array | null => { const out: number[] = []; let acc = 0, bits = 0; for (const ch of s) { const v = A.indexOf(ch); if (v < 0) return null; acc = (acc << 5) | v; bits += 5; if (bits >= 8) { out.push((acc >> (bits - 8)) & 255); bits -= 8; } acc &= (1 << bits) - 1; } return Uint8Array.from(out); };
const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map(x => parseInt(x, 16)));
const utf8 = (s: string) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Uint8Array.from(unescape(encodeURIComponent(s)), c => c.charCodeAt(0)));
const unutf8 = (b: Uint8Array) => (typeof TextDecoder !== 'undefined' ? new TextDecoder().decode(b) : decodeURIComponent(escape(String.fromCharCode(...b))));

export function payloadBytes(f: KeyFields): Uint8Array {
  const nm = utf8(f.name.trim().slice(0, 24)); while (nm.length > 24) throw new Error('Name is too long');
  const b = new Uint8Array(11 + nm.length);
  b[0] = 1; b[1] = f.edition; b[2] = f.issuedDay >> 8; b[3] = f.issuedDay & 255; b[4] = f.expiresDay >> 8; b[5] = f.expiresDay & 255;
  b[6] = (f.serial >>> 24) & 255; b[7] = (f.serial >>> 16) & 255; b[8] = (f.serial >>> 8) & 255; b[9] = f.serial & 255; b[10] = nm.length; b.set(nm, 11);
  return b;
}
/** The text a customer receives: UB1-XXXXX-XXXXX-... (the certificate and its signature, in groups of five). */
export const packKey = (payload: Uint8Array, sig: Uint8Array): string => {
  const all = new Uint8Array(payload.length + 64); all.set(payload); all.set(sig, payload.length);
  return 'UB1-' + (toB32(all).match(/.{1,5}/g) ?? []).join('-');
};
export const dayOf = (d: Date) => Math.floor((d.getTime() - EPOCH) / DAY);

export type Parsed = { ok: true; licence: Licence } | { ok: false; error: string };
export function parseKey(text: string, now = new Date(), pub = PUBLIC_KEY_HEX): Parsed {
  const t = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!t.startsWith('UB1')) return { ok: false, error: 'That does not look like a Unibuild product key. It starts with UB1-.' };
  const raw = fromB32(t.slice(3)); if (!raw || raw.length < 11 + 64) return { ok: false, error: 'The key is too short or has a wrong character. Paste the whole key.' };
  const pl = 11 + raw[10], payload = raw.slice(0, pl), sig = raw.slice(pl, pl + 64);
  if (raw[0] !== 1 || sig.length !== 64) return { ok: false, error: 'The key is damaged. Paste the whole key again.' };
  let good = false; try { good = ed25519.verify(sig, payload, hex(pub)); } catch { good = false; }
  if (!good) return { ok: false, error: 'This key is not valid. Check it was copied completely, or ask for a new one.' };
  const exp = (payload[4] << 8) | payload[5], issued = (payload[2] << 8) | payload[3];
  const lic: Licence = { serial: toB32(payload.slice(6, 10)).slice(0, 7), name: unutf8(payload.slice(11, pl)), edition: EDITIONS[payload[1]] || 'Professional', issued: new Date(EPOCH + issued * DAY), expires: exp ? new Date(EPOCH + exp * DAY) : null };
  if (lic.expires && lic.expires.getTime() < now.getTime()) return { ok: false, error: `This key ended on ${lic.expires.toISOString().slice(0, 10)}. Ask for a renewed key.` };
  return { ok: true, licence: lic };
}

// ---- what the app remembers on this device ----
const K_LIC = 'unibuild.licence', K_TRIAL = 'unibuild.trial', K_SEEN = 'unibuild.seen';
export type Status = { state: 'licensed'; licence: Licence } | { state: 'trial'; daysLeft: number } | { state: 'expired'; reason: string };
export async function status(now = new Date()): Promise<Status> {
  const get = async (k: string) => { try { return await AsyncStorage.getItem(k); } catch { return null; } };
  const set = async (k: string, v: string) => { try { await AsyncStorage.setItem(k, v); } catch { /* storage full or blocked */ } };
  // the clock only counts forward: setting it back does not give a trial more days
  const seen = Number(await get(K_SEEN)) || 0, t = Math.max(now.getTime(), seen); if (t > seen) await set(K_SEEN, String(t));
  const key = await get(K_LIC);
  if (key) { const p = parseKey(key, new Date(t)); if (p.ok) return { state: 'licensed', licence: p.licence }; if (/ended/.test(p.error)) return { state: 'expired', reason: p.error }; }
  let start = Number(await get(K_TRIAL)) || 0; if (!start) { start = t; await set(K_TRIAL, String(start)); }
  const left = TRIAL_DAYS - Math.floor((t - start) / DAY);
  return left > 0 ? { state: 'trial', daysLeft: left } : { state: 'expired', reason: `Your ${TRIAL_DAYS}-day trial has ended. Enter a product key to keep working.` };
}
export async function activate(text: string): Promise<Parsed> { const p = parseKey(text); if (p.ok) { try { await AsyncStorage.setItem(K_LIC, text.trim()); } catch { return { ok: false, error: 'Could not save the key on this device.' }; } } return p; }
export const removeKey = async () => { try { await AsyncStorage.removeItem(K_LIC); } catch { /* ignore */ } };
