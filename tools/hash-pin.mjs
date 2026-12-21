// Gera o bloco `pin` de js/config.js a partir de um PIN.
// Uso: node tools/hash-pin.mjs "SEU PIN"
import { randomBytes, pbkdf2Sync } from 'node:crypto';

const pin = process.argv[2];
if (!pin) {
  console.error('Uso: node tools/hash-pin.mjs "SEU PIN"');
  process.exit(1);
}

const salt = randomBytes(16);
const iterations = 200000;
const hash = pbkdf2Sync(pin, salt, iterations, 32, 'sha256');

console.log(JSON.stringify({
  salt: salt.toString('base64'),
  iterations,
  hash: hash.toString('base64'),
}, null, 2));
