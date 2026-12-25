import * as J from './juego.js';
import { norm } from './cripto.js';
import { abrirCanal, ahora, sincronizarReloj } from './red.js';
import { abrirPrueba, cargarCaso, casosPublicados, sellarCaso } from './casos.js';
import { local } from './recursos.js';
import { h, $, campo, imagen } from './dom.js';
import { leer, preparar, repetir, callar, alternarVoz, vozActiva, configurarVoz } from './voz.js';

const AVATARES = ['🕵️', '🦉', '🐺', '🦊', '🐙', '🦅'];
const PARTIDA = 'ea.partida';
const espera = ms => new Promise(r => setTimeout(r, ms));
const invitacion = codigo => location.origin + location.pathname + '?sala=' + codigo;

/* P es la partida abierta en este dispositivo; null en la portada. */
let P = null, pintado = '', premio = '', ocupado = false;
const jugadores = () => Object.values(P.jugadores);
const retirado = () => P.yo && (P.sala.fuera || []).includes(P.yo.id);

/* ---------- avisos y guardado ---------- */
let relojNota;
function nota(texto, bien) {
  const n = $('nota'); n.textContent = texto; n.className = texto ? (bien ? 'visible bien' : 'visible') : '';
  clearTimeout(relojNota); relojNota = setTimeout(() => n.className = '', 6000);
}
/** Ejecuta una acción de un botón: evita dobles pulsaciones y enseña los errores. */
const hacer = f => async ev => {
  ev?.preventDefault?.();
  if (ocupado) return;
  ocupado = true; document.body.classList.add('ocupado');
  try { await f(); } catch (e) { console.error(e); nota(e.message || 'Algo ha fallado. Inténtalo de nuevo.'); }
  finally { ocupado = false; document.body.classList.remove('ocupado'); }
};
function guardar() {
  if (P.fuente) return; // probando un borrador
  const { codigo, sala, yo, jugadores, respuestas, caso, anfitrion } = P;
  const s = JSON.stringify({ codigo, sala, yo, jugadores, respuestas, anfitrion, caso, premio });
  try { sessionStorage[PARTIDA] = s; localStorage[PARTIDA] = s; } catch { /* sin almacenamiento */ }
}
const guardada = donde => { try { return JSON.parse(donde[PARTIDA] || 'null'); } catch { return null; } };
function olvidar() { try { delete sessionStorage[PARTIDA]; delete localStorage[PARTIDA]; } catch { /* nada */ } }

const cambiarYo = async yo => { P.yo = yo; P.jugadores[yo.id] = yo; guardar(); await P.canal.publicar('j/' + yo.id, yo); };
const cambiarSala = async o => { P.sala = { ...P.sala, ...o }; guardar(); pintar(); await P.canal.publicar('sala', P.sala); };

/* ---------- entrar y salir ---------- */
async function conectar(partida) {
  P = { jugadores: {}, respuestas: [], pruebas: [], caso: null, ...partida };
  if (P.yo) P.jugadores[P.yo.id] = P.yo;
  const esta = P;
  estadoRed(0);
  P.canal = await abrirCanal(P.codigo, {
    alEstado: n => P === esta && estadoRed(n),
    alRecibir(k, v) {
      if (P !== esta) return;
      if (k === 'sala') { if (v && !P.anfitrion) P.sala = v; }
      else if (k.startsWith('j/')) { const id = k.slice(2); if (v && v.id === id) P.jugadores[id] = v; else delete P.jugadores[id]; }
      if (P.lista) { guardar(); pintar(); }
    }
  });
}
async function hasta(cond, ms) { for (const t = Date.now(); Date.now() - t < ms; await espera(100)) if (cond()) return true; return false; }
async function abandonar() { const c = P?.canal; P = null; premio = ''; callar(); await c?.cerrar(); }

async function crear(d) {
  const caso = await cargarCaso(d.caso);
  const yo = d.moderar ? null : J.nuevoJugador(d.nombre, d.avatar);
  await conectar({
    codigo: J.nuevoCodigo(), anfitrion: true, yo, caso,
    sala: { inicio: 0, minutos: d.minutos, pen: d.pen, caso: d.caso, ia: caso.ia, voz: caso.voz, audios: caso.audios, titulo: caso.titulo, pruebas: caso.pruebas, historia: caso.historia, alerta: caso.alerta, reglas: caso.reglas, extra: {}, fuera: [], aviso: '', cerrada: 0 }
  });
  P.lista = true;
  await cambiarSala({});
  if (yo) await cambiarYo(yo);
}
async function unirse(d) {
  nota('Buscando la sala…', true);
  try {
    await conectar({ codigo: d.codigo });
    if (!await hasta(() => P.canal.conectados(), 12000)) throw new Error('No hay conexión con los servidores. Prueba con otra red (wifi o datos).');
    if (!await hasta(() => P.sala, 7000)) throw new Error(`No encuentro la sala ${d.codigo}. Revisa el código.`);
    await espera(900); // da tiempo a que lleguen los demás jugadores
    if (P.sala.inicio) throw new Error('Esa partida ya ha empezado.');
    if (P.sala.cerrada) throw new Error('Esa partida está cerrada.');
    const l = J.activos(P.sala, jugadores());
    if (l.length >= J.MAX_JUGADORES) throw new Error('La sala está llena.');
    if (l.some(j => norm(j.nombre) === norm(d.nombre) && j.nombre.toLowerCase() === d.nombre.toLowerCase())) throw new Error('Ya hay alguien con ese nombre en la sala. Usa otro.');
    P.lista = true; nota('');
    await cambiarYo(J.nuevoJugador(d.nombre, d.avatar));
    pintar();
  } catch (e) { await abandonar(); estadoRed(); throw e; }
}
async function continuar(g) {
  premio = g.premio || '';
  await conectar({ ...g });
  P.lista = true;
  if (P.anfitrion) P.canal.publicar('sala', P.sala);
  if (P.yo) P.canal.publicar('j/' + P.yo.id, P.yo);
  pintado = ''; pintar();
}
/** Juega el borrador que ha dejado el editor, sin sala ni red, desde la prueba n. */
async function probar(n) {
  const fuente = (await local.sacar('probar', 'actual'))?.fuente;
  if (!fuente) throw new Error('No hay ningún borrador que probar.');
  const caso = await sellarCaso(fuente, 'borrador', 1), yo = { ...J.nuevoJugador('Prueba', '🕵️'), n: Math.min(n, fuente.pruebas.length - 1) };
  P = { codigo: 'BORRADOR', fuente, caso, yo, jugadores: { [yo.id]: yo }, pruebas: [], respuestas: fuente.pruebas.slice(0, yo.n).map(p => p.respuesta), lista: true, anfitrion: false,
    canal: { publicar: async () => {}, cerrar: async () => {} },
    sala: { inicio: ahora(), minutos: 60, pen: 3, titulo: caso.titulo, pruebas: caso.pruebas, historia: caso.historia, alerta: caso.alerta, reglas: caso.reglas, voz: caso.voz, audios: caso.audios, extra: {}, fuera: [], aviso: 'Estás probando un borrador. Solo lo ves tú.', cerrada: 0 } };
  pintar();
}
async function salir() {
  if (P.fuente) { callar(); location.href = 'editor.html'; return; }
  const enEspera = !P.sala.inicio, seguir = !P.sala.cerrada && enEspera ? P.anfitrion : J.estado(P.sala, jugadores(), ahora()) === 'juego';
  if (enEspera && P.yo && !seguir) await P.canal.publicar('j/' + P.yo.id, null);
  if (!seguir) olvidar();
  try { delete sessionStorage[PARTIDA]; } catch { /* nada */ }
  await abandonar(); history.replaceState(null, '', location.pathname); portada();
}
/** Quien organiza elimina la partida para todos; los demás la abandonan y dejan de contar para las pistas. */
async function eliminar() {
  nota(P.anfitrion ? 'Eliminando la partida…' : 'Saliendo de la partida…', true);
  const { anfitrion } = P, red = await hasta(() => P.canal.conectados(), 10000);
  if (anfitrion) await P.canal.publicar('sala', { ...P.sala, cerrada: ahora() });
  else if (P.yo) await P.canal.publicar('j/' + P.yo.id, null);
  olvidar(); await abandonar(); history.replaceState(null, '', location.pathname); portada();
  nota(!red ? 'Quitada de este dispositivo. No había conexión, así que los demás no se han enterado.' : anfitrion ? 'Partida eliminada para todos.' : 'Has abandonado la partida.', red);
}
async function eliminarGuardada(g) { await conectar({ ...g }); await eliminar(); }
function preguntar(texto, si, accion, otra) {
  const d = h('dialog', h('p', texto), h('div.fila', h('button', { onclick: () => quitar() }, 'Cancelar'), otra && h('button', { onclick: () => { quitar(); hacer(otra[1])(); } }, otra[0]),
    h('button.rojo', { onclick: () => { quitar(); hacer(accion)(); } }, si)));
  const quitar = () => { d.close(); d.remove(); };
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
}

/* ---------- piezas ---------- */
function estadoRed(n) {
  $('red').textContent = n === undefined ? '' : n ? 'Conectado' : 'Conectando…';
  $('red').className = n ? 'si' : '';
}
function botonVoz() { $('voz').textContent = vozActiva() ? 'Voz: sí' : 'Voz: no'; }
const atril = () => { const d = h('div.atril', { 'aria-hidden': 'true' }); d.innerHTML = `<svg viewBox="40 5 125 125"><path d="M60 55h80l-12 70H72z" fill="#7a1f1a"/><rect x="52" y="46" width="96" height="12" fill="#e9c16b"/><path d="M100 46V26M100 26l-14-8" stroke="#dfe6e2" stroke-width="4" fill="none"/><circle cx="84" cy="17" r="7" fill="#dfe6e2"/><path d="M112 46q8-40 34-22l8 14q-18-14-24 8z" fill="#c0392b"/><circle cx="155" cy="39" r="6" fill="#fff"/><circle cx="100" cy="88" r="14" fill="#222"/><path d="M91 79l18 18M109 79L91 97" stroke="#e9c16b" stroke-width="4"/></svg>`; return d; };
const comparecencia = (titulo, texto) => h('section.comparecencia', atril(), h('div', h('h1', titulo), h('p', texto)));
const ficha = j => h('li', h('span.avatar', { 'aria-hidden': 'true' }, j.avatar), h('span', j.nombre, P.yo?.id === j.id && h('small', ' (tú)')));
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

function identidad() {
  const suerte = Math.floor(Math.random() * AVATARES.length);
  return [campo('Tu nombre o el de tu equipo', h('input', { name: 'nombre', required: true, maxlength: 20, autocomplete: 'off' })),
    h('fieldset.avatares', h('legend', 'Elige agente'), AVATARES.map((a, i) => h('label', h('input', { type: 'radio', name: 'avatar', value: a, checked: i === suerte, 'aria-label': 'Agente ' + (i + 1) }), h('span', a))))];
}
const datos = f => Object.fromEntries(new FormData(f));
const nombreDe = d => { const n = (d.nombre || '').trim(); if (!n) throw new Error('Escribe tu nombre.'); return n; };

/* ---------- portada ---------- */
function portada(que) {
  pintado = 'portada'; document.body.dataset.pantalla = 'portada'; $('repetir').hidden = true; estadoRed(); $('reloj').hidden = true; $('aviso').hidden = true;
  const enlace = norm(new URLSearchParams(location.search).get('sala') || ''), g = guardada(localStorage);
  que ??= enlace ? 'unirse' : '';
  const reciente = g?.sala && !g.sala.cerrada && (!g.sala.inicio || ahora() < g.sala.inicio + g.sala.minutos * 60000);
  $('vista').replaceChildren(
    comparecencia('Se suspende la Navidad', 'No se admiten preguntas. Ni turrón.'),
    que ? h('section.hoja', que === 'crear' ? formCrear() : formUnirse(enlace), h('button.plano', { type: 'button', onclick: () => portada('') }, 'Volver'))
      : h('section.puertas',
        h('p.entrada', 'Un escape room contrarreloj para jugar en grupo, cada equipo desde su móvil u ordenador. El primero que resuelve todas las pruebas gana.'),
        reciente && h('div.tuya', h('button.grande', { onclick: hacer(() => continuar(g)) }, h('b', 'Volver a tu partida'), h('span', `${g.sala.titulo}, sala ${g.codigo}`)),
          h('button.rojo', { onclick: () => preguntar(g.anfitrion ? '¿Eliminar la partida? Se acaba para todos y no se puede deshacer.' : '¿Abandonar la partida? No podrás volver a entrar.', g.anfitrion ? 'Eliminar partida' : 'Abandonar', () => eliminarGuardada(g)) }, g.anfitrion ? 'Eliminar partida' : 'Abandonar')),
        h('button.grande.principal', { onclick: () => portada('unirse') }, h('b', 'Unirse a una partida'), h('span', 'Tengo un código de sala')),
        h('button.grande', { onclick: () => portada('crear') }, h('b', 'Crear partida'), h('span', 'Invito yo a los demás'))),
    h('p.pie', h('a', { href: 'editor.html' }, 'Editor de escape rooms')));
  $('vista').querySelector('input:not([type=radio])')?.focus();
}
function formUnirse(codigo) {
  return h('form', { onsubmit: ev => hacer(async () => {
    const d = datos(ev.target), c = norm(d.codigo);
    if (c.length !== 6) throw new Error('El código de sala tiene 6 letras o números.');
    await unirse({ codigo: c, nombre: nombreDe(d), avatar: d.avatar });
  })(ev) }, h('h2', 'Unirse a una partida'),
  campo('Código de sala', h('input.codigo', { name: 'codigo', value: codigo, required: true, maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' })),
  identidad(), h('button.principal', 'Entrar en la sala'));
}
function formCrear() {
  const lista = h('select', { name: 'caso' }), quien = h('div', identidad());
  casosPublicados().then(l => lista.append(...l.map(c => h('option', { value: c.id }, c.titulo)))).catch(e => nota(e.message));
  return h('form', { onsubmit: ev => hacer(async () => {
    const d = datos(ev.target);
    if (!d.caso) throw new Error('Espera a que cargue la lista de escape rooms.');
    await crear({ caso: d.caso, moderar: !!d.moderar, nombre: d.moderar ? '' : nombreDe(d), avatar: d.avatar, minutos: Math.min(600, Math.max(1, +d.minutos || 60)), pen: Math.min(15, Math.max(0, +d.pen || 0)) });
  })(ev) }, h('h2', 'Crear partida'), campo('Escape room', lista),
  h('div.dos', campo('Minutos de juego', h('input', { name: 'minutos', type: 'number', min: 1, max: 600, value: 60, required: true })),
    campo('Minutos que resta cada pista', h('input', { name: 'pen', type: 'number', min: 0, max: 15, value: 3, required: true }))),
  h('label.marca-si', h('input', { type: 'checkbox', name: 'moderar', onchange: ev => { quien.hidden = ev.target.checked; quien.querySelector('[name=nombre]').required = !ev.target.checked; } }), 'Solo organizo, no juego'),
  quien, h('button.principal', 'Crear sala'));
}

/* ---------- sala de espera ---------- */
async function verEspera() {
  const { svgQR } = await import('./qr.js'), url = invitacion(P.codigo);
  preparar([{ texto: P.sala.historia, audio: P.sala.audios?.historia }, { texto: P.sala.reglas }]);
  const compartir = async () => {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ title: 'Expediente 047', url }).catch(() => {});
    await navigator.clipboard.writeText(url); nota('Enlace copiado. Pégalo en vuestro grupo.', true);
  };
  return [h('section.hoja.sala', h('div', h('p.rotulo', 'Código de sala'), h('p.codigo-sala', P.codigo),
    h('button', { onclick: hacer(compartir) }, 'Compartir enlace')), h('div.qr', svgQR(url))),
  h('section.hoja', h('h2', 'En la sala'), h('ul.gente', { id: 'gente' }),
    P.anfitrion ? h('button.principal', { id: 'empezar', onclick: hacer(empezar) }, 'Empezar partida') : h('p.espera', 'Quien ha creado la sala dará comienzo a la partida.')),
  h('section.hoja', h('h2', P.sala.titulo), h('p.texto', P.sala.historia), h('h3', 'Cómo se juega'), h('p.texto', P.sala.reglas),
    h('p.texto', `Tenéis ${plural(P.sala.minutos, 'minuto', 'minutos')}. Cada pista resta ${plural(P.sala.pen, 'minuto', 'minutos')} a todos.`), P.sala.ia && h('small', 'Este escape room usa voces generadas con inteligencia artificial.')),
  P.anfitrion && organizar(), pieSalir('Salir de la sala')];
}
async function empezar() {
  if (!J.activos(P.sala, jugadores()).length) throw new Error('Todavía no ha entrado nadie.');
  await cambiarSala({ inicio: ahora() });
}
function pedirSalir() {
  if (P.fuente) return salir();
  const jugando = J.estado(P.sala, jugadores(), ahora()) === 'juego', luego = ['Salir y volver luego', salir];
  if (P.anfitrion) return preguntar(`Si sales, puedes volver desde la portada${jugando ? ', pero el reloj sigue corriendo' : ''}. Si la eliminas, se acaba para todos.`, 'Eliminar partida', eliminar, luego);
  if (jugando) return preguntar('Si sales, el reloj sigue corriendo y puedes volver desde la portada. Si abandonas, no podrás volver a entrar.', 'Abandonar', eliminar, luego);
  preguntar('¿Salir de la sala?', 'Salir', salir);
}
const pieSalir = t => h('p.pie', h('button.plano', { onclick: pedirSalir }, P.anfitrion ? 'Salir o eliminar la partida' : t));

/* ---------- juego ---------- */
async function prepararPruebas() {
  if (!P.caso) { P.caso = await cargarCaso(P.sala.caso); guardar(); }
  const { caso, respuestas, pruebas } = P;
  await Promise.all(Array.from({ length: P.yo.n + 1 }, async (_, i) => { pruebas[i] ??= await abrirPrueba(caso, i, respuestas[i - 1]); }));
}
async function verPrueba() {
  await prepararPruebas();
  const n = P.yo.n, p = P.pruebas[n], entrada = h('input', { id: 'respuesta', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true });
  const claveNotas = 'ea.notas.' + P.codigo;
  leer([!n && { texto: P.sala.alerta, audio: P.sala.audios?.alerta }, { texto: p.intro, audio: p.audios?.intro }, !p.audios?.intro && !p.audios?.enunciado && { texto: p.titulo + '.' }, { texto: p.enunciado, audio: p.audios?.enunciado }].filter(Boolean));
  return [h('div.mesa', h('article.hoja.prueba',
    h('p.rotulo', `Prueba ${n + 1} de ${P.caso.pruebas}`), h('h1', p.titulo),
    !n && P.sala.alerta && h('details.declaracion', { open: true }, h('summary', 'Comunicado inicial'), h('p.texto', P.sala.alerta)),
    p.intro && h('blockquote.texto', p.intro), p.enunciado && h('p.texto.enunciado', p.enunciado), imagen(p.imagen),
    h('form.respuesta', { onsubmit: hacer(comprobar) }, h('label', { for: 'respuesta' }, 'Respuesta'), h('div.fila', entrada, h('button.principal', 'Comprobar')), h('p', { id: 'fallo', role: 'status' }),
      P.fuente && h('button.plano', { type: 'button', onclick: () => { $('respuesta').value = P.fuente.pruebas[n].respuesta; } }, 'Poner la respuesta correcta'))),
  h('aside', h('section.hoja', h('h2', 'Pistas'), h('ol', { id: 'pistas' }), h('p', { id: 'peticion', role: 'status' }), h('button', { id: 'pedir', onclick: hacer(pedir) }, 'Pedir pista')),
    archivo(), h('details.hoja', h('summary', 'Mis notas'), h('textarea', { rows: 6, 'aria-label': 'Mis notas', value: leerLocal(claveNotas), oninput: e => { try { localStorage[claveNotas] = e.target.value; } catch { /* nada */ } } })),
    P.anfitrion && organizar())), pieSalir(P.fuente ? 'Volver al editor' : 'Salir de la partida')];
}
const leerLocal = k => { try { return localStorage[k] || ''; } catch { return ''; } };
function archivo() {
  const hechas = P.pruebas.slice(0, P.yo.n);
  return h('details.hoja', h('summary', `Archivo (${hechas.length})`), hechas.length ? hechas.map((p, i) => h('details', h('summary', `${i + 1}. ${p.titulo}`),
    p.intro && h('blockquote.texto', p.intro), h('p.texto', p.enunciado), imagen(p.imagen), h('p', 'Vuestra respuesta: ', h('b', P.respuestas[i])),
    P.pruebas[i + 1]?.documento && h('p.documento.texto', P.pruebas[i + 1].documento))) : h('p', 'Aquí quedarán las pruebas resueltas y los documentos que consigáis.'));
}
async function comprobar() {
  const valor = $('respuesta').value;
  if (!norm(valor)) return;
  if (J.estado(P.sala, jugadores(), ahora()) !== 'juego') return pintar();
  let sig = null;
  try { sig = await abrirPrueba(P.caso, P.yo.n + 1, valor); } catch { /* respuesta incorrecta */ }
  const yo = { ...P.yo, intentos: P.yo.intentos + 1 };
  if (!sig) { $('fallo').textContent = `«${valor.trim()}» no es la respuesta. Probad otra vez.`; $('respuesta').select(); return cambiarYo(yo); }
  if (J.estado(P.sala, jugadores(), ahora()) !== 'juego') return pintar();
  P.respuestas[yo.n] = valor.trim(); yo.n++; P.pruebas[yo.n] = sig; premio = sig.documento || '';
  if (sig.final !== undefined) yo.fin = ahora();
  await cambiarYo(yo); pintar();
}
async function pedir() {
  const r = J.pedirPista(P.sala, P.yo, jugadores());
  if (r.error) return nota(r.error);
  await cambiarYo(r.yo); latido();
}
function verPremio() {
  const audio = P.pruebas[P.yo.n]?.audioDocumento;
  leer([!audio && { texto: 'Resuelto.' }, { texto: premio, audio }].filter(Boolean));
  return h('section.hoja.premio', h('p.sello', 'Resuelto'), h('h1', 'Habéis conseguido este documento'), h('p.documento.texto', premio),
    P.yo.fin ? null : h('p', 'Lo tendréis siempre a mano en el archivo.'),
    h('button.principal', { onclick: () => { premio = ''; guardar(); pintar(); } }, 'Continuar'));
}

/* ---------- organizador ---------- */
function organizar() {
  const aviso = h('input', { maxlength: 200, value: P.sala.aviso, 'aria-label': 'Aviso para todos', placeholder: 'Aviso para todos' });
  return h('details.hoja', { open: !P.yo }, h('summary', 'Organizar la partida'),
    h('form.fila', { onsubmit: hacer(() => cambiarSala({ aviso: aviso.value.trim() })) }, aviso, h('button', 'Enviar')),
    h('ul.control', { id: 'control' }), P.sala.inicio ? h('button.rojo', { onclick: () => preguntar('¿Cerrar la partida para todos?', 'Cerrar partida', () => cambiarSala({ cerrada: ahora() })) }, 'Cerrar partida') : null);
}
const verModerador = async () => { await 0; return [h('section.hoja', h('p.rotulo', 'Sala ' + P.codigo), h('h1', P.sala.titulo)), organizar(), pieSalir('Salir de la partida')]; };
let controlPintado = '';
function pintarControl() {
  const ul = $('control'); if (!ul) return;
  const l = J.activos(P.sala, jugadores()), k = JSON.stringify([l.map(j => [j.id, j.n, j.pistas, j.intentos, j.req]), P.sala]);
  if (ul.childElementCount && k === controlPintado) return;
  controlPintado = k;
  ul.replaceChildren(...l.map(j => h('li', h('span', `${j.avatar} ${j.nombre}`), P.sala.inicio ? h('small', `${j.n} de ${P.sala.pruebas} · ${plural(j.pistas, 'pista', 'pistas')} · ${plural(j.intentos, 'intento', 'intentos')}`) : null,
    h('span.fila', P.sala.inicio ? h('button', { onclick: hacer(() => cambiarSala({ extra: { ...P.sala.extra, [j.id]: (P.sala.extra[j.id] || 0) + 1 } })) }, `+1 min de sanción (${P.sala.extra[j.id] || 0})`) : null,
      j.id !== P.yo?.id && h('button', { onclick: () => preguntar(`¿Retirar a ${j.nombre}? No podrá volver a esta partida.`, 'Retirar', () => cambiarSala({ fuera: [...P.sala.fuera, j.id] })) }, 'Retirar')))));
}

/* ---------- final ---------- */
async function verFinal(e) {
  const g = J.ganador(P.sala, jugadores()), mio = g && g.id === P.yo?.id;
  let final = '', audio;
  if (P.yo?.fin) { await prepararPruebas(); ({ final, audioFinal: audio } = P.pruebas[P.yo.n]); }
  const [t, x] = e === 'victoria' ? [mio ? 'Lo habéis conseguido' : `${g.nombre} ha ganado`, `Navidad a salvo con ${J.reloj(J.limite(P.sala, jugadores()) - g.fin)} en el reloj.`]
    : e === 'derrota' ? ['Decreto firmado', 'Se acabó el tiempo. La Navidad queda cancelada.'] : ['Partida cerrada', 'Quien organiza ha dado la partida por terminada.'];
  leer([!audio && { texto: t + '.' }, { texto: final || x, audio }].filter(Boolean));
  return [comparecencia(t, x), final && h('section.hoja', h('p.texto', final)),
    h('section.hoja', h('h2', 'Clasificación'), h('ol.puestos', { id: 'puestos' })),
    h('p.pie', h('button.principal', { onclick: hacer(salir) }, P.fuente ? 'Volver al editor' : 'Volver a la portada'))];
}
function pintarPuestos() {
  const ol = $('puestos'); if (!ol) return;
  ol.replaceChildren(...J.clasificacion(P.sala, jugadores(), ahora()).map(j => h('li', h('span.avatar', { 'aria-hidden': 'true' }, j.avatar),
    h('span', h('b', j.nombre), h('small', `${j.n} de ${P.sala.pruebas} pruebas · ${plural(j.pistas, 'pista', 'pistas')} · ${plural(j.intentos, 'intento', 'intentos')}`)),
    h('span.tiempo', J.reloj(j.total), h('small', 'con penalización')))));
}

/* ---------- pintar ---------- */
let turno = 0;
async function pintar() {
  if (!P?.lista || !P.sala) return;
  const e = retirado() ? 'fuera' : J.estado(P.sala, jugadores(), ahora());
  const enPremio = premio && P.yo && (e === 'juego' || P.yo.fin);
  const k = [P.codigo, e, enPremio ? 'premio' : '', e === 'juego' && P.yo ? P.yo.n : '', e === 'victoria' ? J.ganador(P.sala, jugadores()).id : ''].join('|');
  if (k !== pintado) {
    pintado = k; const yo = ++turno; configurarVoz(P.sala.voz); preparar([]); $('repetir').hidden = e === 'cerrada' || e === 'fuera';
    try {
      const v = e === 'fuera' ? h('section.hoja', h('h1', 'Te han retirado de la partida'), h('button', { onclick: hacer(async () => { olvidar(); await salir(); }) }, 'Volver a la portada'))
        : enPremio ? verPremio() : e === 'espera' ? await verEspera() : e === 'juego' ? await (P.yo ? verPrueba() : verModerador()) : await verFinal(e);
      if (yo !== turno || !P) return;
      document.body.dataset.pantalla = enPremio ? 'premio' : e;
      $('vista').replaceChildren(...[v].flat().filter(Boolean)); scrollTo(0, 0);
      if (!$('nota').classList.contains('bien')) nota('');
      $('respuesta')?.focus({ preventScroll: true });
    } catch (x) { if (P) { console.error(x); pintado = ''; nota(x.message || 'No se ha podido abrir la prueba.'); } return; }
  }
  latido();
}
function latido() {
  if (!P?.sala) return;
  const l = jugadores(), t = ahora(), e = J.estado(P.sala, l, t), r = $('reloj');
  r.hidden = e !== 'juego';
  if (e === 'juego') { const q = J.limite(P.sala, l) - t; r.textContent = J.reloj(q + 999); r.classList.toggle('urgente', q < 300000); }
  $('aviso').hidden = !P.sala.aviso || !['espera', 'juego'].includes(e); if ($('aviso').textContent !== P.sala.aviso) $('aviso').textContent = P.sala.aviso;
  const g = $('gente');
  if (g) {
    const a = J.activos(P.sala, l), k = JSON.stringify(a.map(j => j.id));
    if (g.dataset.k !== k) { g.dataset.k = k; g.replaceChildren(...a.map(ficha)); if (!a.length) g.append(h('li.vacio', 'Aún no ha entrado nadie.')); }
  }
  if ($('pistas') && P.yo) {
    const p = P.pruebas[P.yo.n], n = P.yo.usadas[P.yo.n] || 0, ol = $('pistas');
    if (p?.pistas && ol.childElementCount !== n) ol.replaceChildren(...Array.from({ length: n }, (_, i) => h('li', p.pistas[i] || 'No hay más pistas escritas para esta prueba.')));
    const { piden, total } = J.peticiones(P.sala, P.yo, l), pedida = P.yo.req > P.yo.got;
    const m = piden ? `La piden ${piden} de ${total}.` + (pedida ? ' Falta que la pidan los demás.' : ' Pídela tú también si estáis de acuerdo.') : n >= J.PISTAS_POR_PRUEBA ? 'No quedan pistas en esta prueba.' : `Quedan ${J.PISTAS_POR_PRUEBA - n}. Se conceden cuando la pedís todos y restan ${plural(P.sala.pen, 'minuto', 'minutos')}.`;
    if ($('peticion').textContent !== m) $('peticion').textContent = m;
    $('pedir').disabled = pedida || (n >= J.PISTAS_POR_PRUEBA && !piden);
  }
  pintarControl(); pintarPuestos();
}
setInterval(() => {
  if (!P?.lista || !P.sala) return;
  if (P.yo && !retirado() && J.estado(P.sala, jugadores(), ahora()) === 'juego' && !ocupado) {
    const y = J.concederPista(P.sala, P.yo, jugadores());
    if (y) { cambiarYo(y); nota(`Pista concedida: el reloj pierde ${plural(P.sala.pen, 'minuto', 'minutos')}.`, true); }
  }
  pintar();
}, 500);

/* ---------- arranque ---------- */
$('voz').addEventListener('click', () => { alternarVoz(); botonVoz(); });
$('repetir').addEventListener('click', repetir);
botonVoz();
await sincronizarReloj();
const borrador = new URLSearchParams(location.search).get('probar');
const abierta = guardada(sessionStorage), invitado = norm(new URLSearchParams(location.search).get('sala') || '');
if (borrador !== null) hacer(() => probar(+borrador || 0).catch(e => { portada(); throw e; }))();
else if (abierta?.sala && (!invitado || invitado === abierta.codigo)) hacer(() => continuar(abierta).catch(e => { portada(); throw e; }))(); else portada();
