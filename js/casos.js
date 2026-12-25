// Un expediente: textos generales a la vista y una cadena de pruebas, cada una cerrada con la respuesta anterior.
import { sellar, abrir, norm } from './cripto.js';
const INICIO = '047', ALMACEN = 'ea.casos';

/** fuente: {titulo, historia, reglas, alerta, final, figura, pruebas:[{titulo, enunciado, respuesta, pistas[], documento, intro}]} */
export async function sellarCaso(fuente, id, iter) {
  const cadena = []; let clave = INICIO, documento = '';
  for (const p of fuente.pruebas) {
    const conFigura = p.enunciado.includes('[FIGURA]');
    cadena.push(await sellar({ titulo: p.titulo, enunciado: p.enunciado.replace('[FIGURA]', '').trim(), figura: conFigura ? fuente.figura : '', pistas: p.pistas, intro: p.intro, documento }, clave, iter));
    clave = p.respuesta; documento = p.documento;
  }
  cadena.push(await sellar({ final: fuente.final, documento }, clave, iter));
  const { titulo, historia, reglas, alerta } = fuente;
  return { id, titulo, historia, reglas, alerta, pruebas: fuente.pruebas.length, cadena };
}
export const abrirPrueba = (caso, n, respuesta) => abrir(caso.cadena[n], n ? respuesta : INICIO);

export function validar(f) {
  if (!f.titulo.trim()) return 'Falta el título del expediente.';
  if (!f.pruebas.length) return 'Añade al menos una prueba.';
  for (const [i, p] of f.pruebas.entries()) {
    if (!p.titulo.trim() || !p.enunciado.trim()) return `A la prueba ${i + 1} le falta el título o el enunciado.`;
    if (!norm(p.respuesta)) return `La respuesta de la prueba ${i + 1} necesita letras o números.`;
  }
  return f.final.trim() ? '' : 'Falta el final de la historia.';
}

export const casosPropios = () => { try { return JSON.parse(localStorage[ALMACEN] || '{}'); } catch { return {}; } };
export function guardarPropio(caso, fuenteCifrada) { const c = casosPropios(); c[caso.id] = { caso, fuente: fuenteCifrada }; localStorage[ALMACEN] = JSON.stringify(c); }
export function borrarPropio(id) { const c = casosPropios(); delete c[id]; localStorage[ALMACEN] = JSON.stringify(c); }

export async function casosPublicados() { const r = await fetch('casos/indice.json'); if (!r.ok) throw new Error('No se ha podido cargar la lista de expedientes.'); return r.json(); }
export async function cargarCaso(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Expediente no válido.');
  const r = await fetch(`casos/${id}.json`);
  if (!r.ok) throw new Error('No se ha podido cargar el expediente.');
  return r.json();
}
