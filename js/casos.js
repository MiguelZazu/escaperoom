// Un expediente: textos generales a la vista y una cadena de pruebas, cada una cerrada con la respuesta anterior.
import { sellar, abrir, norm } from './cripto.js';
const INICIO = '047';
const REGLAS = 'Resolved cada prueba y escribid la respuesta para pasar a la siguiente. Podéis pedir pistas, pero el reloj pierde minutos. Gana el primer equipo que termina.';

export const nuevaPrueba = () => ({ titulo: '', intro: '', enunciado: '', respuesta: '', pistas: [], documento: '', imagen: null, audios: {} });
export const nuevaFuente = () => ({ titulo: '', historia: '', reglas: REGLAS, alerta: '', final: '', audios: {}, voz: { nombre: '', velocidad: .9, tono: .92 }, pruebas: [nuevaPrueba()] });

/** Adapta los expedientes del primer editor. crear(texto SVG) guarda la figura como imagen y devuelve su referencia. */
export async function actualizarFuente(f, crear) {
  const { figura, ...resto } = f, n = nuevaFuente(), pruebas = [];
  for (const p of f.pruebas) {
    const con = figura && p.enunciado.includes('[FIGURA]');
    pruebas.push({ ...nuevaPrueba(), ...p, enunciado: p.enunciado.replace('[FIGURA]', '').trim(), imagen: p.imagen || (con ? await crear(svgSuelto(figura)) : null) });
  }
  return { ...n, ...resto, audios: f.audios || {}, voz: { ...n.voz, ...f.voz }, pruebas };
}
function svgSuelto(s) {
  s = s.replaceAll('currentColor', '#1d2a26');
  if (!s.includes('xmlns=')) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s.replace(/<svg([^>]*?) width="(\d+)"(?![^>]* height=)/, '<svg$1 width="$2" height="$2"');
}
/** Todos los textos que se pueden narrar: o[k] es el texto y o.audios[k], su audio. */
export const narrables = f => [{ o: f, k: 'historia' }, { o: f, k: 'alerta' }, ...f.pruebas.flatMap(o => ['intro', 'enunciado', 'documento'].map(k => ({ o, k }))), { o: f, k: 'final' }];
export const recursosDe = f => [...new Set([...Object.values(f.audios || {}), ...f.pruebas.flatMap(p => [p.imagen, ...Object.values(p.audios || {})])].filter(Boolean).map(r => r.id))];

export async function sellarCaso(f, id, iter) {
  const cadena = []; let clave = INICIO, previo = { documento: '', audioDocumento: null };
  for (const p of f.pruebas) {
    const { titulo, intro, enunciado, imagen, pistas, audios: a } = p;
    cadena.push(await sellar({ titulo, intro, enunciado, imagen, pistas: pistas.map(x => (x || '').trim()).filter(Boolean), audios: { intro: a.intro, enunciado: a.enunciado }, ...previo }, clave, iter));
    clave = p.respuesta; previo = { documento: p.documento, audioDocumento: a.documento };
  }
  cadena.push(await sellar({ final: f.final, audioFinal: f.audios.final, ...previo }, clave, iter));
  const { titulo, historia, reglas, alerta, voz } = f;
  return { id, titulo, historia, reglas, alerta, voz, ia: narrables(f).some(({ o, k }) => o.audios[k]?.ia), audios: { historia: f.audios.historia, alerta: f.audios.alerta }, pruebas: f.pruebas.length, cadena };
}
export const abrirPrueba = (caso, n, respuesta) => abrir(caso.cadena[n], n ? respuesta : INICIO);

/** null si está completo; si no, qué falta y dónde. */
export function validar(f) {
  if (!f.titulo.trim()) return { texto: 'Falta el título del escape room.', seccion: 'historia' };
  if (!f.pruebas.length) return { texto: 'Añade al menos una prueba.', seccion: 'pruebas' };
  for (const [i, p] of f.pruebas.entries()) {
    const en = texto => ({ texto: `Prueba ${i + 1}: ${texto}`, seccion: 'pruebas', prueba: i });
    if (!p.titulo.trim()) return en('falta el título.');
    if (!p.enunciado.trim() && !p.imagen && !p.audios.enunciado) return en('falta el enunciado.');
    if (!norm(p.respuesta)) return en('la respuesta necesita letras o números.');
  }
  return f.final.trim() ? null : { texto: 'Falta el final de la historia.', seccion: 'final' };
}

async function bajar(ruta, error) { const r = await fetch(ruta, { cache: 'no-cache' }); if (!r.ok) throw new Error(error); return r.json(); }
export const casosPublicados = () => bajar('casos/indice.json', 'No se ha podido cargar la lista de escape rooms.');
export async function cargarCaso(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Escape room no válido.');
  return bajar(`casos/${id}.json`, 'No se ha podido cargar el escape room.');
}
