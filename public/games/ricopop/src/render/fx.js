// Efeitos de apresentacao (nunca mexem na simulacao): estilhacos, faiscas, aneis, brilhos, flashes de casa e textos.
// Tudo em coordenadas de mundo, com objetos reaproveitados (sem lixo para o coletor no meio do combo).

const MAX = { shard: 260, spark: 320, ring: 48, glow: 80, cell: 48, text: 24, mote: 120, beam: 16 };

function pool(n, make) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(make());
  return a;
}

const rnd = (a, b) => a + Math.random() * (b - a);

export class FX {
  constructor() {
    this.shards = pool(MAX.shard, () => ({ on: false }));
    this.sparks = pool(MAX.spark, () => ({ on: false }));
    this.rings = pool(MAX.ring, () => ({ on: false }));
    this.glows = pool(MAX.glow, () => ({ on: false }));
    this.cells = pool(MAX.cell, () => ({ on: false }));
    this.texts = pool(MAX.text, () => ({ on: false }));
    this.motes = pool(MAX.mote, () => ({ on: false }));
    this.beams = pool(MAX.beam, () => ({ on: false }));
    this.floor = Infinity; // estilhacos quicam na linha de coleta
    this.scale = 1; // 0.3 = camera lenta so dos efeitos
    this.reduced = false;
  }

  _take(list) {
    for (const p of list) if (!p.on) return p;
    // cheio: recicla o mais velho
    let old = list[0];
    for (const p of list) if (p.t / p.life > old.t / old.life) old = p;
    return old;
  }

  clear() {
    for (const l of [this.shards, this.sparks, this.rings, this.glows, this.cells, this.texts, this.motes, this.beams]) for (const p of l) p.on = false;
  }

  shard(x, y, vx, vy, color, size, life = 0.5, light = '#ffffff') {
    const p = this._take(this.shards);
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.c = color; p.c2 = light; p.s = size; p.t = 0; p.life = life; p.bounced = 0;
    p.a = Math.random() * Math.PI * 2; p.va = rnd(-14, 14);
    // triangulo irregular
    p.k1 = rnd(0.6, 1.1); p.k2 = rnd(0.5, 1); p.k3 = rnd(0.7, 1.2);
    return p;
  }

  spark(x, y, vx, vy, color, life = 0.25, w = 2, ember = false) {
    const p = this._take(this.sparks);
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.c = color; p.t = 0; p.life = life; p.w = w; p.ember = ember;
    return p;
  }

  /** Brasas: caem devagar e encolhem (sem desbotar para marrom). */
  burstEmbers(cx, cy, color, n) {
    const k = this.reduced ? Math.ceil(n / 2) : n;
    for (let i = 0; i < k; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(60, 170);
      this.spark(cx, cy, Math.cos(a) * v, Math.sin(a) * v - 40, color, rnd(0.35, 0.5), rnd(2.4, 3.4), true);
    }
  }

  ring(x, y, r0, r1, color, life = 0.35, w = 4) {
    const p = this._take(this.rings);
    p.on = true; p.x = x; p.y = y; p.r0 = r0; p.r1 = r1; p.c = color; p.t = 0; p.life = life; p.w = w;
    return p;
  }

  glow(x, y, r, color, life = 0.3, a = 1) {
    const p = this._take(this.glows);
    p.on = true; p.x = x; p.y = y; p.r = r; p.c = color; p.t = 0; p.life = life; p.a = a;
    return p;
  }

  cell(x, y, w, h, color, life = 0.35, delay = 0) {
    const p = this._take(this.cells);
    p.on = true; p.x = x; p.y = y; p.w = w; p.h = h; p.c = color; p.t = -delay; p.life = life;
    return p;
  }

  /** Poeira de cristal que sobe devagar (resto bonito de uma quebra). */
  mote(x, y, color, life = 1) {
    const p = this._take(this.motes);
    p.on = true; p.x = x; p.y = y; p.vx = rnd(-14, 14); p.vy = rnd(-46, -18); p.c = color; p.t = 0; p.life = life * rnd(0.7, 1.2); p.r = rnd(1, 2.2); p.ph = Math.random() * 6;
    return p;
  }

  /** Raio de luz entre dois pontos (nucleo disparando nucleo). */
  beam(x0, y0, x1, y1, color, life = 0.28) {
    const p = this._take(this.beams);
    p.on = true; p.x0 = x0; p.y0 = y0; p.x1 = x1; p.y1 = y1; p.c = color; p.t = 0; p.life = life;
    return p;
  }

  /** Texto que sobe e some. Evita encavalar: se cair em cima de outro texto vivo, sobe uma linha. */
  text(x, y, str, color, size = 16, life = 0.8, vy = -40, tag = '') {
    const w = String(str).length * size * 0.58;
    let yy = y;
    for (let k = 0; k < 4; k++) {
      let hit = false;
      for (const q of this.texts) {
        if (!q.on) continue;
        const qy = q.y0 - q.rise * Math.min(1, q.t / 0.6);
        if (Math.abs(q.x - x) < (w + q.w) / 2 && Math.abs(qy - yy) < (size + q.size) * 0.55) { hit = true; break; }
      }
      if (!hit) break;
      yy -= size * 1.1;
    }
    const p = this._take(this.texts);
    p.on = true; p.x = x; p.y0 = yy; p.y = yy; p.str = str; p.c = color; p.size = size; p.t = 0; p.life = life; p.vy = vy; p.tag = tag; p.w = w;
    p.rise = 24;
    p.push = 0;
    p.parent = null;
    if (this.clean) p.on = false; // capturas de divulgacao: sem textos de pontos
    return p;
  }

  // ---------- receitas ----------

  burstShards(cx, cy, color, n, speed = 160, size = 9, light = '#ffffff') {
    const k = this.reduced ? Math.ceil(n / 2) : n;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2 + rnd(-0.35, 0.35);
      const v = speed * rnd(0.55, 1.15);
      this.shard(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8, Math.cos(a) * v, Math.sin(a) * v - 60, color, size * rnd(0.6, 1.25), rnd(0.42, 0.7), light);
    }
  }

  burstSparks(cx, cy, color, n, speed = 240, life = 0.28, dir = null, spread = Math.PI * 2) {
    const k = this.reduced ? Math.ceil(n / 2) : n;
    for (let i = 0; i < k; i++) {
      const base = dir === null ? (i / k) * Math.PI * 2 : dir;
      const a = base + (dir === null ? rnd(-0.3, 0.3) : rnd(-spread / 2, spread / 2));
      const v = speed * rnd(0.45, 1.1);
      this.spark(cx, cy, Math.cos(a) * v, Math.sin(a) * v, color, life * rnd(0.7, 1.2), rnd(1.4, 2.6));
    }
  }

  update(dt) {
    const d = dt * this.scale;
    for (const p of this.shards) {
      if (!p.on) continue;
      p.t += d;
      if (p.t >= p.life) { p.on = false; continue; }
      p.vy += 520 * d;
      p.vx *= 1 - 1.6 * d;
      p.x += p.vx * d;
      p.y += p.vy * d;
      p.a += p.va * d;
      if (p.y > this.floor && p.vy > 0) {
        p.y = this.floor;
        p.vy *= -0.32;
        p.vx *= 0.6;
        p.va *= 0.5;
        p.bounced++;
      }
    }
    for (const p of this.motes) {
      if (!p.on) continue;
      p.t += d;
      if (p.t >= p.life) { p.on = false; continue; }
      p.x += (p.vx + Math.sin(p.t * 4 + p.ph) * 10) * d;
      p.y += p.vy * d;
      p.vy *= 1 - 0.8 * d;
    }
    for (const p of this.sparks) {
      if (!p.on) continue;
      p.t += d;
      if (p.t >= p.life) { p.on = false; continue; }
      p.vx *= 1 - 5 * d;
      p.vy *= 1 - 5 * d;
      p.vy += 120 * d;
      p.x += p.vx * d;
      p.y += p.vy * d;
    }
    for (const l of [this.rings, this.glows, this.cells, this.beams]) for (const p of l) {
      if (!p.on) continue;
      p.t += d;
      if (p.t >= p.life) p.on = false;
    }
    const live = [];
    for (const p of this.texts) {
      if (!p.on) continue;
      p.t += d;
      if (p.t >= p.life) { p.on = false; continue; }
      const f = Math.min(1, p.t / 0.6);
      p.y = p.y0 - p.rise * (1 - (1 - f) * (1 - f)) - p.push;
      live.push(p);
    }
    // o mais novo sobe se encostar num mais velho
    live.sort((a, b) => b.t - a.t);
    for (let i = 1; i < live.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = live[j], b = live[i];
        if (b.parent === a || a.parent === b) continue; // total + subtitulo andam juntos
        const dy = Math.abs(a.y - b.y), need = (a.size + b.size) * 0.55;
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && dy < need) {
          b.push += need - dy;
          b.y -= need - dy;
        }
      }
    }
  }

  get busy() {
    for (const l of [this.shards, this.sparks, this.rings, this.glows, this.texts]) for (const p of l) if (p.on) return true;
    return false;
  }
}
