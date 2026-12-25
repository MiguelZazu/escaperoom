import { abrir as abrirCaja } from './cripto.js';
import { REPO } from './config.js';
import { nuevaFuente, nuevaPrueba, actualizarFuente, validar, recursosDe, narrables } from './casos.js';
import { MODELOS, buscarVoces, comprobarFish, generarAudio, huella } from './fish.js';
import { crearGitHub } from './github.js';
import { listar, abrirFuente, comprobarContrasena, publicarCaso, eliminarCaso, Conflicto } from './biblioteca.js';
import { local, crearRecurso, urlRecurso, limpiarRecursos, prepararImagen, prepararAudio } from './recursos.js';
import { leer, callar, configurarVoz, vocesEspanolas } from './voz.js';
import { nuevoId } from './juego.js';
import { h, $, campo, imagen } from './dom.js';

const CLAVE = 'ea.editor.clave', VOLVER = 'ea.editor.volver', ELIMINADOS = 'ea.editor.eliminados', PASE = 'ea.editor.pase', ANTIGUOS = 'ea.casos';
let contrasena = sessionStorage[PASE] || localStorage[PASE] || '';
let E = null; // escape room abierto: {id, fuente, base, sucio, seccion, prueba}

/* ---------- utilidades ---------- */
let relojNota, trabajando = false;
function nota(t, bien) { const n = $('nota'); n.textContent = t; n.className = t ? 'visible' + (bien ? ' bien' : '') : ''; clearTimeout(relojNota); relojNota = setTimeout(() => n.className = '', 7000); }
const hacer = f => async ev => {
  ev?.preventDefault?.(); if (trabajando) return;
  trabajando = true; nota(''); document.body.classList.add('ocupado');
  try { await f(ev); } catch (e) { console.error(e); nota(e.message || 'Algo ha fallado. Inténtalo de nuevo.'); }
  finally { trabajando = false; document.body.classList.remove('ocupado'); }
};
/** Ventana con contenido y un botón de acción. Se cierra si la acción termina bien. */
function dialogo(contenido, boton, accion, { peligro, ancho } = {}) {
  const fallo = h('p', { role: 'alert', style: 'color:var(--rojo);font-weight:600' });
  const d = h(ancho ? 'dialog.ancho' : 'dialog', h('form', { onsubmit: hacer(async ev => { fallo.textContent = ''; try { await accion(new FormData(ev.target)); d.close(); } catch (e) { console.error(e); fallo.textContent = e.message; } }) }, contenido, fallo,
    h('div.fila', h('button', { type: 'button', onclick: () => d.close() }, 'Cancelar'), h(peligro ? 'button.rojo' : 'button.principal', boton))));
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
}
const plural = n => n + (n === 1 ? ' prueba' : ' pruebas');
function barra(titulo, ...mandos) { $('barra').replaceChildren(h('span.marca', titulo), h('span.mandos', mandos)); }

/* ---------- acceso ---------- */
function acceso() {
  barra('Editor de escape rooms', h('a', { href: './' }, 'Ir al juego'));
  $('vista').replaceChildren(h('section.hoja.acceso', h('h1', 'Editor de escape rooms'), h('p', 'Aquí se ven todas las respuestas. No entres si vas a jugar.'),
    h('form', { onsubmit: hacer(async ev => {
      const d = new FormData(ev.target), c = d.get('pase').trim();
      await comprobarContrasena(c);
      contrasena = c; sessionStorage[PASE] = c; if (d.get('recordar')) localStorage[PASE] = c;
      await biblioteca();
    }) }, campo('Contraseña de editor', h('input', { name: 'pase', type: 'password', required: true, autocomplete: 'current-password' })),
    h('label.marca-si', h('input', { type: 'checkbox', name: 'recordar' }), 'Recordarla en este navegador'), h('button.principal', 'Entrar'))));
  $('vista').querySelector('input').focus();
}

/* ---------- clave de GitHub ---------- */
const enlaceClave = `https://github.com/settings/personal-access-tokens/new?name=Editor+de+escape+rooms&target_name=${REPO.dueno}&expires_in=365&contents=write`;
/** Llama a seguir(gh). La primera vez pide la clave; si deja de servir, la vuelve a pedir. */
function conGitHub(seguir) {
  const clave = localStorage[CLAVE];
  if (clave) return seguir(crearGitHub({ ...REPO, clave })).catch(e => { if ([401, 403, 404].includes(e.estado)) { delete localStorage[CLAVE]; pedirClave(seguir, e.message); } else throw e; });
  pedirClave(seguir);
}
function pedirClave(seguir, motivo) {
  nota('');
  dialogo([h('h2', 'Conectar con GitHub'), motivo && h('p', h('b', motivo)), h('p', 'Para publicar hace falta una clave que solo sirva para este repositorio. Se pide una vez y queda guardada en este navegador.'),
    h('ol', h('li', h('a', { href: enlaceClave, target: '_blank', rel: 'noopener' }, 'Abre esta página de GitHub'), ` con la cuenta ${REPO.dueno}.`),
      h('li', 'En «Repository access» elige «Only select repositories» y marca ', h('b', REPO.repo), '.'), h('li', 'Comprueba que en «Permissions» aparece «Contents» con «Read and write».'), h('li', 'Pulsa «Generate token», cópialo y pégalo aquí.')),
    campo('Clave', h('input', { name: 'clave', type: 'password', required: true, autocomplete: 'off' }))],
  'Guardar y continuar', async d => {
    const clave = d.get('clave').trim(), gh = crearGitHub({ ...REPO, clave });
    await gh.comprobar(); localStorage[CLAVE] = clave; await seguir(gh);
  }, { ancho: true });
}

/* ---------- biblioteca ---------- */
const eliminados = () => JSON.parse(sessionStorage[ELIMINADOS] || '[]');
/** Une lo publicado con los borradores de este navegador. Tras publicar, el borrador se conserva hasta que la web se actualiza. */
async function reunir() {
  const [todo, guardados] = await Promise.all([listar(), local.todos('borradores')]);
  const web = todo.filter(e => !eliminados().includes(e.version)), borradores = [];
  for (const b of guardados) {
    const e = web.find(x => x.id === b.id);
    if (b.publicada && (e?.version === b.publicada || Date.now() - b.t > 9e5)) await local.quitar('borradores', b.id); else borradores.push(b);
  }
  return [...web.map(e => ({ ...e, publicado: true, borrador: borradores.find(b => b.id === e.id) })),
    ...borradores.filter(b => !web.some(e => e.id === b.id)).map(b => ({ id: b.id, publicado: !!b.publicada, version: b.publicada, borrador: b }))];
}
async function biblioteca() {
  callar(); E = null;
  const obras = await reunir(), enPrueba = await local.sacar('probar', 'actual');
  limpiarRecursos(new Set([...obras.map(o => o.borrador), enPrueba].filter(Boolean).flatMap(b => recursosDe(b.fuente)))).catch(() => {});
  barra('Editor de escape rooms', h('a', { href: './' }, 'Ir al juego'));
  $('vista').replaceChildren(h('div.cabecera', h('h1', 'Escape rooms'), h('button.principal', { onclick: () => editar({ id: nuevoId(), fuente: nuevaFuente(), base: null }) }, 'Crear escape room')),
    h('div.biblioteca', obras.length ? obras.map(tarjeta) : h('p', 'Todavía no hay ninguno. Crea el primero.')), antiguos() || '',
    h('p.cuenta', localStorage[CLAVE] && h('button.plano', { onclick: () => { delete localStorage[CLAVE]; biblioteca(); nota('Este navegador ya no puede publicar hasta que vuelvas a poner la clave.', true); } }, 'Olvidar la clave de GitHub'), ' ',
      h('button.plano', { onclick: () => { delete sessionStorage[PASE]; delete localStorage[PASE]; contrasena = ''; acceso(); } }, 'Cerrar el editor')));
  scrollTo(0, 0);
}
const cargar = async o => o.borrador ? { id: o.id, fuente: o.borrador.fuente, base: o.borrador.base } : await (async () => { const { version, fuente } = await abrirFuente(o.id, contrasena); return { id: o.id, fuente, base: version }; })();
function tarjeta(o) {
  const titulo = o.borrador?.fuente.titulo || o.titulo || 'Sin título', n = o.borrador ? o.borrador.fuente.pruebas.length : o.pruebas;
  return h('article.hoja.obra', h('div', h('h2', titulo), h('p', plural(n) + ' · ', o.borrador ? h('span.estado-borrador', o.borrador.publicada ? 'Publicado, llegando a la web' : o.publicado ? 'Cambios sin publicar' : 'Borrador, solo en este navegador') : 'Publicado')),
    h('div.fila', h('button.principal', { onclick: hacer(async () => editar(await cargar(o))) }, 'Editar'), h('button', { onclick: hacer(async () => probar((await cargar(o)).fuente, 0)) }, 'Probar'),
      h('button', { onclick: hacer(async () => { const f = structuredClone((await cargar(o)).fuente); f.titulo = (f.titulo + ' (copia)').slice(0, 60); await guardarLocal({ id: nuevoId(), fuente: f, base: null }); await biblioteca(); nota('Copia creada como borrador.', true); }) }, 'Duplicar'),
      o.publicado && o.borrador && !o.borrador.publicada && h('button', { onclick: () => dialogo(h('p', `¿Descartar los cambios de «${titulo}»? Se queda la versión publicada.`), 'Descartar cambios', async () => { await local.quitar('borradores', o.id); await biblioteca(); }, { peligro: true }) }, 'Descartar cambios'),
      h('button.rojo', { onclick: () => eliminar(o, titulo) }, 'Eliminar')));
}
function eliminar(o, titulo) {
  if (!o.publicado) return dialogo(h('p', `¿Eliminar el borrador «${titulo}»? No se puede deshacer.`), 'Eliminar', async () => { await local.quitar('borradores', o.id); await biblioteca(); }, { peligro: true });
  dialogo(h('p', `¿Eliminar «${titulo}» de la web? Nadie podrá crear partidas con él.`), 'Eliminar', async () => {
    await conGitHub(async gh => { await eliminarCaso(gh, { id: o.id, titulo }); sessionStorage[ELIMINADOS] = JSON.stringify([...eliminados(), o.version, o.borrador?.publicada]); await local.quitar('borradores', o.id); await biblioteca(); nota('Eliminado. Desaparecerá de la web en un par de minutos.', true); });
  }, { peligro: true });
}
/** Lo creado con el primer editor estaba guardado en el navegador con su propia contraseña. */
function antiguos() {
  let l = {}; try { l = JSON.parse(localStorage[ANTIGUOS] || '{}'); } catch { /* nada que recuperar */ }
  const c = Object.entries(l); if (!c.length) return null;
  return h('section.hoja', { style: 'margin-top:24px' }, h('h2', 'Del editor anterior'), h('ul.control', c.map(([id, { caso, fuente }]) => h('li', h('b', caso.titulo), ' ',
    h('button', { onclick: () => dialogo([h('p', `Pon la contraseña que elegiste para «${caso.titulo}».`), campo('Contraseña', h('input', { name: 'c', type: 'password', required: true }))], 'Recuperar', async d => {
      let v; try { v = await abrirCaja(fuente, d.get('c')); } catch { throw new Error('La contraseña no es correcta.'); }
      const f = await actualizarFuente(v, svg => crearRecurso(new Blob([svg], { type: 'image/svg+xml' })));
      await guardarLocal({ id: nuevoId(), fuente: f, base: null }); delete l[id]; localStorage[ANTIGUOS] = JSON.stringify(l); await biblioteca();
    }) }, 'Recuperar')))));
}

/* ---------- borradores ---------- */
const guardarLocal = ({ id, fuente, base, publicada }) => local.poner('borradores', { id, fuente, base, publicada, t: Date.now() });
let relojGuardar;
const estado = t => { if ($('estado')) $('estado').textContent = t; };
function tocado() {
  E.sucio = true; E.publicada = undefined; estado('Guardando…'); clearTimeout(relojGuardar);
  relojGuardar = setTimeout(guardarYa, 500);
}
async function guardarYa() {
  clearTimeout(relojGuardar); if (!E?.sucio) return;
  const yo = E; yo.sucio = false;
  try { await guardarLocal(yo); if (E === yo && !yo.sucio) estado('Borrador guardado'); } catch (e) { yo.sucio = true; estado('Sin guardar'); nota(e.message); }
}
addEventListener('visibilitychange', () => { if (document.hidden) guardarYa(); });
addEventListener('beforeunload', e => { if (E?.sucio) { guardarYa(); e.preventDefault(); } });
async function probar(fuente, n = 0) {
  const falta = validar(fuente); if (falta) throw Object.assign(new Error(falta.texto), { falta });
  await local.poner('probar', { id: 'actual', fuente }); await guardarYa();
  if (E) sessionStorage[VOLVER] = JSON.stringify({ id: E.id, seccion: E.seccion, prueba: E.prueba });
  location.href = './?probar=' + n;
}

/* ---------- edición ---------- */
const SECCIONES = { historia: 'Historia', pruebas: 'Pruebas', voz: 'Voz', final: 'Final' };
function editar(e) { E = { seccion: 'historia', prueba: 0, sucio: false, ...e }; pintar(); }
function irA(falta) { E.seccion = falta.seccion; if (falta.prueba !== undefined) E.prueba = falta.prueba; pintar(); nota(falta.texto); }
const conAviso = f => hacer(async () => { try { await f(); } catch (e) { if (e.falta) irA(e.falta); else throw e; } });

function pintar() {
  callar(); grabadora?.stop(); configurarVoz(E.fuente.voz);
  barra(E.fuente.titulo || 'Sin título', h('span', { id: 'estado', role: 'status' }), h('button.plano', { onclick: hacer(async () => { await guardarYa(); await biblioteca(); }) }, 'Volver'),
    h('button', { onclick: conAviso(() => probar(E.fuente, E.seccion === 'pruebas' ? E.prueba : 0)) }, 'Probar'), h('button.principal', { onclick: conAviso(publicar) }, 'Publicar'));
  $('vista').replaceChildren(h('div.secciones', { role: 'tablist' }, Object.entries(SECCIONES).map(([k, t]) => h('button', { role: 'tab', 'aria-selected': String(E.seccion === k), onclick: () => { E.seccion = k; pintar(); } }, t))),
    h('section.hoja.panel', { role: 'tabpanel' }, { historia, pruebas, voz, final }[E.seccion]()));
  scrollTo(0, 0);
}
const escribir = (o, k, filas, mas = {}) => filas ? h('textarea', { rows: filas, value: o[k], oninput: e => { o[k] = e.target.value; tocado(); }, ...mas })
  : h('input', { value: o[k], oninput: e => { o[k] = e.target.value; tocado(); }, ...mas });
/** Campo de texto con su audio: k es a la vez el nombre del texto y el del audio. */
const narrado = (etiqueta, o, k, filas, ayuda) => { const a = audio(o, k); return h('div.bloque', { oninput: () => a.revisar() }, campo(etiqueta, escribir(o, k, filas), ayuda), a); };

function historia() {
  const f = E.fuente;
  return h('div', campo('Título', escribir(f, 'titulo', 0, { maxlength: 60, onchange: () => $('barra').querySelector('.marca').textContent = f.titulo || 'Sin título' })),
    narrado('Historia', f, 'historia', 4, 'Se ve en la sala de espera.'), campo('Cómo se juega', escribir(f, 'reglas', 4)), narrado('Comunicado inicial', f, 'alerta', 7, 'Aparece y se lee al empezar la primera prueba.'));
}
const final = () => h('div', narrado('Final de la historia', E.fuente, 'final', 10, 'Lo ve quien gana, al resolver la última prueba.'));

function pruebas() {
  const l = E.fuente.pruebas, i = E.prueba = Math.min(E.prueba, l.length - 1), p = l[i];
  const ir = n => { E.prueba = n; pintar(); }, mover = d => { l.splice(i + d, 0, ...l.splice(i, 1)); tocado(); ir(i + d); };
  const lista = h('nav', { 'aria-label': 'Pruebas' }, h('ol.indice', l.map((x, n) => h('li', h('button', { 'aria-current': String(n === i), onclick: () => ir(n) }, h('span', n + 1 + '.'), h('span', x.titulo || 'Sin título'))))),
    h('button', { onclick: () => { l.push(nuevaPrueba()); tocado(); ir(l.length - 1); } }, 'Añadir prueba'));
  if (!p) return h('div.taller', lista, h('p.vacio', 'Añade la primera prueba.'));
  return h('div.taller', lista, h('div', h('div.fila.orden', h('h2', 'Prueba ' + (i + 1)), h('div.fila', h('button', { disabled: !i, onclick: () => mover(-1) }, 'Subir'), h('button', { disabled: i === l.length - 1, onclick: () => mover(1) }, 'Bajar'),
    h('button.rojo', { onclick: () => dialogo(h('p', `¿Quitar la prueba «${p.titulo || i + 1}»?`), 'Quitar', async () => { l.splice(i, 1); tocado(); pintar(); }, { peligro: true }) }, 'Quitar'))),
  campo('Título', escribir(p, 'titulo', 0, { onchange: () => { lista.querySelectorAll('li')[i].querySelector('span:last-child').textContent = p.titulo || 'Sin título'; } })),
  narrado('Introducción', p, 'intro', 5), narrado('Enunciado', p, 'enunciado', 6), ilustracion(p),
  campo('Respuesta', escribir(p, 'respuesta', 0, { autocomplete: 'off' }), 'No importan mayúsculas, tildes, espacios ni signos.'),
  h('fieldset.pistas', h('legend', 'Pistas'), [0, 1, 2].map(n => h('input', { value: p.pistas[n] || '', placeholder: 'Pista ' + (n + 1), 'aria-label': 'Pista ' + (n + 1), oninput: e => { while (p.pistas.length < n) p.pistas.push(''); p.pistas[n] = e.target.value; tocado(); } }))),
  narrado('Documento que se consigue', p, 'documento', 2, 'Se entrega al resolver la prueba y queda en el archivo de los jugadores.')));
}
/** Botón que abre el selector de archivos del dispositivo. */
function elegirArchivo(texto, accept, usar) {
  const i = h('input', { type: 'file', accept, hidden: true, onchange: hacer(async () => { const f = i.files[0]; i.value = ''; if (f) await usar(f); }) });
  return [h('button.chico', { type: 'button', onclick: () => i.click() }, texto), i];
}
function ilustracion(p) {
  const caja = h('div.bloque');
  const pinta = () => caja.replaceChildren(...[h('div.campo', h('span', 'Imagen')), p.imagen && imagen(p.imagen), h('div.fila', elegirArchivo(p.imagen ? 'Cambiar imagen' : 'Añadir imagen', 'image/png,image/jpeg,image/webp', async f => { p.imagen = await crearRecurso(await prepararImagen(f)); tocado(); pinta(); }),
    p.imagen && h('button.chico.rojo', { type: 'button', onclick: () => { p.imagen = null; tocado(); pinta(); } }, 'Quitar imagen'))].filter(Boolean));
  pinta(); return caja;
}

/* ---------- Fish Audio ---------- */
const FISH = 'ea.editor.fish';
/** Llama a seguir(clave). La pide la primera vez y cuando Fish la rechaza. */
function conFish(seguir) {
  const clave = localStorage[FISH];
  if (clave) return seguir(clave).catch(e => { if (e.fish !== 401) throw e; delete localStorage[FISH]; pedirFish(seguir, e.message); });
  pedirFish(seguir);
}
function pedirFish(seguir, motivo) {
  nota('');
  dialogo([h('h2', 'Conectar con Fish Audio'), motivo && h('p', h('b', motivo)), h('p', 'La clave se queda en este navegador y solo se envía a Fish Audio. No se publica con el escape room, y los jugadores no la necesitan.'),
    h('ol', h('li', h('a', { href: 'https://fish.audio/app/api-keys/', target: '_blank', rel: 'noopener' }, 'Abre tus claves de Fish Audio'), ' y crea una.'), h('li', 'Cópiala y pégala aquí.')),
    campo('Clave API', h('input', { name: 'clave', type: 'password', required: true, autocomplete: 'off' }))],
  'Guardar y continuar', async d => { const c = d.get('clave').trim(); await comprobarFish(c); localStorage[FISH] = c; await seguir(c); }, { ancho: true });
}
const antiguo = (o, k) => !!o.audios[k]?.ia && o.audios[k].ia !== huella(E.fuente.voz.fish, o[k]);
async function generar(clave, o, k) {
  const { fish } = E.fuente.voz, texto = o[k], yo = E;
  const ref = await crearRecurso(await generarAudio(clave, fish, texto));
  o.audios[k] = { ...ref, ia: huella(fish, texto) };
  if (E === yo) tocado(); else { yo.sucio = false; await guardarLocal(yo); }
}
/** Genera los audios que faltan y los que ya no coinciden con su texto. Respeta los grabados o subidos. */
function pendientes() { return narrables(E.fuente).filter(({ o, k }) => o[k].trim() && (!o.audios[k] || antiguo(o, k))); }
async function generarTodos(clave) {
  const l = pendientes(); let n = 0;
  try { for (const { o, k } of l) { nota(`Generando audio ${n + 1} de ${l.length}…`, true); await generar(clave, o, k); n++; } }
  catch (e) { if (n) e.message += ` Se han guardado ${n} de ${l.length}.`; throw e; }
  finally { if (E?.seccion === 'voz') pintar(); }
  nota(n === 1 ? 'Audio generado.' : `${n} audios generados.`, true);
}
function elegirVoz() {
  const lista = h('ul.voces'), muestra = new Audio(), buscar = h('input', { placeholder: 'Buscar por nombre', 'aria-label': 'Buscar voz' }), mias = h('input', { type: 'checkbox' }), mas = h('button', { type: 'button' }, 'Ver más');
  const d = h('dialog.ancho', h('h2', 'Elegir voz'), h('form.fila', { onsubmit: e => { e.preventDefault(); cargarVoces(1); } }, buscar, h('button', 'Buscar')), h('label.marca-si', mias, 'Solo las voces de mi cuenta'), lista, h('div.fila', mas, h('button', { type: 'button', onclick: () => d.close() }, 'Cerrar')));
  let pagina = 1, turno = 0;
  async function cargarVoces(p) {
    const yo = ++turno; pagina = p; mas.hidden = true; if (p === 1) lista.replaceChildren(h('li.vacio', 'Buscando…'));
    try {
      const { voces, hayMas } = await buscarVoces(localStorage[FISH], { texto: buscar.value.trim(), mias: mias.checked, pagina: p });
      if (yo !== turno) return;
      if (p === 1) lista.replaceChildren();
      lista.append(...voces.map(v => h('li', h('span', v.nombre), v.muestra && h('button.chico', { type: 'button', onclick: () => { if (muestra.src === v.muestra && !muestra.paused) return muestra.pause(); muestra.src = v.muestra; muestra.play().catch(() => {}); } }, 'Escuchar'),
        h('button.chico', { type: 'button', onclick: () => { E.fuente.voz.fish = { modelo: 's3-pro-free', ...E.fuente.voz.fish, id: v.id, nombre: v.nombre }; tocado(); d.close(); pintar(); } }, 'Elegir'))));
      if (!lista.childElementCount) lista.append(h('li.vacio', mias.checked ? 'No tienes voces con ese nombre.' : 'No hay voces con ese nombre.'));
      mas.hidden = !hayMas;
    } catch (e) { if (yo === turno) lista.replaceChildren(h('li.vacio', e.message)); }
  }
  mias.onchange = () => cargarVoces(1); mas.onclick = () => cargarVoces(pagina + 1);
  d.addEventListener('close', () => { muestra.pause(); d.remove(); }); document.body.append(d); d.showModal(); cargarVoces(1);
}

/* ---------- voz ---------- */
let grabadora = null;
function audio(o, k) {
  const caja = h('div.audio');
  const poner = async b => { o.audios[k] = await crearRecurso(await prepararAudio(b)); tocado(); pinta(); };
  async function conVoz() {
    if (!o[k].trim()) throw new Error('Escribe antes el texto.');
    if (!E.fuente.voz.fish?.id) { E.seccion = 'voz'; pintar(); return nota('Elige primero la voz de Fish Audio.'); }
    await conFish(async clave => { nota('Generando audio…', true); await generar(clave, o, k); nota('Audio generado.', true); pinta(); });
  }
  async function grabar() {
    if (grabadora) return grabadora.stop();
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('Este navegador no permite grabar. Sube un audio.');
    callar();
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('No hay permiso para usar el micrófono.'); });
    const g = grabadora = new MediaRecorder(mic), trozos = [], tope = setTimeout(() => g.state === 'recording' && g.stop(), 300000);
    g.ondataavailable = e => trozos.push(e.data);
    g.onstop = () => { clearTimeout(tope); grabadora = null; mic.getTracks().forEach(t => t.stop()); poner(new Blob(trozos, { type: g.mimeType })).catch(e => { pinta(); nota(e.message); }); };
    g.start(); pinta(true);
  }
  const aviso = h('small.antiguo', 'El texto o la voz han cambiado. Vuelve a generar el audio.');
  function pinta(grabando) {
    if (grabando) return caja.replaceChildren(h('button.grabando', { type: 'button', onclick: hacer(grabar) }, 'Parar y guardar'));
    const ref = o.audios[k], suena = ref && h('audio', { controls: true });
    if (ref) urlRecurso(ref).then(u => suena.src = u).catch(e => nota(e.message));
    const otras = h('details.otras', h('summary', 'Usar otro audio'), h('div.fila', h('button', { type: 'button', onclick: hacer(grabar) }, 'Grabar mi voz'), elegirArchivo('Subir audio', 'audio/*', poner)));
    caja.replaceChildren(...[suena, h('button', { type: 'button', onclick: hacer(conVoz) }, ref?.ia ? 'Volver a generar' : 'Generar audio'),
      ref && h('button.rojo', { type: 'button', onclick: () => { delete o.audios[k]; tocado(); pinta(); } }, 'Quitar audio'), otras, aviso].filter(Boolean));
    caja.revisar();
  }
  caja.revisar = () => { aviso.hidden = !antiguo(o, k); };
  pinta(); return caja;
}
function voz() {
  const v = E.fuente.voz, f = v.fish, muestra = E.fuente.alerta || E.fuente.historia || 'Así sonará el narrador de este escape room.', l = vocesEspanolas(), faltan = pendientes().length;
  const nombres = [...new Set([...(v.nombre ? [v.nombre] : []), ...l.map(x => x.name)])];
  const barraDe = (t, k, min, max) => campo(t, h('input', { type: 'range', min, max, step: .02, value: v[k], oninput: e => { v[k] = +e.target.value; tocado(); } }));
  return h('div', h('h2', 'Voz de Fish Audio'), h('p', 'Genera un audio para cada texto y se guarda en el escape room. Suena igual en todos los dispositivos.'),
    h('div.fila.elegida', h('b', f?.nombre || 'Ninguna voz elegida'), h('button', { onclick: hacer(() => conFish(async () => elegirVoz())) }, f?.id ? 'Cambiar voz' : 'Elegir voz')),
    f?.id && campo('Calidad', h('select', { onchange: e => { f.modelo = e.target.value; tocado(); pintar(); } }, Object.entries(MODELOS).map(([m, t]) => h('option', { value: m, selected: m === f.modelo }, t)))),
    f?.id && h('div.fila', h('button.principal', { disabled: !faltan, onclick: hacer(() => conFish(generarTodos)) }, faltan ? `Generar ${faltan === 1 ? 'el audio que falta' : `los ${faltan} audios que faltan`}` : 'Todos los audios están al día')),
    f?.id && h('small', 'No cambia los audios que hayas grabado o subido tú.'),
    localStorage[FISH] && h('p', h('button.plano', { onclick: () => { delete localStorage[FISH]; pintar(); nota('Clave de Fish Audio olvidada en este navegador.', true); } }, 'Olvidar la clave de Fish Audio')),
    h('details.reserva', h('summary', 'Voz de reserva'), h('p', 'Lee los textos que se queden sin audio, con la voz de cada dispositivo.'),
      campo('Narrador', h('select', { onchange: e => { v.nombre = e.target.value; tocado(); } }, h('option', { value: '' }, 'Automático'), nombres.map(n => h('option', { value: n, selected: n === v.nombre }, l.some(x => x.name === n) ? n : n + ' (no está en este dispositivo)')))),
      barraDe('Velocidad', 'velocidad', .6, 1.4), barraDe('Tono', 'tono', .4, 1.6),
      h('div.fila', h('button', { onclick: () => leer([{ texto: muestra.slice(0, 220) }], true) }, 'Escuchar una muestra'), h('button', { onclick: callar }, 'Parar'))));
}
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (E?.seccion === 'voz' && !document.querySelector('dialog')) pintar(); });

/* ---------- publicar ---------- */
async function publicar() {
  if (grabadora) throw new Error('Termina la grabación antes de publicar.');
  const falta = validar(E.fuente); if (falta) return irA(falta);
  await guardarYa();
  const viejos = narrables(E.fuente).filter(({ o, k }) => antiguo(o, k)).length, seguir = async () => conGitHub(gh => enviar(gh, false));
  if (viejos) return dialogo([h('h2', 'Hay audios antiguos'), h('p', `${viejos === 1 ? 'Un audio no coincide' : viejos + ' audios no coinciden'} con el texto o la voz actuales. Puedes regenerarlos en la sección Voz.`)], 'Publicar igualmente', seguir);
  await seguir();
}
async function enviar(gh, forzar) {
  const yo = E, fuente = structuredClone(yo.fuente);
  nota('Publicando…', true); estado('Publicando…');
  let version;
  try { version = await publicarCaso(gh, { id: yo.id, fuente, base: yo.base, contrasena, forzar }); }
  catch (e) {
    estado('Borrador guardado');
    if (!(e instanceof Conflicto)) throw e;
    nota(''); return dialogo([h('h2', 'Hay otra versión en la web'), h('p', e.message), h('p', 'Si publicas la tuya, la sustituye. La otra seguirá en el historial de GitHub.')], 'Publicar la mía', () => enviar(gh, true), { peligro: true });
  }
  yo.base = version;
  if (!yo.sucio) yo.publicada = version; // si has seguido escribiendo mientras tanto, eso queda como cambio sin publicar
  await guardarLocal(yo);
  estado('Publicado'); nota('Publicado. Aparecerá en la web en un par de minutos.', true); esperarWeb(yo.id, version);
}
async function esperarWeb(id, version) {
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 8000));
    if ((await listar().catch(() => [])).some(e => e.id === id && e.version === version)) { nota('Ya está en la web. Se puede jugar desde cualquier dispositivo.', true); if (E?.id === id && !E.sucio) estado('Publicado y en la web'); return; }
  }
}

async function entrar() {
  const v = JSON.parse(sessionStorage[VOLVER] || 'null'); delete sessionStorage[VOLVER];
  const o = v && (await reunir()).find(x => x.id === v.id);
  if (o) editar({ ...await cargar(o), seccion: v.seccion, prueba: v.prueba }); else await biblioteca();
}
if (contrasena) comprobarContrasena(contrasena).then(entrar).catch(e => { console.error(e); contrasena = ''; acceso(); nota(e.message); }); else acceso();
