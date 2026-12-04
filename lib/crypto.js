// Cifrado y contraseñas con WebCrypto (funciona igual en Cloudflare y en Node 22).

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Cloudflare no admite más de 100 000 iteraciones de PBKDF2.
const ITER = 100_000;

async function pbkdf2(pass, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256));
}

export async function hashPassword(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${b64(salt)}:${b64(await pbkdf2(pass, salt))}`;
}

export async function checkPassword(pass, stored) {
  const [salt, hash] = stored.split(':').map(unb64);
  const got = await pbkdf2(pass, salt);
  let diff = got.length ^ hash.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ hash[i];
  return diff === 0;
}

export const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]);

export const sha256 = async (s) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));

const aesKey = (keyB64) => crypto.subtle.importKey('raw', unb64(keyB64), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Cifra un objeto con AES-GCM. keyB64: 32 bytes en base64. */
export async function seal(obj, keyB64) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), enc.encode(JSON.stringify(obj)));
  return `${b64(iv)}:${b64(data)}`;
}

export async function open(sealed, keyB64) {
  const [iv, data] = sealed.split(':').map(unb64);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), data);
  return JSON.parse(new TextDecoder().decode(plain));
}
