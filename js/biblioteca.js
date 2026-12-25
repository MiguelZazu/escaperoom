// Biblioteca de escape rooms publicados: leer es libre, abrirlos para editar pide la contraseña y publicar, la clave.
import { sellar, abrir } from './cripto.js';
import { sellarCaso, recursosDe, casosPublicados } from './casos.js';
import { datosRecurso } from './recursos.js';
const INDICE = 'casos/indice.json', REC = 'casos/recursos/';
export class Conflicto extends Error {}

const bajar = async r => { const x = await fetch(r, { cache: 'no-cache' }); if (!x.ok) throw new Error('No se ha podido cargar. Si se acaba de publicar, espera un par de minutos.'); return x.json(); };
export async function comprobarContrasena(c) { const caja = await bajar('casos/editor.json'); try { await abrir(caja, c); } catch { throw new Error('La contraseña no es correcta.'); } }
export const listar = casosPublicados;
export async function abrirFuente(id, contrasena) { const { version, fuente } = await bajar(`casos/${id}.fuente.json`); return { version, fuente: await abrir(fuente, contrasena) }; }

const sobrantes = (rutas, indice) => {
  const uso = new Set(indice.flatMap(e => e.recursos || []));
  return Object.fromEntries(rutas.filter(r => r.startsWith(REC) && !uso.has(r.slice(REC.length, -4))).map(r => [r, null]));
};
/** base es la versión que se abrió para editar; si en la web ya hay otra, avisa en vez de pisarla. */
export async function publicarCaso(gh, { id, fuente, base, contrasena, forzar }, iter) {
  const version = crypto.randomUUID(), recursos = recursosDe(fuente);
  const caso = JSON.stringify(await sellarCaso(fuente, id, iter)), editable = JSON.stringify({ version, fuente: await sellar(fuente, contrasena, iter) });
  await gh.publicar(`Publica «${fuente.titulo}»`, async ({ rutas, existe, leer }) => {
    const indice = JSON.parse(await leer(INDICE) || '[]'), i = indice.findIndex(e => e.id === id);
    if (!forzar && (i < 0 ? base : indice[i].version !== base)) throw new Conflicto(i < 0 ? 'Alguien ha eliminado este escape room de la web mientras lo editabas.' : 'Alguien ha publicado otra versión mientras editabas.');
    const e = { id, titulo: fuente.titulo, pruebas: fuente.pruebas.length, version, recursos };
    i < 0 ? indice.push(e) : indice[i] = e;
    const c = { ...sobrantes(rutas, indice), [INDICE]: JSON.stringify(indice), [`casos/${id}.json`]: caso, [`casos/${id}.fuente.json`]: editable };
    for (const r of recursos) if (!existe(`${REC}${r}.bin`)) c[`${REC}${r}.bin`] = await datosRecurso(r);
    return c;
  });
  return version;
}
export async function eliminarCaso(gh, { id, titulo }) {
  await gh.publicar(`Elimina «${titulo}»`, async ({ rutas, leer }) => {
    const indice = JSON.parse(await leer(INDICE) || '[]').filter(e => e.id !== id);
    return { ...sobrantes(rutas, indice), [INDICE]: JSON.stringify(indice), [`casos/${id}.json`]: null, [`casos/${id}.fuente.json`]: null };
  });
}
