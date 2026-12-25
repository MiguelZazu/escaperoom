import { sellar, abrir, norm } from './cripto.js';
import { sellarCaso, validar, casosPropios, guardarPropio, borrarPropio } from './casos.js';
import { nuevoId } from './juego.js';
import { h, $, campo } from './dom.js';

let id = null, figuraActual = '', cambios = false, relojNota;
function nota(t, bien) { const n = $('nota'); n.textContent = t; n.className = 'visible' + (bien ? ' bien' : ''); clearTimeout(relojNota); relojNota = setTimeout(() => n.className = '', 6000); }
const hacer = f => async e => { e?.preventDefault?.(); document.body.classList.add('ocupado'); try { await f(e); } catch (x) { console.error(x); nota(x.message); } finally { document.body.classList.remove('ocupado'); } };
addEventListener('beforeunload', e => { if (cambios) e.preventDefault(); });

function dialogo(texto, boton, accion, conClave) {
  const clave = h('input', { type: 'password', required: true, autocomplete: 'off' });
  const d = h('dialog', h('form', { onsubmit: hacer(async () => { await accion(clave.value); d.close(); }) }, h('p', texto), conClave && campo('Contraseña', clave),
    h('div.fila', h('button', { type: 'button', onclick: () => d.close() }, 'Cancelar'), h('button.principal', boton))));
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
}
async function descifrar(caja, clave) { try { return await abrir(caja, clave); } catch { throw new Error('La contraseña no es correcta.'); } }

function inicio() {
  cambios = false;
  const propios = Object.entries(casosPropios()), archivo = h('input', { type: 'file', accept: '.expediente', hidden: true, onchange: hacer(async e => {
    let j; try { j = JSON.parse(await e.target.files[0].text()); } catch { /* no es JSON */ }
    e.target.value = '';
    if (j?.formato !== 'expediente047') throw new Error('Ese archivo no es un expediente.');
    dialogo(`Abrir «${j.titulo}»`, 'Abrir', async c => editar(await descifrar(j.fuente, c), null, c), true);
  }) });
  $('vista').replaceChildren(h('section.hoja', h('h1', 'Editor de expedientes'),
    h('p', 'Aquí se ven las respuestas: no entres si vas a jugar. Los expedientes que guardes quedan en este navegador y aparecen al crear una partida desde él.'),
    h('div.fila', h('button.principal', { onclick: () => editar() }, 'Nuevo expediente'), h('button', { onclick: () => archivo.click() }, 'Abrir archivo'), archivo)),
  h('section.hoja', h('h2', 'Guardados en este navegador'), propios.length ? h('ul.control', propios.map(([k, { caso, fuente }]) => h('li', h('b', caso.titulo), h('small', `${caso.pruebas} pruebas`),
    h('div.fila', h('button', { onclick: () => dialogo(`Editar «${caso.titulo}»`, 'Editar', async c => editar(await descifrar(fuente, c), k, c), true) }, 'Editar'),
      h('button', { onclick: () => descargar(caso.titulo, fuente) }, 'Descargar copia'),
      h('button.rojo', { onclick: () => dialogo(`¿Eliminar «${caso.titulo}» de este navegador? No se puede deshacer.`, 'Eliminar', async () => { borrarPropio(k); inicio(); }) }, 'Eliminar'))))) : h('p.vacio', 'Todavía no hay ninguno.')),
  h('p.pie', h('a', { href: './' }, 'Volver al juego')));
}
function descargar(titulo, fuente) {
  const u = URL.createObjectURL(new Blob([JSON.stringify({ formato: 'expediente047', titulo, fuente })], { type: 'application/json' }));
  h('a', { href: u, download: (titulo.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'expediente') + '.expediente' }).click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
const area = (n, v, filas = 3) => h('textarea', { name: n, rows: filas, value: v || '' });
function tarjeta(p = {}) {
  const s = h('section.hoja.una', h('h2'), campo('Título', h('input', { name: 'titulo', value: p.titulo || '' })), campo('Introducción, se muestra y se lee en voz alta', area('intro', p.intro)),
    campo('Enunciado', area('enunciado', p.enunciado, 5), figuraActual ? 'Escribe [FIGURA] donde haga falta para mostrar el dibujo.' : ''),
    campo('Respuesta', h('input', { name: 'respuesta', value: p.respuesta || '' }), 'No importan mayúsculas, tildes, espacios ni signos.'),
    campo('Pistas, una por línea y hasta tres', area('pistas', (p.pistas || []).join('\n'))), campo('Documento que se consigue al resolverla', area('documento', p.documento, 2)),
    h('button.rojo', { type: 'button', onclick: () => { s.remove(); numerar(); cambios = true; } }, 'Quitar prueba'));
  return s;
}
const numerar = () => document.querySelectorAll('.una').forEach((s, i) => s.querySelector('h2').textContent = 'Prueba ' + (i + 1));

function editar(f = {}, clavePropia = null, clave = '') {
  id = clavePropia; figuraActual = f.figura || ''; cambios = false;
  const pruebas = h('div', (f.pruebas || [{}]).map(tarjeta));
  const form = h('form', { onsubmit: hacer(() => guardar(form)), oninput: () => cambios = true },
    h('section.hoja', h('h1', f.titulo ? 'Editar expediente' : 'Nuevo expediente'), campo('Título', h('input', { name: 'g_titulo', maxlength: 60, value: f.titulo || '' })), campo('Historia', area('g_historia', f.historia)),
      campo('Cómo se juega', area('g_reglas', f.reglas ?? 'Resolved cada prueba y escribid la respuesta para pasar a la siguiente. Podéis pedir pistas, pero el reloj pierde minutos. Gana el primer equipo que termina.')),
      campo('Comunicado inicial', area('g_alerta', f.alerta))),
    pruebas, h('p', h('button', { type: 'button', onclick: () => { pruebas.append(tarjeta()); numerar(); pruebas.lastChild.scrollIntoView({ behavior: 'smooth' }); } }, 'Añadir prueba')),
    h('section.hoja', campo('Final de la historia', area('g_final', f.final, 5)), campo('Contraseña del expediente', h('input', { name: 'g_clave', value: clave, autocomplete: 'off' }), 'La necesitarás para volver a editarlo. Mínimo 6 letras o números.'),
      h('div.fila', h('button.principal', 'Guardar'), h('button', { type: 'button', onclick: () => cambios ? dialogo('Hay cambios sin guardar. ¿Salir y perderlos?', 'Salir', async () => inicio()) : inicio() }, 'Volver'))));
  $('vista').replaceChildren(form); numerar(); scrollTo(0, 0);
}
async function guardar(form) {
  const g = n => form.elements['g_' + n].value.trim(), clave = g('clave');
  const f = { titulo: g('titulo'), historia: g('historia'), reglas: g('reglas'), alerta: g('alerta'), final: g('final'), figura: figuraActual,
    pruebas: [...form.querySelectorAll('.una')].map(s => { const v = n => s.querySelector(`[name=${n}]`).value.trim(); return { titulo: v('titulo'), intro: v('intro'), enunciado: v('enunciado'), respuesta: v('respuesta'), documento: v('documento'), pistas: v('pistas').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3) }; }) };
  const falta = validar(f); if (falta) throw new Error(falta);
  if (norm(clave).length < 6) throw new Error('La contraseña necesita al menos 6 letras o números.');
  nota('Guardando…', true);
  const caso = await sellarCaso(f, id || 'propio-' + nuevoId());
  guardarPropio(caso, await sellar(f, clave)); inicio(); nota('Expediente guardado. Ya puedes elegirlo al crear una partida.', true);
}
inicio();
