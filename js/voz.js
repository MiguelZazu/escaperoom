// Lectura en voz alta con la voz del propio navegador.
const S = window.speechSynthesis;
let ultimo = '';
export const hayVoz = !!S;
export const vozActiva = () => { try { return localStorage['ea.voz'] !== 'no'; } catch { return true; } };
export function callar() { S?.cancel(); }
export function leer(texto, forzar) {
  ultimo = texto;
  if (!S || !texto || (!forzar && !vozActiva())) return;
  S.cancel();
  const voces = S.getVoices().filter(v => v.lang.startsWith('es'));
  const voz = voces.find(v => /pablo|alvaro|álvaro|jorge|enrique|diego/i.test(v.name)) || voces.find(v => v.lang === 'es-ES') || voces[0];
  // por frases: algunos navegadores cortan los textos largos
  for (const f of texto.replace(/[\[\]_·]/g, ' ').split(/(?<=[.?!:\n])\s+/)) if (f.trim()) {
    const u = new SpeechSynthesisUtterance(f);
    u.lang = 'es-ES'; if (voz) u.voice = voz; u.rate = .9; u.pitch = .92;
    S.speak(u);
  }
}
export function alternarVoz() {
  const activa = !vozActiva();
  try { localStorage['ea.voz'] = activa ? 'si' : 'no'; } catch { /* sin almacenamiento */ }
  activa ? leer(ultimo) : callar();
  return activa;
}
