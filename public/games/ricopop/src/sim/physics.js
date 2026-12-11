// Colisao continua de circulo contra retangulos parados e paredes (soma de Minkowski: faces + quinas).
// A mesma funcao serve a simulacao e a linha de mira, entao a mira nunca discorda da bola.
import { CFG, FLOOR_Y, W } from './config.js';

const TOL = 1e-9;
const R = CFG.BALL_R;

export const WALL_L = -1;
export const WALL_R = -2;
export const CEIL = -3;
export const FLOOR = -4;

/** Registro de colisao reaproveitado (sem alocar no laco quente). */
export function makeHit() {
  return { t: Infinity, nx: 0, ny: 0, id: 0, corner: false };
}

function set(hit, t, nx, ny, id, corner) {
  hit.t = t < 0 ? 0 : t;
  hit.nx = nx;
  hit.ny = ny;
  hit.id = id;
  hit.corner = corner;
}

/** Paredes laterais, teto e (opcional) a linha de coleta. */
export function sweepWalls(px, py, dx, dy, hit, withFloor) {
  let t;
  if (dx < 0) {
    t = (R - px) / dx;
    if (t >= -TOL && t < hit.t) set(hit, t, 1, 0, WALL_L, false);
  } else if (dx > 0) {
    t = (W - R - px) / dx;
    if (t >= -TOL && t < hit.t) set(hit, t, -1, 0, WALL_R, false);
  }
  if (dy < 0) {
    t = (R - py) / dy;
    if (t >= -TOL && t < hit.t) set(hit, t, 0, 1, CEIL, false);
  } else if (dy > 0 && withFloor) {
    t = (FLOOR_Y - R - py) / dy;
    if (t >= -TOL && t < hit.t) set(hit, t, 0, -1, FLOOR, false);
  }
}

function corner(px, py, dx, dy, cx, cy, sx, sy, hit, id) {
  // sx, sy: de que lado da quina a bola precisa estar (-1 = menor, 1 = maior)
  const fx = px - cx;
  const fy = py - cy;
  const b = fx * dx + fy * dy;
  if (b >= 0) return; // afastando
  const a = dx * dx + dy * dy;
  const c = fx * fx + fy * fy - R * R;
  const disc = b * b - a * c;
  if (disc < 0) return;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < -TOL || t >= hit.t) return;
  const hx = px + dx * t - cx;
  const hy = py + dy * t - cy;
  if (hx * sx <= 0 || hy * sy <= 0) return; // contato cai numa face, nao na quina
  set(hit, t, hx / R, hy / R, id, true);
}

/** Retangulo [x0,x1]x[y0,y1] contra o circulo que anda de (px,py) por (dx,dy). */
export function sweepBox(px, py, dx, dy, x0, y0, x1, y1, hit, id) {
  // descarte rapido pela caixa do movimento
  const ax = dx < 0 ? px + dx : px;
  const bx = dx < 0 ? px : px + dx;
  const ay = dy < 0 ? py + dy : py;
  const by = dy < 0 ? py : py + dy;
  if (bx < x0 - R || ax > x1 + R || by < y0 - R || ay > y1 + R) return;
  let t, q;
  if (dx > 0) {
    t = (x0 - R - px) / dx;
    if (t >= -TOL && t < hit.t) {
      q = py + dy * t;
      if (q >= y0 && q <= y1) set(hit, t, -1, 0, id, false);
    }
  } else if (dx < 0) {
    t = (x1 + R - px) / dx;
    if (t >= -TOL && t < hit.t) {
      q = py + dy * t;
      if (q >= y0 && q <= y1) set(hit, t, 1, 0, id, false);
    }
  }
  if (dy > 0) {
    t = (y0 - R - py) / dy;
    if (t >= -TOL && t < hit.t) {
      q = px + dx * t;
      if (q >= x0 && q <= x1) set(hit, t, 0, -1, id, false);
    }
  } else if (dy < 0) {
    t = (y1 + R - py) / dy;
    if (t >= -TOL && t < hit.t) {
      q = px + dx * t;
      if (q >= x0 && q <= x1) set(hit, t, 0, 1, id, false);
    }
  }
  corner(px, py, dx, dy, x0, y0, -1, -1, hit, id);
  corner(px, py, dx, dy, x1, y0, 1, -1, hit, id);
  corner(px, py, dx, dy, x0, y1, -1, 1, hit, id);
  corner(px, py, dx, dy, x1, y1, 1, 1, hit, id);
}

/** Distancia do centro da bola ao retangulo (0 = dentro). */
export function distToBox(px, py, x0, y0, x1, y1) {
  const ex = px < x0 ? x0 - px : px > x1 ? px - x1 : 0;
  const ey = py < y0 ? y0 - py : py > y1 ? py - y1 : 0;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Reflete a velocidade na normal e garante a inclinacao minima (mesma regra na mira). Muta v = {vx, vy}. */
export function reflect(v, nx, ny, speed) {
  const d = v.vx * nx + v.vy * ny;
  v.vx -= 2 * d * nx;
  v.vy -= 2 * d * ny;
  const minVy = speed * CFG.MIN_VY_FRAC;
  if (v.vy < minVy && v.vy > -minVy) {
    const s = v.vy < 0 ? -1 : 1;
    v.vy = s * minVy;
    v.vx = (v.vx < 0 ? -1 : 1) * Math.sqrt(speed * speed - minVy * minVy);
    return;
  }
  // corrige erro de arredondamento acumulado: a velocidade fica exatamente igual
  const m = Math.sqrt(v.vx * v.vx + v.vy * v.vy);
  if (m > 0) {
    v.vx *= speed / m;
    v.vy *= speed / m;
  }
}
