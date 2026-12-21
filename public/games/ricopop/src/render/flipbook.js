// Explosao desenhada quadro a quadro: o atlas e gerado uma vez (ruido procedural) e depois so e copiado.
// Duas folhas: fogo (somado, "lighter") e fumaca (normal, escurece). 16 quadros de 128 px cada.

const N = 16;
const SZ = 128;

function makeNoise(seed) {
  const perm = new Uint8Array(512);
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = new Float32Array(256).map(() => rnd());
  const fade = (t) => t * t * (3 - 2 * t);
  const v2 = (x, y) => val[perm[(perm[x & 255] + y) & 511]];
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a0 = v2(xi, yi), b0 = v2(xi + 1, yi), a1 = v2(xi, yi + 1), b1 = v2(xi + 1, yi + 1);
    return (a0 + (b0 - a0) * u) + ((a1 + (b1 - a1) * u) - (a0 + (b0 - a0) * u)) * v;
  };
  return (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 17, y * 2.1 + 9) * 0.3 + noise(x * 4.3 + 3, y * 4.3 + 41) * 0.15;
}

function ramp(stops, t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const k = (t - t0) / (t1 - t0 || 1);
      return c0.map((v, j) => v + (c1[j] - v) * k);
    }
  }
  return stops[stops.length - 1][1];
}

// calor (1 = branco quente) -> cor do fogo
const FIRE = [[0, [80, 20, 60]], [0.25, [200, 50, 20]], [0.5, [255, 130, 40]], [0.75, [255, 210, 110]], [1, [255, 241, 200]]];

function build() {
  const fire = document.createElement('canvas');
  const smoke = document.createElement('canvas');
  fire.width = smoke.width = SZ * N;
  fire.height = smoke.height = SZ;
  const fx = fire.getContext('2d'), sx = smoke.getContext('2d');
  const F = fx.createImageData(SZ * N, SZ), S = sx.createImageData(SZ * N, SZ);
  const nz = makeNoise(77);
  const c = SZ / 2;
  for (let f = 0; f < N; f++) {
    const t = f / (N - 1);
    const grow = 1 - Math.pow(1 - t, 2.2); // abre rapido e desacelera
    const R = 0.28 + grow * 0.68; // raio (fracao de meio quadro)
    const heatT = Math.pow(1 - t, 1.4); // esfria com o tempo
    for (let y = 0; y < SZ; y++) {
      for (let x = 0; x < SZ; x++) {
        const dx = (x - c) / c, dy = (y - c) / c;
        const d = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        // borda irregular: ruido na direcao + no tempo
        const n = nz(Math.cos(ang) * 2.2 + 5, Math.sin(ang) * 2.2 + t * 1.5 + 5);
        const n2 = nz(dx * 3.2 + t * 2, dy * 3.2 - t * 2.5);
        const edge = R * (0.78 + n * 0.45);
        const i = (y * SZ * N + f * SZ + x) * 4;
        if (d < edge) {
          const core = 1 - d / edge;
          // fogo: forte no comeco, so no miolo; vira buracos com o tempo
          const heat = Math.pow(core, 0.7) * heatT * (0.65 + n2 * 0.7) * 1.7;
          const holes = n2 - t * 0.8;
          const fa = Math.max(0, Math.min(1, heat * 1.6)) * Math.max(0, Math.min(1, holes * 5 + 0.75));
          const col = ramp(FIRE, heat);
          F.data[i] = col[0]; F.data[i + 1] = col[1]; F.data[i + 2] = col[2]; F.data[i + 3] = Math.round(fa * 255);
          // fumaca: anel que cresce e some, violeta escuro (combina com a arena)
          const ring = Math.min(1, core * 3) * (0.35 + n2 * 0.65);
          const sa = ring * Math.min(1, t * 2.5) * Math.pow(1 - t, 1.1) * 0.6;
          const sh = 0.6 + n2 * 0.5;
          S.data[i] = 96 * sh; S.data[i + 1] = 78 * sh; S.data[i + 2] = 130 * sh; S.data[i + 3] = Math.round(sa * 255);
        }
      }
    }
  }
  fx.putImageData(F, 0, 0);
  sx.putImageData(S, 0, 0);
  return { fire, smoke };
}

let atlas = null;
/** Gera o atlas na primeira vez (uns poucos milissegundos) e devolve sempre o mesmo. */
export function explosionAtlas() {
  if (!atlas) atlas = build();
  return atlas;
}

export const FLIP = { N, SZ };

/** Desenha o quadro do tempo f (0..1) centrado em (x, y) com lado "size". */
export function drawFlip(ctx, sheet, f, x, y, size, rot = 0) {
  const k = Math.min(N - 1, Math.max(0, Math.floor(f * N)));
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(sheet, k * SZ, 0, SZ, SZ, -size / 2, -size / 2, size, size);
  ctx.restore();
}
