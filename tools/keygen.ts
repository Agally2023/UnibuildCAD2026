// Makes product keys. Run it where the private key lives; the private key never goes in the app or the repository.
//   npx tsx tools/keygen.ts issue --private ./unibuild-private.key --name "Evans Odundo" --edition pro --days 365
//   npx tsx tools/keygen.ts issue --private ./unibuild-private.key --name "Victory Farms" --edition team --days perpetual
//   npx tsx tools/keygen.ts newkeys ./unibuild-private.key      (starts a new key pair and prints the public key for lib/licence.ts)
import { ed25519 } from '@noble/curves/ed25519';
import { readFileSync, writeFileSync } from 'fs';
import { dayOf, packKey, parseKey, payloadBytes } from '../lib/licence';

const hex = (b: Uint8Array) => Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
const arg = (n: string) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const [cmd] = process.argv.slice(2);
if (cmd === 'newkeys') {
  const priv = ed25519.utils.randomPrivateKey(); writeFileSync(process.argv[3], hex(priv) + '\n', { mode: 0o600 });
  console.log('Private key written to', process.argv[3], '\nPut this public key in PUBLIC_KEY_HEX in lib/licence.ts:\n' + hex(ed25519.getPublicKey(priv)));
} else if (cmd === 'issue') {
  const file = arg('private'), name = arg('name'); if (!file || !name) { console.error('Needs --private <file> and --name "<licensee>"'); process.exit(1); }
  const priv = Uint8Array.from((readFileSync(file, 'utf8').trim().match(/../g) ?? []).map(x => parseInt(x, 16)));
  const ed = { pro: 1, edu: 2, team: 3 }[(arg('edition') ?? 'pro') as 'pro'] ?? 1, days = arg('days') ?? '365', now = new Date();
  const payload = payloadBytes({ edition: ed, issuedDay: dayOf(now), expiresDay: days === 'perpetual' ? 0 : dayOf(new Date(now.getTime() + Number(days) * 86400000)), serial: Math.floor(Math.random() * 2 ** 32) >>> 0, name });
  const key = packKey(payload, ed25519.sign(payload, priv)), back = parseKey(key);
  if (!back.ok) throw new Error("Self-check failed: " + back.error);
  console.log(`Licensee: ${back.licence.name}\nEdition:  ${back.licence.edition}\nSerial:   ${back.licence.serial}\nEnds:     ${back.licence.expires ? back.licence.expires.toISOString().slice(0, 10) : 'never'}\n\n${key}`);
} else console.log('Commands: issue --private <file> --name "<licensee>" [--edition pro|edu|team] [--days N|perpetual]   |   newkeys <file>');
