// Fish Audio: convierte textos en MP3 desde el editor. Los jugadores solo reciben el audio, nunca la clave.
const API = 'https://api.fish.audio';
/** Fish cobra como s3-pro cualquier nombre que no reconozca: no cambiar estos sin comprobarlos. */
export const MODELOS = { 's3-pro-free': 'Gratis', 's3-pro': 'Pro, gasta saldo de Fish Audio' };

const ERRORES = { 400: 'Fish Audio no acepta esta voz o este texto. Prueba con otra voz.', 401: 'La clave de Fish Audio no es válida.', 402: 'Tu cuenta de Fish Audio no tiene saldo. Elige la calidad gratis o recarga.',
  403: 'La clave de Fish Audio no tiene permiso para esto.', 404: 'Esa voz ya no existe en Fish Audio.', 429: 'Fish Audio está recibiendo demasiadas peticiones. Espera un poco y repite.', 503: 'Fish Audio está saturado. Inténtalo dentro de un rato.' };
const fallo = estado => Object.assign(new Error(ERRORES[estado] || `Fish Audio ha respondido con un error (${estado}).`), { fish: estado });
async function pedir(ruta, clave, o = {}) {
  try { return await fetch(API + ruta, { ...o, headers: { ...o.headers, ...(clave && { Authorization: 'Bearer ' + clave }) }, signal: AbortSignal.timeout(120000) }); }
  catch (e) { throw new Error(e.name === 'TimeoutError' ? 'Fish Audio tarda demasiado. Inténtalo de nuevo.' : 'No hay conexión con Fish Audio.'); }
}
export async function comprobarFish(clave) { const r = await pedir('/apikey/self', clave); if (r.status === 401) throw fallo(401); }

/** Voces del catálogo (con licencia o diseñadas por Fish) o las de tu cuenta. */
export async function buscarVoces(clave, { texto = '', mias = false, pagina = 1 } = {}) {
  const q = new URLSearchParams({ page_size: 12, page_number: pagina });
  if (texto) q.set('title', texto);
  if (mias) q.set('self', 'true'); else { q.set('language', 'es'); ['licensed', 'pvc', 'voice_design'].forEach(s => q.append('source', s)); }
  const r = await pedir('/model?' + q, clave); if (!r.ok) throw fallo(r.status);
  const j = await r.json();
  return { hayMas: !!j.has_more, voces: j.items.filter(v => v.type === 'tts' && v.state === 'trained').map(v => ({ id: v._id, nombre: v.title, muestra: v.samples?.[0]?.audio || '' })) };
}
export async function generarAudio(clave, { id, modelo }, texto, espera = 2000) {
  if (!(modelo in MODELOS)) throw new Error('Elige la calidad de la voz.');
  for (let i = 0; ; i++) {
    const r = await pedir('/v1/tts', clave, { method: 'POST', headers: { 'Content-Type': 'application/json', model: modelo },
      body: JSON.stringify({ text: texto.replace(/[■□⚖⚠📄📣]/gu, ' ').trim(), reference_id: id, format: 'mp3', mp3_bitrate: 64, language: 'es', latency: 'normal' }) });
    if (r.ok) { const b = await r.arrayBuffer(); if (!b.byteLength) throw new Error('Fish Audio ha devuelto un audio vacío. Inténtalo de nuevo.'); return new Blob([b], { type: 'audio/mpeg' }); }
    if (![429, 503].includes(r.status) || i > 2) throw fallo(r.status);
    await new Promise(ok => setTimeout(ok, espera * 2 ** i));
  }
}
/** Identifica con qué texto y voz se generó un audio, para saber si se ha quedado antiguo. */
export function huella(fish, texto) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of `${fish?.id}|${fish?.modelo}|${texto.trim()}`) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  return ((a ^ a >>> 16) >>> 0).toString(36) + ((b ^ b >>> 13) >>> 0).toString(36);
}
