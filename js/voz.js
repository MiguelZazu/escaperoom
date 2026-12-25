// Lectura en voz alta: el audio del expediente si lo hay; si no, la voz del navegador.
import { urlRecurso } from './recursos.js';
const S = window.speechSynthesis, altavoz = new Audio();
let ultimo = [], voz = {}, turno = 0;
export const vocesEspanolas = () => (S?.getVoices() || []).filter(v => /^es\b/i.test(v.lang));
export const configurarVoz = v => { voz = v || {}; };
export const vozActiva = () => { try { return localStorage['ea.voz'] !== 'no'; } catch { return true; } };

// Los móviles solo dejan sonar un reproductor que se haya usado tras una pulsación.
addEventListener('click', () => { if (altavoz.paused && !altavoz.src) { altavoz.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQAAAAA='; altavoz.play().catch(() => {}); } }, { once: true, capture: true });

export function callar() { turno++; S?.cancel(); altavoz.pause(); }
function elegir() {
  const l = vocesEspanolas();
  return l.find(v => v.name === voz.nombre) || l.find(v => /pablo|alvaro|álvaro|jorge|enrique|diego/i.test(v.name)) || l.find(v => v.lang === 'es-ES') || l[0];
}
const sonar = url => new Promise((ok, mal) => { altavoz.onended = ok; altavoz.onpause = ok; altavoz.onerror = mal; altavoz.src = url; altavoz.play().catch(mal); });
function hablar(texto) {
  // por frases: algunos navegadores cortan los textos largos
  const frases = texto.replace(/[\[\]_·]/g, ' ').split(/(?<=[.?!:\n])\s+/).filter(f => f.trim()), v = elegir();
  if (!S || !frases.length) return;
  return new Promise(ok => frases.forEach((f, i) => {
    const u = new SpeechSynthesisUtterance(f);
    u.lang = v?.lang || 'es-ES'; if (v) u.voice = v; u.rate = voz.velocidad || .9; u.pitch = voz.tono ?? .92;
    if (i === frases.length - 1) u.onend = u.onerror = ok;
    S.speak(u);
  }));
}
/** partes: [{texto, audio}] en orden. */
export async function leer(partes, forzar) {
  callar(); ultimo = partes;
  if (!forzar && !vozActiva()) return;
  const yo = turno;
  for (const { texto, audio } of partes) {
    if (yo !== turno) return;
    if (audio) { try { const url = await urlRecurso(audio); if (yo !== turno) return; await sonar(url); continue; } catch { if (yo !== turno) return; } }
    if (texto) await hablar(texto);
  }
}
/** Deja un texto listo para «Escuchar» sin leerlo solo. */
export const preparar = partes => { callar(); ultimo = partes; };
export const repetir = () => leer(ultimo, true);
export function alternarVoz() {
  const activa = !vozActiva();
  try { localStorage['ea.voz'] = activa ? 'si' : 'no'; } catch { /* sin almacenamiento */ }
  activa ? leer(ultimo) : callar();
  return activa;
}
