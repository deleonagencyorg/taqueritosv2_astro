// Tela cheia (API do navegador, com o prefixo do Safari).
// - iPhone nao tem a API (so iPad): `supported` fica falso e o botao nao aparece.
// - Dentro de iframe so funciona se o portal liberar (allow="fullscreen"): `document.fullscreenEnabled` ja diz isso.
// - Precisa de um gesto do usuario (clique, toque solto, tecla): quem chama `toggle` deve estar dentro de um.
const doc = () => (typeof document === 'undefined' ? null : document);

export const fullscreen = {
  get supported() {
    const d = doc();
    if (!d) return false;
    const root = d.documentElement;
    return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled) && !!(root.requestFullscreen || root.webkitRequestFullscreen);
  },

  get active() {
    const d = doc();
    return !!(d && (d.fullscreenElement || d.webkitFullscreenElement));
  },

  async toggle() {
    const d = doc();
    if (!d || !this.supported) return false;
    try {
      if (this.active) await (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else {
        const root = d.documentElement;
        await (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' });
      }
      return true;
    } catch {
      return false; // negado (sem gesto, portal bloqueou): o jogo segue como esta
    }
  },

  onChange(fn) {
    const d = doc();
    if (!d) return;
    for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) d.addEventListener(ev, fn);
  },
};
