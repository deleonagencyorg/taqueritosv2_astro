// Entrada: toque/mouse (pressiona, arrasta, solta) e teclado. Botoes do HUD sao DOM separado e nunca viram disparo.

export function bindInput({ canvas, game, view, onPause, isBlocked }) {
  let pid = null;

  const world = (e) => {
    const r = canvas.getBoundingClientRect();
    return view.toWorld(e.clientX - r.left, e.clientY - r.top);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (isBlocked() || pid !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const [x, y] = world(e);
    // toque: arraste a partir de onde o dedo encostou (mouse aponta direto)
    if (!game.aimStart(x, y, e.pointerId, { touch: e.pointerType !== 'mouse', sx: e.clientX, sy: e.clientY })) return;
    pid = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) {
      // computador: a mira acompanha o mouse sem segurar o botao; o clique dispara
      if (pid === null && e.pointerType === 'mouse' && e.buttons === 0) {
        if (isBlocked()) game.hoverOff();
        else game.aimHover(...world(e));
      }
      return;
    }
    const [x, y] = world(e);
    game.aimMove(x, y, e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && pid === null) game.hoverOff(); });

  const end = (e) => {
    if (e.pointerId !== pid) return;
    pid = null;
    const [x, y] = world(e);
    game.aimMove(x, y, e.clientX, e.clientY);
    game.aimEnd();
  };
  canvas.addEventListener('pointerup', end);

  const cancel = () => {
    if (pid === null) return;
    pid = null;
    game.cancelAim();
  };
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', (e) => { if (e.pointerId === pid) cancel(); });
  window.addEventListener('blur', cancel);
  window.addEventListener('orientationchange', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  // sem menu de contexto nem selecao no canvas
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // teclado
  const held = new Map();
  window.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key;
    if (k === 'Escape' || k === 'p' || k === 'P') {
      onPause();
      e.preventDefault();
      return;
    }
    if (isBlocked()) return;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'a' || k === 'd' || k === 'A' || k === 'D') {
      const n = (held.get(k) || 0) + 1;
      held.set(k, n);
      const step = e.shiftKey ? 20 : Math.min(300, 60 + n * 12);
      game.keyAim(k === 'ArrowLeft' || k === 'a' || k === 'A' ? step : -step);
      e.preventDefault();
    } else if (k === 'ArrowUp') {
      game.keyAim(9000 - game.aim.cd);
      e.preventDefault();
    } else if (k === ' ' || k === 'Enter') {
      const el = document.activeElement;
      // botao de uma tela aberta: deixa o navegador apertar o botao
      if (el && el.tagName === 'BUTTON' && el.closest('.screen')) return;
      e.preventDefault();
      if (el && el.tagName === 'BUTTON') el.blur();
      if (e.repeat) return; // segurar a tecla nao dispara de novo sozinho
      game.keyFire();
    } else if (k === 'q' || k === 'Q') game.togglePulse();
    else if (k === 's' || k === 'S') game.toggleSpeed();
    else if (k === 'e' || k === 'E') game.endShot();
  });
  window.addEventListener('keyup', (e) => held.delete(e.key));

  return { cancel };
}
