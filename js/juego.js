// Reglas del juego. Sin red ni pantalla, para poder probarlas solas.
export const MAX_JUGADORES = 6, PISTAS_POR_PRUEBA = 3;
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O, 1/I/L

export function nuevoCodigo(n = 6) {
  let c = '';
  while (c.length < n) for (const x of crypto.getRandomValues(new Uint8Array(16))) if (x < 248 && c.length < n) c += LETRAS[x % 31];
  return c;
}
export const nuevoId = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');

export const nuevoJugador = (nombre, avatar) =>
  ({ id: nuevoId(), nombre, avatar, n: 0, pistas: 0, intentos: 0, fin: 0, usadas: {}, req: 0, got: 0 });

export const activos = (sala, js) => js.filter(j => !(sala.fuera || []).includes(j.id));
const jugando = (sala, js) => activos(sala, js).filter(j => !j.fin);

/** Pistas ya acordadas por todos los que siguen jugando. */
export function acordadas(sala, js) {
  const l = jugando(sala, js);
  return Math.max(0, ...activos(sala, js).map(j => j.got), l.length ? Math.min(...l.map(j => j.req)) : 0);
}
export const limite = (sala, js) => sala.inicio + (sala.minutos - acordadas(sala, js) * sala.pen) * 60000;

export const ganador = (sala, js) =>
  activos(sala, js).filter(j => j.fin && j.fin <= limite(sala, js)).sort((a, b) => a.fin - b.fin)[0];

export function estado(sala, js, t) {
  if (sala.inicio && ganador(sala, js)) return 'victoria';
  if (sala.cerrada) return 'cerrada';
  if (!sala.inicio) return 'espera';
  return t >= limite(sala, js) ? 'derrota' : 'juego';
}

export const peticiones = (sala, yo, js) => {
  const l = jugando(sala, js);
  return { piden: l.filter(j => j.req > yo.got).length, total: l.length };
};

export function pedirPista(sala, yo, js) {
  if (yo.req > yo.got) return { error: 'Ya la has pedido. Falta que la pidan los demás.' };
  if ((yo.usadas[yo.n] || 0) >= PISTAS_POR_PRUEBA && !peticiones(sala, yo, js).piden) return { error: 'No quedan pistas en esta prueba.' };
  return { yo: { ...yo, req: yo.got + 1 } };
}

/** Devuelve al jugador con la pista aplicada, o null si no toca. */
export function concederPista(sala, yo, js) {
  if (!sala.inicio || yo.got >= acordadas(sala, js)) return null;
  const y = { ...yo, usadas: { ...yo.usadas }, got: yo.got + 1 };
  y.req = Math.max(y.req, y.got);
  if (!y.fin && (y.usadas[y.n] || 0) < PISTAS_POR_PRUEBA) { y.usadas[y.n] = (y.usadas[y.n] || 0) + 1; y.pistas++; }
  return y;
}

export function clasificacion(sala, js, t) {
  const g = sala.inicio ? ganador(sala, js) : null;
  const corte = sala.inicio ? Math.min(t, g ? g.fin : limite(sala, js), sala.cerrada || Infinity) : 0;
  return activos(sala, js).map(j => {
    const tiempo = Math.max(0, (j.fin || corte) - (sala.inicio || 0));
    return { ...j, tiempo, total: tiempo + (j.pistas * sala.pen + ((sala.extra || {})[j.id] || 0)) * 60000 };
  }).sort((a, b) => b.n - a.n || a.total - b.total);
}

export const reloj = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
