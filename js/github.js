// Guarda archivos en el repositorio. Cada publicación es un único commit: o entra entera o no entra.
const aB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };

export function crearGitHub({ dueno, repo, rama, clave }) {
  async function pedir(ruta, { metodo = 'GET', cuerpo, crudo } = {}) {
    let r;
    try {
      r = await fetch(`https://api.github.com/repos/${dueno}/${repo}${ruta}`, {
        method: metodo, cache: 'no-store', body: cuerpo && JSON.stringify(cuerpo),
        headers: { Accept: crudo ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', Authorization: 'Bearer ' + clave }
      });
    } catch { throw new Error('No hay conexión con GitHub. Tu borrador sigue guardado aquí.'); }
    if (r.ok) return crudo ? r.text() : r.json();
    const e = new Error(r.status === 401 ? 'La clave de GitHub no es válida o ha caducado.'
      : r.status === 403 || r.status === 404 ? 'La clave de GitHub no tiene permiso para escribir en este repositorio.'
        : `GitHub ha respondido con un error (${r.status}).`);
    e.estado = r.status; throw e;
  }
  const crearBlob = async d => (await pedir('/git/blobs', { metodo: 'POST', cuerpo: { content: aB64(typeof d === 'string' ? new TextEncoder().encode(d) : d), encoding: 'base64' } })).sha;
  return {
    /** Escribe un dato suelto que no aparece en el repositorio: comprueba el permiso sin cambiar nada. */
    comprobar: () => crearBlob('ok'),
    /** cambios({existe, leer}) devuelve {ruta: texto | bytes | null para borrar}. */
    async publicar(mensaje, cambios) {
      const hechos = new Map();
      for (let intento = 0; ; intento++) {
        const padre = (await pedir('/git/ref/heads/' + rama)).object.sha;
        const raiz = (await pedir('/git/commits/' + padre)).tree.sha;
        const arbol = new Map((await pedir(`/git/trees/${raiz}?recursive=1`)).tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
        const lista = await cambios({ rutas: [...arbol.keys()], existe: r => arbol.has(r), leer: r => arbol.has(r) ? pedir('/git/blobs/' + arbol.get(r), { crudo: true }) : null });
        const tree = [];
        for (const [path, d] of Object.entries(lista)) {
          if (d === null) { if (arbol.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null }); continue; }
          if (!hechos.has(d)) hechos.set(d, await crearBlob(d));
          tree.push({ path, mode: '100644', type: 'blob', sha: hechos.get(d) });
        }
        const nuevo = await pedir('/git/trees', { metodo: 'POST', cuerpo: { base_tree: raiz, tree } });
        const autor = { name: dueno, email: dueno + '@users.noreply.github.com' }; // no publica el correo real
        const c = await pedir('/git/commits', { metodo: 'POST', cuerpo: { message: mensaje, tree: nuevo.sha, parents: [padre], author: autor, committer: autor } });
        try { await pedir('/git/refs/heads/' + rama, { metodo: 'PATCH', cuerpo: { sha: c.sha, force: false } }); return c.sha; }
        catch (e) { if (![409, 422].includes(e.estado) || intento > 2) throw e; } // alguien ha subido algo a la vez: se repite sobre lo nuevo
      }
    }
  };
}
