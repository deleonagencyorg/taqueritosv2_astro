// Logo da campanha. O PNG original conserva sua transparencia e suas proporcoes.
const LOGO_URL = new URL('../../assets/branding/taqueritos-logo.png?v=taqueritos-20261121-7', import.meta.url);
// Detecta as margens transparentes na imagem realmente carregada: a hospedagem pode redimensiona-la.
function visibleBounds(image) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const full = { x: 0, y: 0, w: width, h: height };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] === 0) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    return right < left ? full : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  } catch {
    // Se o navegador bloquear a leitura de pixels, conserva a imagem inteira.
    return full;
  }
}

export class Logo {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.running = false;
    this.loaded = false;
    this.failed = false;
    this.source = null;
    this.image = new Image();
    this.ready = new Promise((resolve) => {
      this.image.addEventListener('load', () => {
        this.source = visibleBounds(this.image);
        this.loaded = true;
        this.draw();
        resolve(true);
      }, { once: true });
      this.image.addEventListener('error', () => {
        this.failed = true;
        this.draw();
        resolve(false);
      }, { once: true });
    });
    this.image.src = LOGO_URL.href;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width === width && this.canvas.height === height) return;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.draw();
  }

  draw() {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);
    if (!this.loaded) {
      if (this.failed) {
        ctx.fillStyle = '#fff3f1';
        ctx.font = `700 ${Math.max(12, width / 24)}px "Chakra Petch", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('LEVELÉATE CON TAQUERITOS', width / 2, height / 2, width * 0.94);
      }
      return;
    }
    const padding = Math.min(width, height) * 0.02;
    const source = this.source;
    const scale = Math.min((width - padding * 2) / source.w, (height - padding * 2) / source.h);
    const w = source.w * scale;
    const h = source.h * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.image, source.x, source.y, source.w, source.h,
      (width - w) / 2, (height - h) / 2, w, h);
  }

  start() {
    this.running = true;
    this.resize();
  }

  stop() {
    this.running = false;
  }

  replay() {
    this.draw();
  }
}
