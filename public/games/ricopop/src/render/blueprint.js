// Cenario "blueprint": a tela e uma folha de projeto. Grade alinhada com as casas da arena, desenhos tecnicos
// bem apagados fora dela e pulsos de neon correndo pelas linhas da grade (passam por baixo do vidro da arena).

const TAU = Math.PI * 2;

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Grade da folha: um passo = uma casa da arena; origem no canto da arena (as linhas continuam dentro dela). */
export function gridOf(view) {
  let step = 60 * view.s;
  while (step < 26) step *= 2;
  return { step, x0: view.ox, y0: view.oy };
}

/**
 * Pinta a folha num canvas (fica em cache ate mudar o tamanho ou o capitulo).
 * arena: retangulo da moldura em px de tela (os desenhos nao entram nele).
 */
export function paintBlueprint(g, w, h, T, grid, arena) {
  const ink = T.ink;
  // papel: gradiente do capitulo + a folha mais clara no meio, como sob uma luminaria
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, T.bg[0]);
  base.addColorStop(0.55, T.bg[1]);
  base.addColorStop(1, T.bg[2]);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const lamp = g.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
  lamp.addColorStop(0, `rgba(${ink},0.09)`);
  lamp.addColorStop(1, `rgba(${ink},0)`);
  g.fillStyle = lamp;
  g.fillRect(0, 0, w, h);

  // grade: fina a cada quarto de casa, forte a cada casa
  const { step, x0, y0 } = grid;
  const lines = (st, a, skip) => {
    g.strokeStyle = `rgba(${ink},${a})`;
    g.lineWidth = 1;
    g.beginPath();
    const sx = ((x0 % st) + st) % st, sy = ((y0 % st) + st) % st;
    for (let x = sx, k = Math.round((sx - x0) / st); x <= w; x += st, k++) {
      if (skip && k % skip === 0) continue;
      const X = Math.round(x) + 0.5;
      g.moveTo(X, 0);
      g.lineTo(X, h);
    }
    for (let y = sy, k = Math.round((sy - y0) / st); y <= h; y += st, k++) {
      if (skip && k % skip === 0) continue;
      const Y = Math.round(y) + 0.5;
      g.moveTo(0, Y);
      g.lineTo(w, Y);
    }
    g.stroke();
  };
  lines(step / 4, 0.032, 4);
  lines(step, 0.085, 0);
  // cruzinhas nos nos da grade forte (marca de folha de projeto)
  g.fillStyle = `rgba(${ink},0.16)`;
  const sx = ((x0 % step) + step) % step, sy = ((y0 % step) + step) % step;
  for (let x = sx; x <= w; x += step) {
    for (let y = sy; y <= h; y += step) {
      const X = Math.round(x), Y = Math.round(y);
      g.fillRect(X - 2, Y, 5, 1);
      g.fillRect(X, Y - 2, 1, 5);
    }
  }

  // desenhos tecnicos, so fora da arena
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.rect(arena.x - 6, arena.y - 6, arena.w + 12, arena.h + 12);
  g.clip('evenodd');
  drawSchematics(g, w, h, T, grid, arena);
  g.restore();

  // vinheta
  const vg = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.25, w / 2, h * 0.5, Math.max(w, h) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(14,2,4,0.55)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}

function drawSchematics(g, w, h, T, grid, arena) {
  const r = seeded([...T.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7));
  const ink = (a) => `rgba(${T.ink},${a})`;
  const u = grid.step; // tamanho dos desenhos acompanha a grade
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const font = (px) => `600 ${Math.round(px)}px "Chakra Petch", "Trebuchet MS", system-ui, sans-serif`;

  // espacos livres: faixas a esquerda e a direita da arena (e em cima/embaixo quando sobra)
  const zones = [];
  const leftW = arena.x, rightW = w - (arena.x + arena.w);
  if (leftW > u * 1.6) zones.push({ x: 0, y: 0, w: leftW, h });
  if (rightW > u * 1.6) zones.push({ x: arena.x + arena.w, y: 0, w: rightW, h });
  if (arena.y > u * 1.6) zones.push({ x: 0, y: 0, w, h: arena.y });
  const below = h - (arena.y + arena.h);
  if (below > u * 1.6) zones.push({ x: 0, y: arena.y + arena.h, w, h: below });

  const dimension = (x1, y1, x2, y2, label, off) => {
    // linha de cota com setas e o numero no meio
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L * off, ny = dx / L * off;
    g.strokeStyle = ink(0.16);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x1, y1); g.lineTo(x1 + nx * 1.25, y1 + ny * 1.25);
    g.moveTo(x2, y2); g.lineTo(x2 + nx * 1.25, y2 + ny * 1.25);
    g.moveTo(x1 + nx, y1 + ny); g.lineTo(x2 + nx, y2 + ny);
    g.stroke();
    const ah = 5, ux = dx / L, uy = dy / L;
    g.fillStyle = ink(0.2);
    for (const [px, py, s] of [[x1 + nx, y1 + ny, 1], [x2 + nx, y2 + ny, -1]]) {
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + (ux * ah - uy * ah * 0.4) * s, py + (uy * ah + ux * ah * 0.4) * s);
      g.lineTo(px + (ux * ah + uy * ah * 0.4) * s, py + (uy * ah - ux * ah * 0.4) * s);
      g.closePath();
      g.fill();
    }
    if (label) {
      g.font = font(Math.max(9, u * 0.17));
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const mx = (x1 + x2) / 2 + nx * 1.9, my = (y1 + y2) / 2 + ny * 1.9;
      g.fillStyle = ink(0.26);
      g.fillText(label, mx, my);
    }
  };

  const centerMarks = (x, y, R) => {
    g.strokeStyle = ink(0.12);
    g.setLineDash([u * 0.18, u * 0.06, u * 0.03, u * 0.06]);
    g.beginPath();
    g.moveTo(x - R, y); g.lineTo(x + R, y);
    g.moveTo(x, y - R); g.lineTo(x, y + R);
    g.stroke();
    g.setLineDash([]);
  };

  // cristal visto de cima: octogono com mesa, facetas, eixos e cota
  const gem = (x, y, s) => {
    const half = s / 2, c = half * 0.42, t = half * 0.55, tc = t * 0.42;
    const oct = (hh, cc) => [[-hh + cc, -hh], [hh - cc, -hh], [hh, -hh + cc], [hh, hh - cc], [hh - cc, hh], [-hh + cc, hh], [-hh, hh - cc], [-hh, -hh + cc]];
    const A = oct(half, c), B = oct(t, tc);
    g.strokeStyle = ink(0.2);
    g.lineWidth = 1.2;
    g.beginPath();
    A.forEach(([px, py], i) => (i ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py)));
    g.closePath();
    g.stroke();
    g.strokeStyle = ink(0.13);
    g.lineWidth = 1;
    g.beginPath();
    B.forEach(([px, py], i) => (i ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py)));
    g.closePath();
    for (let i = 0; i < 8; i++) { g.moveTo(x + A[i][0], y + A[i][1]); g.lineTo(x + B[i][0], y + B[i][1]); }
    g.stroke();
    centerMarks(x, y, half * 1.35);
    dimension(x - half, y + half, x + half, y + half, '60', u * 0.32);
  };

  // estudo de ricochete: duas paredes, trajeto tracejado com o angulo marcado em cada batida
  const bounce = (x, y, ww, hh) => {
    g.strokeStyle = ink(0.2);
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x, y + hh);
    g.moveTo(x + ww, y); g.lineTo(x + ww, y + hh);
    g.stroke();
    // hachura das paredes
    g.strokeStyle = ink(0.09);
    g.lineWidth = 1;
    g.beginPath();
    for (let k = 0; k < hh; k += 9) {
      g.moveTo(x, y + k); g.lineTo(x - 6, y + k + 6);
      g.moveTo(x + ww, y + k); g.lineTo(x + ww + 6, y + k + 6);
    }
    g.stroke();
    const pts = [];
    let px = x + ww * (0.25 + r() * 0.5), py = y + hh, dir = r() < 0.5 ? -1 : 1;
    const rise = ww * (0.9 + r() * 0.5);
    pts.push([px, py]);
    while (py > y + 4) {
      const tx = dir < 0 ? x : x + ww;
      const dist = Math.abs(tx - px) / ww * rise;
      if (py - dist < y) { pts.push([px + (tx - px) * ((py - y) / dist), y]); break; }
      px = tx; py -= dist;
      pts.push([px, py]);
      dir = -dir;
    }
    g.strokeStyle = ink(0.24);
    g.setLineDash([5, 5]);
    g.beginPath();
    pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.stroke();
    g.setLineDash([]);
    // angulos nas batidas
    g.strokeStyle = ink(0.16);
    for (let i = 1; i < pts.length - 1; i++) {
      const [bx, by] = pts[i];
      const left = Math.abs(bx - x) < 1;
      const a0 = left ? -Math.PI / 2 : -Math.PI / 2, rr = u * 0.28;
      g.beginPath();
      const ang = Math.atan2(rise, ww);
      if (left) g.arc(bx, by, rr, a0, a0 + (Math.PI / 2 - ang));
      else g.arc(bx, by, rr, a0 - (Math.PI / 2 - ang), a0);
      g.stroke();
    }
    // bola no comeco e seta no fim
    g.fillStyle = ink(0.22);
    g.beginPath();
    g.arc(pts[0][0], pts[0][1], 4, 0, TAU);
    g.fill();
    const [ex, ey] = pts[pts.length - 1], [fx, fy] = pts[pts.length - 2];
    const an = Math.atan2(ey - fy, ex - fx);
    g.beginPath();
    g.moveTo(ex, ey);
    g.lineTo(ex - Math.cos(an - 0.4) * 8, ey - Math.sin(an - 0.4) * 8);
    g.lineTo(ex - Math.cos(an + 0.4) * 8, ey - Math.sin(an + 0.4) * 8);
    g.closePath();
    g.fill();
  };

  // transferidor do lancador: meia lua com marcas de 15 em 15 graus
  const protractor = (x, y, R) => {
    g.strokeStyle = ink(0.18);
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(x, y, R, Math.PI, TAU);
    g.lineTo(x - R, y);
    g.stroke();
    g.lineWidth = 1;
    g.beginPath();
    for (let d = 0; d <= 180; d += 5) {
      const a = Math.PI + (d / 180) * Math.PI, k = d % 15 === 0 ? 0.84 : 0.92;
      g.moveTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
      g.lineTo(x + Math.cos(a) * R * k, y + Math.sin(a) * R * k);
    }
    g.stroke();
    g.strokeStyle = ink(0.12);
    g.beginPath();
    g.arc(x, y, R * 0.36, Math.PI, TAU);
    g.stroke();
    // a mira mais usada (60 graus) em tracejado
    const a = Math.PI + Math.PI / 3;
    g.strokeStyle = ink(0.22);
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * R * 1.25, y + Math.sin(a) * R * 1.25);
    g.stroke();
    g.setLineDash([]);
    g.font = font(Math.max(9, u * 0.17));
    g.fillStyle = ink(0.26);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('15°', x - R * 0.97, y - R * 0.3);
    g.fillText('165°', x + R * 0.95, y - R * 0.3);
  };

  // marca do capitulo: floco (gelo), aglomerado de prismas (geodo), engrenagem (forja)
  const motif = (x, y, R) => {
    g.strokeStyle = ink(0.17);
    g.lineWidth = 1.1;
    g.beginPath();
    if (T.kind === 'ice') {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU - Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
        g.moveTo(x, y); g.lineTo(x + ca * R, y + sa * R);
        for (const f of [0.45, 0.72]) {
          const bx = x + ca * R * f, by = y + sa * R * f, L = R * (0.3 - f * 0.12);
          for (const s of [-1, 1]) { const b = a + s * 0.75; g.moveTo(bx, by); g.lineTo(bx + Math.cos(b) * L, by + Math.sin(b) * L); }
        }
      }
      for (let k = 0; k <= 6; k++) { const a = (k / 6) * TAU - Math.PI / 2; const px = x + Math.cos(a) * R * 0.28, py = y + Math.sin(a) * R * 0.28; k ? g.lineTo(px, py) : g.moveTo(px, py); }
    } else if (T.kind === 'forge') {
      const n = 10;
      for (let k = 0; k <= n * 4; k++) {
        const a = (k / (n * 4)) * TAU, tooth = (k % 4) < 2 ? 1 : 0.8;
        const px = x + Math.cos(a) * R * tooth, py = y + Math.sin(a) * R * tooth;
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.moveTo(x + R * 0.32, y);
      g.arc(x, y, R * 0.32, 0, TAU);
    } else {
      const prisms = [[0, 0, 1, 0], [-0.42, 0.2, 0.7, -0.38], [0.4, 0.25, 0.62, 0.42], [-0.12, 0.42, 0.5, -0.12]];
      for (const [ox2, oy2, s, rot] of prisms) {
        const cx = x + ox2 * R, cy = y + oy2 * R, L = R * s, wdt = L * 0.28;
        const pts = [[0, -L], [wdt, -L * 0.62], [wdt, L * 0.5], [-wdt, L * 0.5], [-wdt, -L * 0.62]];
        const c = Math.cos(rot), sn = Math.sin(rot);
        pts.forEach(([px, py], i) => { const X = cx + px * c - py * sn, Y = cy + px * sn + py * c; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
        g.closePath();
        const tx = cx + 0 * c - (-L * 0.62) * sn, ty = cy + 0 * sn + (-L * 0.62) * c;
        g.moveTo(cx - (-L) * sn, cy + (-L) * c);
        g.lineTo(tx, ty);
      }
    }
    g.stroke();
    centerMarks(x, y, R * 1.25);
  };

  // marcas de registro nos cantos da tela
  g.strokeStyle = ink(0.2);
  g.lineWidth = 1.2;
  const m = 14, L = Math.min(28, u * 0.5);
  g.beginPath();
  for (const [cx, cy, sx2, sy2] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) {
    g.moveTo(cx, cy + L * sy2); g.lineTo(cx, cy); g.lineTo(cx + L * sx2, cy);
  }
  g.stroke();

  // distribui os desenhos pelas faixas livres (cada faixa ganha 2 ou 3, longe uns dos outros)
  const kinds = [gem, bounce, protractor, motif];
  let pick = Math.floor(r() * kinds.length);
  for (const z of zones) {
    const tall = z.h > z.w;
    const n = Math.max(1, Math.min(3, Math.floor((tall ? z.h : z.w) / (u * 3.2))));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n + (r() - 0.5) * 0.12;
      const cx = tall ? z.x + z.w * (0.35 + r() * 0.3) : z.x + z.w * f;
      const cy = tall ? z.y + z.h * f : z.y + z.h * (0.4 + r() * 0.2);
      const room = Math.min(tall ? z.w : z.h, u * 2.6) * 0.42;
      if (room < u * 0.55) continue;
      const kind = kinds[pick++ % kinds.length];
      if (kind === gem) gem(cx, cy, Math.min(u * 1.2, room * 1.3));
      else if (kind === bounce) bounce(cx - room * 0.7, cy - room * 1.3, room * 1.4, room * 2.6);
      else if (kind === protractor) protractor(cx, cy + room * 0.45, room * 0.95);
      else motif(cx, cy, room * 0.85);
    }
  }
}

/**
 * Pulsos de neon andando pela grade (coordenadas em "nos": i, j inteiros). Os mesmos pulsos sao desenhados
 * na folha (tela) e, mais fracos, dentro da arena, porque a grade e a mesma: parece que passam sob o vidro.
 */
export class Neon {
  constructor() {
    this.list = [];
    this.wait = 0.8;
  }

  clear() {
    this.list.length = 0;
    this.wait = 0.8;
  }

  /** b = limites da grade em nos { i0, i1, j0, j1 } (uma casa alem da tela). */
  update(dt, b) {
    this.wait -= dt;
    if (this.wait <= 0 && this.list.length < 4) {
      this.wait = 1.4 + Math.random() * 2.2;
      const side = Math.floor(Math.random() * 4);
      const ri = (a, z) => a + Math.floor(Math.random() * (z - a + 1));
      if (side === 0) this.spawn(b.i0, ri(b.j0 + 1, b.j1 - 1), 1, 0);
      else if (side === 1) this.spawn(b.i1, ri(b.j0 + 1, b.j1 - 1), -1, 0);
      else if (side === 2) this.spawn(ri(b.i0 + 1, b.i1 - 1), b.j0, 0, 1);
      else this.spawn(ri(b.i0 + 1, b.i1 - 1), b.j1, 0, -1);
    }
    for (const p of this.list) {
      p.head += p.speed * dt;
      p.age += dt;
      // estende o caminho no proximo no: segue reto ou vira 90 graus (nunca volta)
      while (p.path.length - 1 < Math.ceil(p.head) + 1) {
        const [i, j] = p.path[p.path.length - 1];
        if (Math.random() < p.turn && p.path.length > 2) {
          const s = Math.random() < 0.5 ? 1 : -1;
          [p.di, p.dj] = p.di ? [0, s] : [s, 0];
        }
        p.path.push([i + p.di, j + p.dj]);
      }
      const [hi, hj] = p.path[Math.floor(p.head)];
      p.out = hi < b.i0 - 1 || hi > b.i1 + 1 || hj < b.j0 - 1 || hj > b.j1 + 1;
    }
    this.list = this.list.filter((p) => !(p.out && p.head - p.len > 2) && p.age < 14);
  }

  spawn(i, j, di, dj, { speed = 2.4 + Math.random() * 1.4, len = 2 + Math.random() * 1.6, turn = 0.24, boost = 1 } = {}) {
    this.list.push({ path: [[i, j]], head: 0, speed, len, turn, di, dj, age: 0, out: false, boost });
  }

  /** Rajada saindo de um no (explosao, combo grande): pulsos curtos para os lados. */
  burst(i, j, n = 3) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => Math.random() - 0.5);
    for (let k = 0; k < Math.min(n, 4); k++) this.spawn(i, j, dirs[k][0], dirs[k][1], { speed: 4.2, len: 1.4, turn: 0.35, boost: 1.5 });
  }

  /**
   * Desenha os pulsos. map(i, j) -> [x, y] no espaco atual do contexto; unit = tamanho de uma casa nesse espaco.
   * k = intensidade (1 na folha, menos dentro da arena). glow = sprite de brilho.
   */
  draw(ctx, map, unit, k, color, glow) {
    if (!this.list.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    const at = (p, d) => {
      d = Math.max(0, d);
      const i = Math.min(p.path.length - 2, Math.floor(d)), f = d - i;
      const [ai, aj] = p.path[i], [bi, bj] = p.path[i + 1];
      return map(ai + (bi - ai) * f, aj + (bj - aj) * f);
    };
    const N = 12;
    for (const p of this.list) {
      const fadeIn = Math.min(1, p.age / 0.4);
      const kk = k * fadeIn * p.boost;
      const tail = Math.min(p.len, p.head);
      let prev = at(p, p.head);
      for (let s = 1; s <= N; s++) {
        const d = p.head - (tail * s) / N;
        const cur = at(p, d);
        const a = Math.pow(1 - (s - 1) / N, 1.6);
        ctx.globalAlpha = Math.min(1, 0.16 * a * kk);
        ctx.lineWidth = unit * 0.09;
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        ctx.lineTo(cur[0], cur[1]);
        ctx.stroke();
        ctx.globalAlpha = Math.min(1, 0.7 * a * kk);
        ctx.lineWidth = Math.max(1, unit * 0.022);
        ctx.stroke();
        prev = cur;
      }
      const [hx, hy] = at(p, p.head);
      if (glow) {
        const gs = unit * 0.55;
        ctx.globalAlpha = Math.min(1, 0.55 * kk);
        ctx.drawImage(glow, hx - gs / 2, hy - gs / 2, gs, gs);
      }
      ctx.globalAlpha = Math.min(1, 0.9 * kk);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx, hy, Math.max(1, unit * 0.028), 0, TAU);
      ctx.fill();
      ctx.fillStyle = color;
    }
    ctx.restore();
  }
}
