// Cifrado: las pruebas se abren con la respuesta anterior y los mensajes con el código de sala.
const texto = new TextEncoder(), lector = new TextDecoder();

/** Quita tildes, espacios, signos y mayúsculas para comparar respuestas. */
export const norm = s => String(s).normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

const aB64 = u => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const azar = n => crypto.getRandomValues(new Uint8Array(n));

async function bits(clave, sal, iter, n) {
  const base = await crypto.subtle.importKey('raw', texto.encode(clave), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: iter, hash: 'SHA-256' }, base, n));
}
const aes = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function sellar(datos, clave, iter = 600000) {
  const s = azar(16), v = azar(12), k = await aes(await bits(norm(clave), s, iter, 256));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: v }, k, texto.encode(JSON.stringify(datos)));
  return { i: iter, s: aB64(s), v: aB64(v), c: aB64(new Uint8Array(c)) };
}

/** Lanza un error si la clave no es la correcta. */
export async function abrir(caja, clave) {
  const k = await aes(await bits(norm(clave), deB64(caja.s), caja.i, 256));
  return JSON.parse(lector.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(caja.v) }, k, deB64(caja.c))));
}

/** Del código de sala salen el canal (que no lo revela) y la clave de los mensajes. */
export async function claveSala(codigo) {
  const d = await bits(norm(codigo), texto.encode('expediente047/sala/v3'), 300000, 384);
  const k = await aes(d.slice(16));
  return {
    tema: [...d.slice(0, 16)].map(x => x.toString(16).padStart(2, '0')).join(''),
    async cifrar(o) {
      const v = azar(12), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: v }, k, texto.encode(JSON.stringify(o))));
      return aB64(v) + '.' + aB64(c);
    },
    async descifrar(m) {
      const [v, c] = m.split('.').map(deB64);
      return JSON.parse(lector.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v }, k, c)));
    }
  };
}
