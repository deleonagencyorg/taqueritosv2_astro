// Trigonometria deterministica: so soma, subtracao, multiplicacao, divisao e sqrt (todas exatas no IEEE 754).
// Math.sin/Math.cos podem diferir entre navegadores (V8, JavaScriptCore, SpiderMonkey), e uma diferenca
// minima muda o ricochete numero 30. Com isto, o mesmo angulo da o mesmo resultado no celular e no servidor.

const PI = 3.141592653589793;
const K = PI / 18000; // centesimo de grau -> radiano

const S3 = -1 / 6, S5 = 1 / 120, S7 = -1 / 5040, S9 = 1 / 362880, S11 = -1 / 39916800, S13 = 1 / 6227020800;
const C2 = -1 / 2, C4 = 1 / 24, C6 = -1 / 720, C8 = 1 / 40320, C10 = -1 / 3628800, C12 = 1 / 479001600, C14 = -1 / 87178291200;

function sinP(x) {
  const x2 = x * x;
  return x * (1 + x2 * (S3 + x2 * (S5 + x2 * (S7 + x2 * (S9 + x2 * (S11 + x2 * S13))))));
}
function cosP(x) {
  const x2 = x * x;
  return 1 + x2 * (C2 + x2 * (C4 + x2 * (C6 + x2 * (C8 + x2 * (C10 + x2 * (C12 + x2 * C14))))));
}

/** cos e sin de um angulo inteiro em centesimos de grau. Devolve [cos, sin]. */
export function cosSinCd(cd) {
  let a = cd % 36000;
  if (a < 0) a += 36000;
  const q = (a / 9000) | 0;
  const r = a - q * 9000;
  let c, s;
  if (r <= 4500) {
    c = cosP(r * K);
    s = sinP(r * K);
  } else {
    const rr = 9000 - r;
    c = sinP(rr * K);
    s = cosP(rr * K);
  }
  if (q === 0) return [c, s];
  if (q === 1) return [-s, c];
  if (q === 2) return [-c, -s];
  return [s, -c];
}

/** Angulo (centesimos de grau, 0 = direita, 9000 = para cima) de um vetor de tela (y para baixo). So para a mira. */
export function cdFromVector(dx, dy) {
  const deg = (Math.atan2(-dy, dx) * 180) / Math.PI;
  return Math.round(deg * 100);
}
