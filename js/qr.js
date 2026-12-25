// Generador de códigos QR: modo byte, corrección L, versiones 1 a 5 (hasta 106 caracteres).
const DATOS = [19, 34, 55, 80, 108], CORR = [7, 10, 15, 20, 26];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

function reedSolomon(datos, n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const h = Array(g.length + 1).fill(0);
    g.forEach((c, j) => { h[j] ^= c; h[j + 1] ^= mul(c, EXP[i]); });
    g = h;
  }
  const r = [...datos, ...Array(n).fill(0)];
  for (let i = 0; i < datos.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => r[i + j] ^= mul(c, f)); }
  return r.slice(datos.length);
}
const MASCARAS = [(f, c) => (f + c) % 2, f => f % 2, (f, c) => c % 3, (f, c) => (f + c) % 3,
  (f, c) => ((f >> 1) + Math.floor(c / 3)) % 2, (f, c) => f * c % 2 + f * c % 3,
  (f, c) => (f * c % 2 + f * c % 3) % 2, (f, c) => ((f + c) % 2 + f * c % 3) % 2];

/** Matriz de booleanos, o null si el texto no cabe. */
export function matrizQR(texto) {
  const b = [...new TextEncoder().encode(texto)], v = DATOS.findIndex(d => b.length <= d - 2);
  if (v < 0) return null;
  let bits = '0100' + b.length.toString(2).padStart(8, '0') + b.map(x => x.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const d = bits.match(/.{8}/g).map(x => parseInt(x, 2));
  for (let i = 0; d.length < DATOS[v]; i++) d.push(i % 2 ? 17 : 236);
  const flujo = [...d, ...reedSolomon(d, CORR[v])].map(x => x.toString(2).padStart(8, '0')).join('');

  const N = 21 + 4 * v, base = Array.from({ length: N }, () => Array(N).fill(null));
  const pon = (f, c, x) => { if (f >= 0 && c >= 0 && f < N && c < N) base[f][c] = !!x; };
  const buscador = (f0, c0) => {
    for (let f = -1; f < 8; f++) for (let c = -1; c < 8; c++) {
      const r = Math.max(Math.abs(f - 3), Math.abs(c - 3));
      pon(f0 + f, c0 + c, r !== 2 && r < 4);
    }
  };
  buscador(0, 0); buscador(0, N - 7); buscador(N - 7, 0);
  if (v) for (let f = -2; f < 3; f++) for (let c = -2; c < 3; c++) pon(N - 7 + f, N - 7 + c, Math.max(Math.abs(f), Math.abs(c)) !== 1);
  for (let i = 8; i < N - 8; i++) { pon(6, i, i % 2 === 0); pon(i, 6, i % 2 === 0); }

  const formato = (m, k) => {
    const x = 1 << 3 | k; let r = x << 10;
    for (let i = 14; i > 9; i--) if (r >> i & 1) r ^= 0x537 << (i - 10);
    const y = (x << 10 | r) ^ 0x5412, bit = i => !!(y >> i & 1);
    for (let i = 0; i < 6; i++) m[i][8] = bit(i);
    m[7][8] = bit(6); m[8][8] = bit(7); m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][N - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[N - 15 + i][8] = bit(i);
    m[N - 8][8] = true;
  };
  formato(base, 0); // reserva el sitio
  const pinta = k => {
    const m = base.map(f => [...f]); let i = 0, sube = true;
    for (let c = N - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (let j = 0; j < N; j++) {
        const f = sube ? N - 1 - j : j;
        for (const cc of [c, c - 1]) if (base[f][cc] === null) m[f][cc] = (flujo[i++] === '1') !== (MASCARAS[k](f, cc) === 0);
      }
      sube = !sube;
    }
    formato(m, k);
    return m;
  };
  const castigo = m => {
    let p = 0;
    for (const g of [m, m.map((_, i) => m.map(f => f[i]))]) for (const f of g) {
      const s = f.map(x => x ? 1 : 0).join('');
      for (const r of s.match(/0{5,}|1{5,}/g) || []) p += r.length - 2;
      for (let i = 0; i + 11 <= N; i++) if (['10111010000', '00001011101'].includes(s.slice(i, i + 11))) p += 40;
    }
    for (let f = 1; f < N; f++) for (let c = 1; c < N; c++) if (m[f][c] === m[f - 1][c] && m[f][c] === m[f][c - 1] && m[f][c] === m[f - 1][c - 1]) p += 3;
    const osc = m.flat().filter(Boolean).length / N / N;
    return p + Math.floor(Math.abs(osc - .5) * 20) * 10;
  };
  return MASCARAS.map((_, k) => pinta(k)).map(m => [castigo(m), m]).sort((a, b) => a[0] - b[0])[0][1];
}

export function svgQR(texto) {
  const m = matrizQR(texto);
  if (!m) return null;
  const N = m.length + 8, ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', `0 0 ${N} ${N}`); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Código QR para entrar en la sala');
  s.setAttribute('shape-rendering', 'crispEdges');
  p.setAttribute('d', m.flatMap((f, y) => f.map((x, c) => x ? `M${c + 4} ${y + 4}h1v1h-1z` : '')).join(''));
  s.append(p);
  return s;
}
