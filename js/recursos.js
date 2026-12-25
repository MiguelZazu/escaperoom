// Imágenes y audios. Se guardan cifrados con una clave propia, que viaja dentro del expediente.
const TIPOS = /^(image\/(png|jpeg|webp|svg\+xml)|audio\/(wav|mpeg|mp4))$/;
const aB64 = u => btoa(String.fromCharCode(...u)), deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');

let base;
const db = () => base ??= new Promise((ok, mal) => {
  const r = indexedDB.open('expediente047', 1);
  r.onupgradeneeded = () => ['borradores', 'recursos', 'probar'].forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(new Error('Este navegador no deja guardar borradores. ¿Estás en modo privado?'));
});
const pedir = async (almacen, modo, f) => {
  const t = (await db()).transaction(almacen, modo), r = f(t.objectStore(almacen));
  return new Promise((ok, mal) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => mal(t.error || new Error('No se ha podido guardar en este navegador.')); });
};
export const local = {
  poner: (a, v) => pedir(a, 'readwrite', s => s.put(v)), sacar: (a, id) => pedir(a, 'readonly', s => s.get(id)),
  quitar: (a, id) => pedir(a, 'readwrite', s => s.delete(id)), todos: a => pedir(a, 'readonly', s => s.getAll())
};

/** Cifra unos bytes. Devuelve la referencia que se guarda en el expediente y los datos cifrados. */
export async function cifrarRecurso(bytes, tipo) {
  if (!TIPOS.test(tipo)) throw new Error('Ese tipo de archivo no se admite.');
  const k = crypto.getRandomValues(new Uint8Array(32)), v = crypto.getRandomValues(new Uint8Array(12)), id = hex(crypto.getRandomValues(new Uint8Array(16)));
  const clave = await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
  return { ref: { id, tipo, k: aB64(k), v: aB64(v) }, datos: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: v }, clave, bytes)) };
}
export async function crearRecurso(blob) {
  const { ref, datos } = await cifrarRecurso(await blob.arrayBuffer(), blob.type.split(';')[0]);
  await local.poner('recursos', { id: ref.id, datos, t: Date.now() });
  return ref;
}
export async function datosRecurso(id) {
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('Recurso no válido.');
  const l = await local.sacar('recursos', id).catch(() => null);
  if (l) return l.datos;
  const r = await fetch(`casos/recursos/${id}.bin`);
  if (!r.ok) throw new Error('No se ha podido cargar una imagen o un audio. Si se acaba de publicar, espera un par de minutos.');
  return new Uint8Array(await r.arrayBuffer());
}
const urls = {};
export const urlRecurso = ref => urls[ref.id] ??= (async () => {
  if (!TIPOS.test(ref.tipo)) throw new Error('Recurso no válido.');
  const clave = await crypto.subtle.importKey('raw', deB64(ref.k), 'AES-GCM', false, ['decrypt']);
  const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(ref.v) }, clave, await datosRecurso(ref.id));
  return URL.createObjectURL(new Blob([claro], { type: ref.tipo }));
})().catch(e => { delete urls[ref.id]; throw e; });

/** Borra del navegador lo que ya no usa ningún borrador. */
export async function limpiarRecursos(enUso) {
  for (const r of await local.todos('recursos')) if (!enUso.has(r.id) && Date.now() - r.t > 864e5) await local.quitar('recursos', r.id);
}

/* ---------- preparar archivos ---------- */
/** Vuelve a codificar la imagen: la reduce y elimina datos ocultos, como la ubicación de las fotos. */
export async function prepararImagen(archivo) {
  const b = await createImageBitmap(archivo).catch(() => { throw new Error('No se puede abrir esa imagen. Usa PNG, JPG o WebP.'); });
  const e = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * e); c.height = Math.round(b.height * e);
  const x = c.getContext('2d'), sacar = (t, q) => new Promise(r => c.toBlob(r, t, q));
  x.drawImage(b, 0, 0, c.width, c.height);
  if (archivo.type === 'image/png') { const p = await sacar('image/png'); if (p.size < 1.5e6) return p; }
  x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  return sacar('image/jpeg', .86);
}
/** MP3 y M4A se dejan como están; el resto (grabaciones incluidas) pasa a WAV, que suena en todos los dispositivos. */
export async function prepararAudio(blob) {
  if (blob.size > 25e6) throw new Error('El audio es demasiado grande. Máximo 25 MB.');
  const tipo = blob.type.split(';')[0];
  if (blob instanceof File && ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a'].includes(tipo)) return new Blob([blob], { type: /mpeg|mp3/.test(tipo) ? 'audio/mpeg' : 'audio/mp4' });
  const ctx = new AudioContext(); let a;
  try { a = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { throw new Error('No se puede leer ese audio.'); } finally { ctx.close(); }
  if (a.duration > 300) throw new Error('El audio dura más de 5 minutos.');
  const hz = 22050, off = new OfflineAudioContext(1, Math.max(1, Math.ceil(a.duration * hz)), hz), n = off.createBufferSource();
  n.buffer = a; n.connect(off.destination); n.start();
  return new Blob([wav((await off.startRendering()).getChannelData(0), hz)], { type: 'audio/wav' });
}
export function wav(m, hz) {
  const d = new DataView(new ArrayBuffer(44 + m.length * 2)), t = (p, s) => [...s].forEach((c, i) => d.setUint8(p + i, c.charCodeAt(0)));
  t(0, 'RIFF'); d.setUint32(4, 36 + m.length * 2, true); t(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, hz, true); d.setUint32(28, hz * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); t(36, 'data'); d.setUint32(40, m.length * 2, true);
  m.forEach((x, i) => d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return d.buffer;
}
