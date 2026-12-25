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
/** Las figuras se muestran como imagen: así un SVG ajeno no puede ejecutar nada. */
export function figura(svg) {
  if (!svg) return null;
  let s = svg.replaceAll('currentColor', '#1d2a26');
  if (!s.includes('xmlns=')) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return h('img.figura', { src: 'data:image/svg+xml,' + encodeURIComponent(s), alt: 'Figura de la prueba' });
}
