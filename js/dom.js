import { urlRecurso } from './recursos.js';
/** h('p.clase', {onclick}, 'texto', nodo...) — el texto siempre se pinta como texto, nunca como HTML. */
export function h(tipo, atr, ...hijos) {
  const [t, ...clases] = tipo.split('.'), e = document.createElement(t || 'div');
  if (clases.length) e.className = clases.join(' ');
  if (atr && (atr instanceof Node || typeof atr !== 'object' || Array.isArray(atr))) { hijos.unshift(atr); atr = null; }
  for (const [k, v] of Object.entries(atr || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'disabled', 'hidden', 'open'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat(Infinity).filter(x => x != null && x !== false && x !== ''));
  return e;
}
export const $ = id => document.getElementById(id);
export const campo = (etiqueta, control, ayuda) => h('label.campo', h('span', etiqueta), control, ayuda && h('small', ayuda));
/** Las imágenes van siempre en <img>: así un archivo ajeno no puede ejecutar nada. */
export function imagen(ref, alt = 'Imagen de la prueba') {
  if (!ref) return null;
  const e = h('img.figura', { alt });
  urlRecurso(ref).then(u => e.src = u).catch(x => e.replaceWith(h('p.vacio', x.message)));
  return e;
}
