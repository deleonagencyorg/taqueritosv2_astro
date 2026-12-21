import { formatNumber, lang, t } from '../i18n.js';
import { CFG, DANGER_Y, FLOOR_Y, W } from '../sim/config.js';

const WIDTH = 164, HEIGHT = 124;
const FONT = '"Chakra Petch", system-ui, sans-serif';
const LOGO = new URL('../../assets/branding/taqueritos-puntos.webp', import.meta.url);
export const SCORE_POPUP_LIFE = 1.55;
let background, ready;

// Arte fixa em alta densidade. So o texto da pontuacao muda durante a partida.
function makeBackground(logo) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * 3;
  canvas.height = HEIGHT * 3;
  const g = canvas.getContext('2d');
  g.scale(3, 3);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const bolts = new Path2D('M45 85 L66 85 L57 101 L68 99 L41 122 L47 107 L35 109 Z M112 85 L129 85 L120 99 L129 98 L108 117 L113 104 L104 105 Z');
  const gold = g.createLinearGradient(0, 87, 0, 120);
  gold.addColorStop(0, '#fff08c');
  gold.addColorStop(0.55, '#ffc533');
  gold.addColorStop(1, '#ff9223');
  g.fillStyle = gold;
  g.strokeStyle = '#35121b';
  g.lineWidth = 3;
  g.stroke(bolts);
  g.fill(bolts);

  const cloud = new Path2D('M29 95 C15 95 5 87 5 75 C5 67 9 59 17 56 C12 42 21 30 35 29 C38 17 49 11 62 15 C71 0 93 0 104 13 C115 8 132 15 135 29 C149 29 157 42 151 55 C164 62 165 78 155 88 C150 94 142 95 135 95 Z');
  g.save();
  g.translate(0, 2);
  g.fillStyle = '#5e1824';
  g.lineWidth = 5;
  g.stroke(cloud);
  g.fill(cloud);
  g.restore();
  const paper = g.createLinearGradient(0, 12, 0, 95);
  paper.addColorStop(0, '#ffffff');
  paper.addColorStop(0.7, '#fff9ec');
  paper.addColorStop(1, '#ffdfa4');
  g.fillStyle = paper;
  g.fill(cloud);
  g.strokeStyle = '#481522';
  g.lineWidth = 2.1;
  g.stroke(cloud);

  if (logo) {
    // Limites visiveis do WebP fornecido, com a proporcao original do logotipo.
    const w = 89, h = w * 718 / 1191;
    g.imageSmoothingQuality = 'high';
    g.drawImage(logo, 364, 181, 1191, 718, (WIDTH - w) / 2, 6.5, w, h);
  } else {
    g.textAlign = 'center';
    g.fillStyle = '#451320';
    g.font = `700 15px ${FONT}`;
    g.fillText('LEVELÉATE CON', WIDTH / 2, 35);
    g.font = `700 21px ${FONT}`;
    g.fillText('TAQUERITOS', WIDTH / 2, 56);
  }
  return canvas;
}

export function loadScoreArt() {
  if (!ready) {
    ready = new Promise(resolve => {
      const img = new Image();
      img.onload = () => { background = makeBackground(img); resolve(); };
      img.onerror = () => resolve();
      img.src = LOGO.href;
    });
  }
  return ready;
}

// Escolhe um espaco livre perto do impacto. Se o tabuleiro estiver cheio, usa um lado do lancador.
function position(p, targets, scale) {
  const hw = WIDTH * scale / 2 + 3, hh = HEIGHT * scale / 2 + 5;
  const x = Math.max(hw, Math.min(W - hw, p.x));
  const y = Math.max(hh, Math.min(DANGER_Y - hh, p.y));
  const candidates = [[x, p.y - hh - 7], [x, p.y + hh + 7], [p.x - hw - 8, y], [p.x + hw + 8, y]];
  for (const [cx, cy] of candidates) {
    if (cx < hw || cx > W - hw || cy < hh || cy > DANGER_Y - hh) continue;
    if (cx + hw > W - 108 && cy - hh < 45) continue; // contador de combo
    let clear = true;
    for (const v of targets.values()) {
      if (!v.gone && Math.abs(v.x - cx) < hw + CFG.CELL * 0.46 && Math.abs(v.y - cy) < hh + CFG.CELL * 0.46) {
        clear = false;
        break;
      }
    }
    if (clear) return [cx, cy];
  }
  return [p.x <= W / 2 ? hw : W - hw, FLOOR_Y - hh - 2];
}

export function drawScorePopup(ctx, p, total, targets, labelScale, reduced, chainLabel) {
  const scale = Math.min(labelScale, 1.15);
  if (p.scale !== scale) {
    p.center = position(p, targets, scale);
    p.scale = scale;
  }
  if (p.total !== total || p.lang !== lang) {
    p.total = total;
    p.lang = lang;
    p.number = formatNumber(total);
    p.caption = t('totalScore').toUpperCase();
    p.award = '+' + formatNumber(p.points);
    if (p.cores >= 2) p.award += `  ·  ${chainLabel || t('chain')} ×${p.cores}`;
  }
  background ||= makeBackground(null);
  const fade = Math.min(1, (SCORE_POPUP_LIFE - p.age) / 0.24);
  const lift = reduced ? 0 : Math.min(1, p.age / 0.28) * 3;
  ctx.save();
  ctx.globalAlpha *= Math.max(0, fade);
  ctx.translate(p.center[0], p.center[1] - lift);
  ctx.scale(scale, scale);
  ctx.translate(-WIDTH / 2, -HEIGHT / 2);
  ctx.drawImage(background, 0, 0, WIDTH, HEIGHT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#6f3038';
  ctx.font = `700 10px ${FONT}`;
  ctx.fillText(p.caption, WIDTH / 2, 67, 116);
  ctx.fillStyle = '#451320';
  ctx.font = `700 23px ${FONT}`;
  ctx.fillText(p.number, WIDTH / 2, 81.5, 115);

  ctx.font = `700 14px ${FONT}`;
  const w = Math.min(134, Math.max(48, 18 + ctx.measureText(p.award).width));
  const x = (WIDTH - w) / 2, y = 93, h = 17;
  ctx.beginPath();
  ctx.moveTo(x + 5, y); ctx.lineTo(x + w - 5, y); ctx.lineTo(x + w, y + h / 2);
  ctx.lineTo(x + w - 5, y + h); ctx.lineTo(x + 5, y + h); ctx.lineTo(x, y + h / 2); ctx.closePath();
  ctx.fillStyle = '#991b34';
  ctx.fill();
  ctx.strokeStyle = '#421121';
  ctx.lineWidth = 1.35;
  ctx.stroke();
  ctx.fillStyle = '#fff7d7';
  ctx.fillText(p.award, WIDTH / 2, y + h / 2 + 0.5, w - 12);
  ctx.restore();
}
