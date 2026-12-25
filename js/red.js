// Conexión entre dispositivos: tres servidores MQTT públicos a la vez, con todo cifrado.
import { claveSala } from './cripto.js';
export const SERVIDORES = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
const DIA = 86400;

let desfase = 0;
export const ahora = () => Date.now() + desfase;
/** Corrige relojes mal puestos con la hora del servidor web, para que la cuenta atrás sea igual en todos.
 * GitHub Pages manda la hora actual aunque sirva una copia guardada: no hay que sumar la cabecera Age. */
export async function sincronizarReloj() {
  try {
    const t0 = Date.now(), r = await fetch('casos/indice.json?h=' + t0, { method: 'HEAD', cache: 'no-store' });
    const d = Date.parse(r.headers.get('date')) + 500 - (t0 + Date.now()) / 2;
    if (Math.abs(d) > 5000) desfase = Math.round(d);
  } catch { /* se usa el reloj del dispositivo */ }
}

export async function abrirCanal(codigo, { alRecibir, alEstado = () => {}, conectar = globalThis.mqtt?.connect, servidores = SERVIDORES }) {
  if (!conectar) throw new Error('No se ha podido cargar la conexión. Recarga la página.');
  const sala = await claveSala(codigo), base = 'expediente047-v3/' + sala.tema + '/';
  const vistos = {}, mios = {};
  let cola = Promise.resolve(), cerrado = false;
  const emitir = (c, k) => c.publish(base + k, mios[k].m, { qos: 1, retain: true, properties: { messageExpiryInterval: DIA } });

  const recibir = async (tema, datos) => {
    const k = tema.slice(base.length);
    if (k in mios) return;
    try {
      const { t, v, k: k2 } = await sala.descifrar(datos.toString());
      if (cerrado || k2 !== k || t <= (vistos[k] || 0)) return;
      vistos[k] = t; alRecibir(k, v);
    } catch { /* mensaje ajeno o dañado */ }
  };
  const listos = new Set();
  const clientes = servidores.map(url => {
    const c = conectar(url, { protocolVersion: 5, reconnectPeriod: 3000, connectTimeout: 10000, resubscribe: false });
    c.on('error', () => {});
    c.on('message', recibir);
    c.on('connect', () => c.subscribe(base + '#', { qos: 1 }, e => {
      if (e || cerrado) return;
      listos.add(c); alEstado(listos.size);
      Object.keys(mios).forEach(k => emitir(c, k));
    }));
    c.on('close', () => { if (listos.delete(c) && !cerrado) alEstado(listos.size); });
    return c;
  });
  return {
    publicar(k, v) {
      const t = Math.max(ahora(), (mios[k]?.t || vistos[k] || 0) + 1);
      return cola = cola.then(async () => {
        const m = await sala.cifrar({ t, k, v });
        mios[k] = { t, m };
        listos.forEach(c => emitir(c, k));
      });
    },
    conectados: () => listos.size,
    async cerrar() { await cola; cerrado = true; clientes.forEach(c => c.end()); }
  };
}
