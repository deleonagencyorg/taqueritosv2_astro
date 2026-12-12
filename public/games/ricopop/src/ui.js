// Telas em DOM: HUD, titulo, fases, visuais, pausa, resultado, ranking e ajustes.
import { LANGS, formatNumber, t } from './i18n.js';
import { LEVELS } from './levels.js';
import { starsFor } from './sim/sim.js';
import { ARMOR, CHAPTERS, CHAPTER_SIZE, GEM, SKINS, chapterForLevel } from './render/palette.js';
import { Sprites, chapterPackUrl } from './render/sprites.js?v=taqueritos-empaques-1';
import { Logo } from './ui/logo.js?v=taqueritos-20261121-7';

export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SCREENS = ['title', 'levels', 'skins', 'pause', 'results', 'rank', 'settings'];
let current = 'title';

export function show(id) {
  current = id;
  for (const s of SCREENS) {
    const el = document.getElementById(`scr-${s}`);
    if (el) el.hidden = s !== id;
  }
}
export const screen = () => current;
export function hideAll() {
  current = null;
  for (const s of SCREENS) document.getElementById(`scr-${s}`).hidden = true;
}

export function toast(msg, ms = 1800) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

export function fillLangs() {
  for (const sel of $$('[data-lang-select]')) {
    sel.innerHTML = LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
  }
}

export function setLangSelects(code) {
  for (const sel of $$('[data-lang-select]')) sel.value = code;
}

// ---------- HUD ----------

let lastHud = {};
let arenaRect = null; // arena na tela (o voo das estrelas da vitoria nao sai dela por cima)
// fonte da HUD carregou depois da primeira medida: o nome da fase e medido de novo
document.fonts?.addEventListener?.('loadingdone', () => {
  const el = $('#hud-name');
  if (!el || !lastHud.level) return;
  delete el.dataset.fit;
  updateHud({ ...lastHud });
});

export function placeHud(hud) {
  const root = $('#hud');
  root.classList.toggle('landscape', hud.mode === 'landscape');
  const a = $('#hud-a'), b = $('#hud-b');
  // retrato: faixas de altura fixa; paisagem: cartoes que abracam o conteudo (sem painel meio vazio)
  // paisagem: os dois cartoes centrados na altura da arena
  // escala: a HUD e desenhada no tamanho de referencia e ampliada inteira (texto nitido, proporcoes iguais)
  const z = hud.scale || 1;
  if (hud.arena) arenaRect = hud.arena;
  root.style.setProperty('--hud-z', String(z));
  const put = (el, r, hug = false) => {
    const base = { left: `${r.x}px`, top: `${Math.round(r.y)}px`, width: `${Math.max(0, r.w / z)}px`, transform: z !== 1 ? `scale(${z})` : '', transformOrigin: '0 0' };
    // paisagem: cartao do tamanho do conteudo, alinhado ao topo da arena (estavel quando o conteudo muda)
    if (hug) Object.assign(el.style, base, { height: 'auto', maxHeight: `${Math.round(r.h / z)}px` });
    else Object.assign(el.style, base, { height: `${r.h / z}px`, maxHeight: '' });
  };
  if (hud.mode === 'portrait') {
    put(a, hud.top);
    put(b, hud.bottom);
    // barra estreita (celular pequeno ou tela baixa): placar e divisorias mais justos
    root.classList.toggle('narrow', hud.top.w / z < 352);
    root.style.setProperty('--scrim-top', `${Math.round(hud.bottom.y - 10 * z)}px`);
  } else {
    // cartoes da altura da arena: informacao em cima, acoes embaixo (na altura do lancador)
    put(a, hud.left);
    put(b, hud.right);
    // tela baixa (celular deitado): cartoes compactos (sem dica e sem legenda, controles menores)
    root.classList.toggle('tight', hud.left.h / z < 560);
  }
  if (hud.mode !== 'landscape') root.classList.remove('tight');
  else root.classList.remove('narrow');
  // trocou de orientacao: o nome da fase e o lugar do "recolher" dependem dela
  if (lastHud.level) updateHud({ ...lastHud });
}

export function buildPulseRing() {
  const svg = $('.pulse-ring');
  const n = 6, r = 21.4, cx = 24, cy = 24, gap = 0.2;
  let html = '';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2 + gap / 2;
    const a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2 - gap / 2;
    const x0 = cx + Math.cos(a0) * r, y0 = cy + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, y1 = cy + Math.sin(a1) * r;
    html += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" stroke-width="3.8" stroke-linecap="butt" fill="none" class="seg" />`;
  }
  // trilho escuro por baixo: os segmentos sao o proprio aro do orbe
  svg.innerHTML = `<circle class="trk" cx="${cx}" cy="${cy}" r="${r}"/>` + html;
}

const PULSE_LEVEL = 1 + Math.max(0, LEVELS.findIndex((L) => L.pulse && (L.pulse.enabled || L.pulse.charged)));

const CHAPTER = (level) => chapterForLevel(level - 1).key;
let aliveMax = 1;

function buildChapter(h) {
  const el = $('#hud-chapter');
  if (!el) return;
  const got = h.chapter.reduce((a, c) => a + c.stars, 0);
  const star = (on) => `<svg class="${on ? 'on' : ''}"><use href="#i-star-f"/></svg>`;
  const pips = h.chapter.map((c) => `<span class="pip${c.n === h.level ? ' now' : ''}${c.open ? '' : ' locked'}"><b>${c.n}</b><i>${star(c.stars > 0)}${star(c.stars > 1)}${star(c.stars > 2)}</i></span>`).join('');
  el.innerHTML = `<div class="ch-head"><small>${esc(t(CHAPTER(h.level)))}</small><span>${star(true)}<b class="ch-n">${got}</b>/15</span></div><div class="pips">${pips}</div>`;
  el.dataset.got = String(got);
}

/** Nome da fase sempre numa linha so: a letra diminui ate caber (corta com reticencias so no ultimo caso). */
function fitName(el, land) {
  el.style.fontSize = '';
  // HUD ainda escondida: mede de novo na proxima atualizacao
  if (el.clientWidth) el.dataset.fit = '1';
  else delete el.dataset.fit;
  // computador: ate duas linhas no tamanho fixo (o selo de 60 px ja reserva a altura; nada pula entre fases)
  if (land) return;
  for (const fs of [14, 13, 12, 11.5, 11, 10.5]) {
    el.style.fontSize = `${fs}px`;
    if (el.scrollWidth <= el.clientWidth + 0.5) return;
  }
}

export function updateHud(h) {
  const prev = lastHud;
  lastHud = h;
  const same = prev.level === h.level && prev.attempt === h.attempt;
  $('#hud-num').textContent = h.level;
  if (prev.level !== h.level) {
    const pack = chapterPackUrl(chapterForLevel(h.level - 1).gem);
    $('#hud').style.setProperty('--level-pack', `url("${pack}")`);
  }
  const nameEl = $('#hud-name');
  const name = t(`l${h.level}`);
  const land = $('#hud').classList.contains('landscape');
  // (de novo se a fonte carregou depois e o nome passou a vazar)
  const hudW = $('#hud-a').style.width;
  if (nameEl.textContent !== name || prev.w !== window.innerWidth || prev.hudW !== hudW || prev.land !== land || !nameEl.dataset.fit || (!land && nameEl.scrollWidth > nameEl.clientWidth + 0.5)) {
    nameEl.textContent = name;
    fitName(nameEl, land);
  }
  h.w = window.innerWidth;
  h.hudW = hudW;
  h.land = land;
  $('#hud-cap').textContent = t(CHAPTER(h.level));
  // dica da mecanica: fixa no cartao do computador; no celular aparece no cartao da rajada antes do primeiro disparo
  const hint = t(`h${h.level}`);
  const hintEl = $('#hud-hint');
  hintEl.querySelector('span').textContent = hint;
  hintEl.classList.toggle('empty', !hint);
  const vi = $('#volley-info');
  $('#vi-hint').textContent = hint;
  vi.classList.toggle('hinting', !!hint && !!h.fresh && h.volley === 0 && h.phase === 'READY');
  const alive = $('#hud-alive');
  // computador: fase limpa vira "Limpo!" (no celular o numero some e fica so o selo)
  alive.querySelector('b').textContent = h.alive === 0 && land ? t('allClear') : h.alive;
  // faixa do capitulo (computador): as cinco fases com as melhores estrelas de cada
  const chKey = h.chapter ? h.chapter.map((c) => `${c.n}${c.stars}${c.open ? 1 : 0}`).join() + h.level : '';
  if (chKey && chKey !== prev.chKey) buildChapter(h);
  h.chKey = chKey;
  // a faixa so entra se couber (dica longa + tela baixa: o cartao nunca transborda)
  if (land && (chKey !== prev.chKey || prev.w !== window.innerWidth || prev.land !== land || !prev.chFit)) {
    const pa = $('#hud-a'), pb2 = $('#hud-b');
    pa.classList.remove('no-ch');
    if (pa.scrollHeight > pa.clientHeight + 1) pa.classList.add('no-ch');
    pb2.classList.remove('no-lg');
    if (pb2.scrollHeight > pb2.clientHeight + 1) pb2.classList.add('no-lg');
    h.chFit = pa.clientHeight > 0;
  } else h.chFit = prev.chFit;
  // progresso da limpeza: anel em volta da gema (celular) e barra (computador)
  aliveMax = h.total || (same ? Math.max(aliveMax, h.alive) : Math.max(1, h.alive));
  const done = Math.max(0, Math.min(1, 1 - h.alive / aliveMax));
  alive.querySelector('.ring .fill').style.strokeDashoffset = String(106.8 * (1 - done));
  alive.querySelector('.bar i').style.width = `${(done * 100).toFixed(1)}%`;
  alive.classList.toggle('cleared', h.alive === 0);
  // reforcos: quantas linhas ainda vao cair por cima (some quando a fase nao tem ou ja entraram todas)
  const wv = $('#hud-waves');
  wv.hidden = !(h.wavesTotal > 0 && h.waves > 0);
  wv.querySelector('b').textContent = h.waves || 0;
  wv.title = t('wavesLeft', { n: h.waves || 0 });
  wv.setAttribute('aria-label', wv.title);
  if (prev.waves !== undefined && prev.waves !== h.waves && prev.level === h.level) bump(wv);
  $('#hud').classList.toggle('danger', h.threat === 2 && (h.phase === 'READY' || h.phase === 'VOLLEY'));
  if (prev.alive !== undefined && prev.alive !== h.alive && prev.level === h.level) bump(alive);
  const sc = $('#hud-score');
  rollScore(sc.querySelector('b'), prev.level === h.level && prev.attempt === h.attempt ? h.score : null, h.score);
  if (prev.score !== undefined && prev.score !== h.score && prev.level === h.level && prev.attempt === h.attempt) bump(sc);
  $('#hud-volley').textContent = `${t('volley')} ${Math.max(1, h.phase === 'READY' ? h.volley + 1 : h.volley)}`;
  $('#hud-par').textContent = t('par', { n: h.par });
  // recorde: linha sempre presente (sem recorde ainda: "—"); passou dele: so o selo (o recorde novo ja e o placar acima)
  const beaten = !!h.best && h.score > h.best;
  $('#hud-best b').textContent = h.best ? formatNumber(h.best) : '—';
  $('#hud-best').hidden = false;
  $('#hud-best').classList.toggle('beaten', beaten);
  sc.classList.toggle('long', formatNumber(h.score).length >= 7);
  // estrelas que ainda da para ganhar: apagam (caindo) quando a rajada passa da meta
  const vNow = Math.max(1, h.phase === 'READY' ? h.volley + 1 : h.volley);
  const st = starsFor(vNow, h.par);
  const sms = $$('#star-meter .sm');
  if (!same) $('#star-meter').classList.remove('collect');
  const prevSt = prev.level === h.level && prev.attempt === h.attempt ? prev.stars : 3;
  sms.forEach((el, i) => {
    el.classList.toggle('on', i < st);
    if (i < prevSt && i >= st) {
      el.classList.remove('lose');
      void el.getBoundingClientRect();
      el.classList.add('lose');
    }
  });
  h.stars = st;
  if (prev.par !== h.par || !prev.legend) {
    // mesma estrela facetada do medidor (nada de estrela de fonte ao lado das grandes)
    const row = (n, txt) => `<span class="lg" data-n="${n}"><i>${'<svg class="ls"><use href="#i-star-f"/></svg>'.repeat(n)}</i><b>${txt}</b></span>`;
    $('#star-legend').innerHTML = row(3, `≤ ${h.par}`) + row(2, `≤ ${h.par + 2}`) + row(1, `${h.par + 3}+`);
  }
  h.legend = true;
  // faixa em que a rajada atual esta acende; as que ja nao dao mais apagam riscadas
  for (const lg of $$('#star-legend .lg')) {
    const n = +lg.dataset.n;
    lg.classList.toggle('now', n === st);
    lg.classList.toggle('gone', n > st);
  }
  // Pulso
  const pb = $('#btn-pulse');
  // antes da fase 7 o Pulso aparece trancado (o lugar dele nao fica vazio e o jogador ja sabe que vem)
  pb.hidden = false;
  pb.classList.toggle('locked', !h.pulse.enabled);
  if (!h.pulse.enabled) {
    pb.disabled = true;
    pb.classList.remove('charged', 'armed');
    pb.querySelectorAll('.seg').forEach((s) => s.setAttribute('stroke', 'rgba(255,125,125,0.1)'));
    pb.querySelector('.pulse-label').textContent = t('level', { n: PULSE_LEVEL });
    pb.setAttribute('aria-pressed', 'false');
  } else {
    // o anel acende um segmento por faisca que chega (e nao tudo de uma vez quando a simulacao conta)
    const target = h.pulse.charged ? 6 : h.pulse.progress;
    const same = prev.level === h.level && prev.attempt === h.attempt;
    if (!same) pulse.full = h.pulse.charged; // comeco de fase: sem "pronto!" de novo
    if (!same || target < pulse.shown) pulse.shown = target;
    else if (target > pulse.shown && h.phase === 'READY') pulse.shown = target; // rajada acabou: o que faltou chegar acende
    paintPulse();
    pb.classList.toggle('armed', h.pulse.armed);
    pb.disabled = !h.pulse.charged || h.phase !== 'READY';
    pb.setAttribute('aria-pressed', String(h.pulse.armed));
    pb.querySelector('.pulse-label').textContent = h.pulse.armed ? t('armed') : t('pulse');
  }
  const sp = $('#btn-speed');
  sp.setAttribute('aria-pressed', String(h.speed === 2));
  sp.classList.toggle('auto', h.auto);
  $('#speed-label').textContent = `${h.speed}×`;
  // no desktop o lugar do "recolher" fica reservado (nada pula); no retrato ele troca de lugar com o cartao da rajada
  const end = $('#btn-end');
  end.hidden = !land && !h.canEnd;
  end.classList.toggle('idle', land && !h.canEnd);
  end.disabled = !h.canEnd;
  end.tabIndex = h.canEnd ? 0 : -1;
  $('#volley-info').hidden = h.canEnd && !land;
}

// ---------- anel do Pulso ----------
const pulse = { shown: 0, sync: 0, full: false };
function pulseTarget() {
  const p = lastHud.pulse;
  return p ? (p.charged ? 6 : p.progress) : 0;
}
function paintPulse() {
  const h = lastHud;
  if (!h.pulse || !h.pulse.enabled) return;
  const pb = $('#btn-pulse');
  const shown = Math.min(pulse.shown, pulseTarget());
  const full = h.pulse.charged && shown >= 6;
  pb.querySelectorAll('.seg').forEach((s, i) => s.setAttribute('stroke', i < shown ? (full ? '#fff1ed' : '#ff6b75') : 'rgba(255,125,125,0.14)'));
  pb.classList.toggle('charged', full && !h.pulse.armed);
  if (full && !pulse.full) {
    pb.classList.remove('ready-pop');
    void pb.offsetWidth;
    pb.classList.add('ready-pop');
  }
  pulse.full = full;
}
/** Uma faisca de carga chegou no botao: acende mais um segmento. */
export function pulseOrbLanded() {
  if (pulse.shown < pulseTarget()) {
    pulse.shown++;
    paintPulse();
  }
}

// pontos do HUD contam rolando ate o valor novo
let rollFrom = 0, rollTo = 0, rollT0 = 0, rollRaf = 0;
function rollScore(el, to, target) {
  if (to === null) {
    rollFrom = rollTo = target;
    el.textContent = formatNumber(target);
    return;
  }
  if (target === rollTo) return;
  const now = performance.now();
  const cur = rollFrom + (rollTo - rollFrom) * Math.min(1, (now - rollT0) / 450);
  rollFrom = cur;
  rollTo = target;
  rollT0 = now;
  cancelAnimationFrame(rollRaf);
  const tick = (t) => {
    const f = Math.min(1, (t - rollT0) / 450);
    el.textContent = formatNumber(rollFrom + (rollTo - rollFrom) * (1 - Math.pow(1 - f, 3)));
    if (f < 1) rollRaf = requestAnimationFrame(tick);
  };
  rollRaf = requestAnimationFrame(tick);
}

function bump(el) {
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}

// ---------- titulo ----------

export function updateTitle(progress) {
  const next = nextLevelIndex(progress);
  const anyClear = Object.values(progress.data.levels).some((l) => l.clears > 0);
  $('#play-label').textContent = anyClear ? t('continueLevel', { n: next + 1 }) : t('play');
  $('#title-stars').textContent = `${progress.totalStars}/${LEVELS.length * 3}`;
  $('#title-score').textContent = formatNumber(progress.totalScore);
}

/** Primeira fase liberada ainda nao vencida (ou a ultima). */
export function nextLevelIndex(progress) {
  for (let i = 0; i < progress.data.unlocked; i++) {
    const r = progress.data.levels[LEVELS[i].id];
    if (!r || !r.clears) return i;
  }
  return Math.min(progress.data.unlocked, LEVELS.length) - 1;
}

// ---------- fases ----------

// Cada fase usa o empaque do capitulo. O cadeado e as estrelas indicam o progresso.
let tileSprites = null;
function tileSprite(kind, px) {
  if (!tileSprites || tileSprites.S !== Math.round(px)) {
    tileSprites = new Sprites();
    tileSprites.setSize(px);
  }
  if (kind === 'armor') return tileSprites.armor(10);
  return tileSprites.gem(kind);
}

export function renderLevels(progress, onPick) {
  const grid = $('#level-grid');
  const cur = nextLevelIndex(progress);
  const curCh = Math.floor(cur / CHAPTER_SIZE);
  grid.innerHTML = '';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let curTile = null;
  LEVELS.forEach((L, i) => {
    // cabecalho de cada capitulo: numero, nome e estrelas dele (5 fases = 15 estrelas)
    if (i % CHAPTER_SIZE === 0) {
      const ch = chapterForLevel(i);
      const n = Math.floor(i / CHAPTER_SIZE);
      const lv = LEVELS.slice(i, i + CHAPTER_SIZE);
      const got = lv.reduce((a, l) => a + (progress.data.levels[l.id]?.stars || 0), 0);
      const shut = i >= progress.data.unlocked;
      const col = ch.gem === 'armor' ? ARMOR.gems[2].glow : GEM[ch.gem].glow;
      const h = document.createElement('h3');
      h.className = `ch-title${shut ? ' locked' : ''}`;
      h.style.setProperty('--ch', col);
      h.style.setProperty('--i', Math.max(0, Math.min(14, i - (curCh - 1) * CHAPTER_SIZE)));
      h.innerHTML = `<span><small>${esc(t('chapter'))} ${n + 1}</small>${esc(t(ch.key))}</span>${shut ? '<svg class="lock"><use href="#i-lock"/></svg>' : `<em><svg><use href="#i-star"/></svg>${got}/${lv.length * 3}</em>`}`;
      grid.appendChild(h);
    }
    const r = progress.data.levels[L.id];
    const locked = i >= progress.data.unlocked;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `lvl${locked ? ' locked' : ''}${i === cur && !locked ? ' current' : ''}${r && r.stars === 3 ? ' perfect' : ''}`;
    b.style.setProperty('--i', Math.max(0, Math.min(14, i - (curCh - 1) * CHAPTER_SIZE)));
    const stars = r ? r.stars : 0;
    const kind = chapterForLevel(i).gem;
    const c = document.createElement('canvas');
    b.appendChild(c);
    if (i === cur && !locked) {
      b.insertAdjacentHTML('beforeend', '<span class="play-badge" aria-hidden="true"><svg><use href="#i-play"/></svg></span>');
      curTile = b;
    }
    b.insertAdjacentHTML('beforeend', `<b>${i + 1}</b>${locked ? '<svg class="lock"><use href="#i-lock"/></svg>' : `<span class="stars">${[1, 2, 3].map((k) => `<svg class="${k <= stars ? 'on' : ''}"><use href="#i-star"/></svg>`).join('')}</span>`}`);
    b.setAttribute('aria-label', `${t('level', { n: i + 1 })}: ${t(`l${i + 1}`)}${locked ? ` (${t('locked')})` : ''}`);
    b.disabled = locked;
    if (locked) b.dataset.lockedLevel = '1';
    b.addEventListener('click', () => onPick(i));
    grid.appendChild(b);
    requestAnimationFrame(() => {
      const w = b.clientWidth || 100;
      c.width = Math.round(w * dpr);
      c.height = Math.round(w * dpr);
      const g = c.getContext('2d');
      const spr = tileSprite(kind, w * dpr / 1.08);
      const box = spr.width;
      g.drawImage(spr, (c.width - box) / 2, (c.height - box) / 2);
    });
  });
  $('#levels-stars').textContent = `${progress.totalStars}/${LEVELS.length * 3}`;
  // abre no capitulo da proxima fase (com 50 fases a lista rola)
  if (curTile) requestAnimationFrame(() => curTile.scrollIntoView({ block: 'center', behavior: 'auto' }));
}

// ---------- visuais ----------

export function renderSkins(progress, { onEquip, onAd, adAvailable, drawPreview }) {
  const grid = $('#skin-grid');
  grid.innerHTML = '';
  const stars = progress.totalStars;
  const nextLocked = SKINS.find((x) => !progress.data.skins.includes(x.id));
  for (const s of SKINS) {
    const owned = progress.data.skins.includes(s.id);
    const on = progress.data.skin === s.id;
    const el = document.createElement('div');
    const fresh = owned && !(progress.data.seenSkins || []).includes(s.id);
    el.className = `skin${on ? ' on' : ''}${fresh ? ' fresh' : ''}`;
    if (fresh) el.insertAdjacentHTML('beforeend', `<span class="new-badge">${esc(t('newBadge'))}</span>`);
    const c = document.createElement('canvas');
    c.dataset.skin = s.id;
    c.dataset.unlocked = owned || stars >= s.stars ? '1' : '0';
    el.appendChild(c);
    const name = document.createElement('b');
    name.textContent = t(`skin_${s.id}`);
    el.appendChild(name);
    const info = document.createElement('small');
    info.textContent = owned ? (on ? t('skinEquipped') : t('skinOwned')) : t('skinUnlock', { n: s.stars });
    el.appendChild(info);
    if (on) {
      const p = document.createElement('span');
      p.className = 'in-use';
      p.innerHTML = `<svg><use href="#i-check"/></svg><span>${esc(t('skinEquipped'))}</span>`;
      el.appendChild(p);
      info.remove();
    } else if (owned) {
      const b = document.createElement('button');
      b.className = 'btn small';
      b.type = 'button';
      b.innerHTML = `<svg><use href="#i-check"/></svg><span>${esc(t('skinEquip'))}</span>`;
      b.addEventListener('click', () => onEquip(s.id));
      el.appendChild(b);
    } else if (!owned) {
      el.classList.add('locked');
      el.insertAdjacentHTML('afterbegin', '<svg class="lock-badge"><use href="#i-lock"/></svg>');
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.innerHTML = `<i style="width:${Math.min(100, (stars / s.stars) * 100).toFixed(0)}%"></i>`;
      const row = document.createElement('div');
      row.className = 'bar-row';
      row.appendChild(bar);
      row.insertAdjacentHTML('beforeend', `<span>${Math.min(stars, s.stars)}/${s.stars}★</span>`);
      el.appendChild(row);
      if (adAvailable && nextLocked && nextLocked.id === s.id) {
        const b = document.createElement('button');
        b.className = 'btn small ad';
        b.type = 'button';
        b.innerHTML = `<span class="chip"><svg><use href="#i-play"/></svg>${esc(t('ad'))}</span><span>${esc(t('skinAd'))}</span>`;
        b.addEventListener('click', () => onAd(s.id, b));
        el.appendChild(b);
      }
    }
    grid.appendChild(el);
    requestAnimationFrame(() => drawPreview(c, s, owned || stars >= s.stars, 0.55));
  }
  $('#skins-stars').textContent = `${stars}/${LEVELS.length * 3}`;
  progress.markSkinsSeen();
}

// ---------- resultado ----------

let ricoDrawer = null, ballPreview = null, resultLogo = null;
export function setRicoDrawer(fn) { ricoDrawer = fn; drawRotRico(); }

/** Rico no aviso de virar o celular (olhando para cima, para o celular girando). */
export function drawRotRico() {
  const c = $('#rot-rico');
  if (!c || !ricoDrawer) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = 120, h = 66;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const gl = g.createRadialGradient(w / 2, h - 16, 4, w / 2, h - 16, 56);
  gl.addColorStop(0, 'rgba(127,233,255,0.3)');
  gl.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gl;
  g.fillRect(0, 0, w, h);
  ricoDrawer(g, w / 2, h - 4, 1, { ang: 5200, look: [0.7, -0.4], nextBlink: 1e9, rim: '#8fa0ff' });
}
export function setBallPreview(fn) { ballPreview = fn; }

export function resizeResultLogo() {
  if (!$('#scr-results').hidden && !$('#res-logo').hidden) resultLogo?.resize();
}

/** Rico espiando por cima do cartao (desenhado uma vez, na densidade da tela). */
function drawResRico(won) {
  const c = $('#res-rico');
  if (!c || !ricoDrawer) return;
  const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-z')) || 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5) * z;
  const w = 132, h = 72;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  // brilho atras (destaca a cupula escura no fundo escuro)
  const gl = g.createRadialGradient(w / 2, h - 14, 4, w / 2, h - 14, 56);
  gl.addColorStop(0, won ? 'rgba(255,214,120,0.35)' : 'rgba(150,140,255,0.25)');
  gl.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gl;
  g.fillRect(0, 0, w, h);
  ricoDrawer(g, w / 2, h - 3, 1.12, { ang: won ? 7400 : 9800, happy: won, sad: !won, look: won ? [0, 0] : [0, 0.6], nextBlink: 1e9, rim: '#8fa0ff' });
}

export function showResults(res, { onStar, onCount, still, onEquipSkin }) {
  const won = res.won;
  $('#scr-results').classList.toggle('victory', won);
  document.querySelector('#scr-results .card').classList.toggle('lost', !won);
  $('#res-rico').hidden = won;
  const logoCanvas = $('#res-logo');
  logoCanvas.hidden = !won;
  if (won) resultLogo ||= new Logo(logoCanvas);
  else {
    resultLogo?.stop();
    drawResRico(false);
  }
  // "Perfeito!" so aparece quando a terceira estrela bate
  const title = $('#res-title');
  title.classList.remove('pop');
  document.querySelectorAll('#scr-results .perfect-stamp').forEach((x) => x.remove());
  // vitoria: o titulo e o nome da fase (as estrelas e o placar ja dizem que passou)
  title.textContent = won ? t(`l${res.index + 1}`) : t('lost');
  $('#res-sub').textContent = won ? `${t('level', { n: res.index + 1 })} · ${t(CHAPTER(res.index + 1))}` : t('lostSub');
  $('#res-stars').hidden = !won;
  const stars = $$('#res-stars .star');
  stars.forEach((s) => s.classList.remove('on'));
  $('#res-volleys').textContent = res.volleys;
  $('#res-combo').textContent = res.combo;
  // na derrota, o terceiro quadro mostra quantos cristais faltaram (a meta nao importa mais)
  $('#res-par-label').textContent = won ? t('parLabel') : t('leftLabel');
  $('#res-par').textContent = won ? (res.par ? `${res.par}` : '-') : `${res.alive}`;
  const best = $('#res-best');
  const ribbon = won && res.newBest && !res.firstClear;
  best.classList.toggle('ribbon', ribbon);
  if (ribbon) best.innerHTML = `<svg><use href="#i-trophy"/></svg>${esc(t('newBest'))}`;
  else best.textContent = won && res.oldBest ? `${t('best')} ${formatNumber(Math.max(res.oldBest, res.score))}` : '';
  // barra do proximo visual
  const sk = $('#res-skin');
  const ns = won && !(res.newSkins && res.newSkins.length) ? res.nextSkin : null;
  sk.hidden = !ns;
  if (ns) {
    sk.querySelector('.nm').textContent = t(`skin_${ns.id}`);
    const num = sk.querySelector('b');
    const from = ns.before ?? ns.have;
    num.textContent = `${from}/${ns.need}★`;
    // o numero sobe junto com a barra (600 ms)
    for (let k = 1; k <= ns.have - from; k++) setTimeout(() => { num.textContent = `${from + k}/${ns.need}★`; }, 900 + (600 * k) / (ns.have - from));
    const bar = sk.querySelector('.bar i');
    bar.style.transition = 'none';
    bar.style.width = `${Math.min(100, ((ns.before ?? ns.have) / ns.need) * 100)}%`;
    setTimeout(() => { bar.style.transition = ''; bar.style.width = `${Math.min(100, (ns.have / ns.need) * 100)}%`; }, 900);
  }
  $('#btn-next').hidden = !won;
  // derrota: "Mais uma chance" (anuncio) e o botao principal quando existe; "Tentar de novo" fica secundario
  const cont = !won && !!res.canRescue && !!res.adAvailable;
  $('#btn-continue').hidden = !cont;
  $('#btn-continue').disabled = false;
  $('#btn-continue .chip').hidden = !!res.premium;
  $('#btn-retry').classList.toggle('primary', !won && !cont);
  $('#btn-retry').classList.toggle('big', !won && !cont);
  $('#btn-retry').querySelector('span').textContent = won ? t('retry') : t('retryFree');
  const unlock = $('#res-unlock');
  unlock.hidden = !(res.newSkins && res.newSkins.length);
  if (!unlock.hidden) {
    // visual novo: nome, bolinha na cor dele e botao para usar ja
    const id = res.newSkins[res.newSkins.length - 1];
    // legenda pequena em cima, nomes juntos embaixo (nunca um nome sozinho na segunda linha)
    const names = res.newSkins.map((x) => `<b>${esc(t(`skin_${x}`))}</b>`).join('<i> · </i>');
    // a bola de verdade de cada visual novo, no mesmo tamanho
    const balls = res.newSkins.map((x) => `<canvas class="ball" data-skin="${esc(x)}" width="44" height="44"></canvas>`).join('');
    unlock.innerHTML = `<span class="balls">${balls}</span><span class="txt"><small>${esc(t(res.newSkins.length > 1 ? 'skinNewMany' : 'skinNew'))}</small><span class="names">${names}</span></span>`;
    for (const cv of unlock.querySelectorAll('canvas.ball')) ballPreview?.(cv, cv.dataset.skin);
    if (onEquipSkin) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small use';
      b.textContent = t('skinEquip');
      b.addEventListener('click', () => {
        onEquipSkin(id);
        b.textContent = t('skinEquipped');
        b.disabled = true;
      });
      unlock.appendChild(b);
    }
  }
  $('#res-rank').hidden = true;
  $('#res-note').hidden = true;
  show('results');
  $('#scr-results').scrollTop = 0;
  if (won) resultLogo.start();
  // estrelas uma a uma, batendo no lugar com faiscas
  // cada estrela voa do ponto da vitoria ate o lugar dela; as faiscas saem quando ela bate (165 ms depois)
  const reducedUi = document.documentElement.classList.contains('reduced');
  if (won && res.from && !reducedUi) for (let i = 0; i < res.stars; i++) setTimeout(() => {
    if (still && !still()) return;
    flyStar(res.from, stars[i]);
  }, 60 + i * 300);
  if (won) for (let i = 0; i < res.stars; i++) setTimeout(() => {
    if (still && !still()) return;
    stars[i].classList.add('on');
    setTimeout(() => {
      if (still && !still()) return;
      starBurst(stars[i]);
      onStar?.(i);
      if (i === 2) {
        // 3 estrelas: um carimbo "Perfeito!" bate no canto (o titulo nao muda)
        const st = document.createElement('span');
        st.className = 'perfect-stamp';
        st.innerHTML = `<svg><use href="#i-tip"/></svg>${esc(t('perfect'))}<svg><use href="#i-tip"/></svg>`;
        $('#res-stars').appendChild(st);
        confetti(46, document.getElementById('scr-results'));
        starConfetti($('#res-stars'));
      }
    }, 165);
  }, (res.from && !reducedUi ? 320 : 260) + i * 300);
  // pontos subindo
  const el = $('#res-score');
  const target = won ? res.score : res.score;
  const t0 = performance.now();
  const dur = 650;
  const tick = (now) => {
    const f = Math.min(1, (now - t0) / dur);
    el.textContent = formatNumber(target * (1 - Math.pow(1 - f, 3)));
    if (f < 1) requestAnimationFrame(tick);
    else onCount?.();
  };
  requestAnimationFrame(tick);
}

/** Estrela voando em arco da arena ate o lugar dela no cartao (chega quando a estrela do cartao entra). */
function flyStar(from, slot) {
  const r = slot.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('class', 'fly-star');
  el.innerHTML = '<use href="#i-star-f"/>';
  document.body.appendChild(el);
  // arco por baixo e pelo lado (nao passa por cima do titulo do cartao)
  const side = from.x < tx ? -1 : 1;
  const mx = tx + side * 140, my = Math.max(from.y, ty) + 40;
  const frames = [];
  for (let k = 0; k <= 10; k++) {
    const t = k / 10, u = 1 - t;
    const x = u * u * from.x + 2 * u * t * mx + t * t * tx, y = u * u * from.y + 2 * u * t * my + t * t * ty;
    frames.push({ transform: `translate(${x}px, ${y}px) scale(${0.6 + t * 0.7}) rotate(${t * 220}deg)`, opacity: t > 0.92 ? 0 : 1 });
  }
  el.style.left = '0';
  el.style.top = '0';
  const a = el.animate(frames, { duration: 420, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' });
  a.onfinish = () => el.remove();
}

/** Vitoria comecou: o medidor vira encaixes vazios (cada estrela que chega acende o seu). */
export function hudStarsCollect() {
  $('#star-meter').classList.add('collect');
  for (const sm of $$('#star-meter .sm')) sm.classList.remove('got');
}

/**
 * Vitoria: estrela sai do ultimo cristal (x, y na tela) e pousa no medidor de estrelas da HUD.
 * Quem marca o tempo e o jogo (p de 0 a 1 a cada quadro); i = -1 limpa as que estavam no ar.
 */
const flights = new Map();
export function hudStarFly(i, x, y, p, onLand) {
  if (i < 0) {
    for (const f of flights.values()) f.el.remove();
    flights.clear();
    return;
  }
  const sm = $$('#star-meter .sm')[i];
  let f = flights.get(i);
  if (!f) {
    if (!sm || !sm.getClientRects().length) { if (p >= 1) onLand?.(i); return; }
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('class', 'fly-star hud');
    el.innerHTML = '<use href="#i-star-f"/>';
    el.style.left = '0';
    el.style.top = '0';
    document.body.appendChild(el);
    f = { el, trail: 0 };
    flights.set(i, f);
  }
  const r = sm.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  // arco proporcional a arena e sempre 16 px abaixo do topo dela (janela baixa: a estrela nao sai da tela)
  const lift = arenaRect ? Math.min(120, arenaRect.h * 0.18) : 120;
  const mx = (x + tx) / 2 + (i - 1) * 50, my = Math.max(arenaRect ? arenaRect.y + 16 : -1e9, Math.min(y, ty) - lift);
  const t = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2, u = 1 - t;
  const px = u * u * x + 2 * u * t * mx + t * t * tx, py = u * u * y + 2 * u * t * my + t * t * ty;
  // sai grande (48 px) e encolhe ate o tamanho do lugar dela no medidor
  const end = r.width / 34;
  f.el.style.transform = `translate(${px}px, ${py}px) scale(${1.4 * u + end * t}) rotate(${u * 260}deg)`;
  // rastro de brilhos
  if (p < 0.94 && p - f.trail > 0.05 && !document.documentElement.classList.contains('reduced')) {
    f.trail = p;
    const s = document.createElement('i');
    s.className = 'star-trail';
    s.style.left = `${px + (Math.random() - 0.5) * 10}px`;
    s.style.top = `${py + (Math.random() - 0.5) * 10}px`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 520);
  }
  if (p >= 1) {
    f.el.remove();
    flights.delete(i);
    sm.classList.remove('land');
    void sm.getBoundingClientRect();
    sm.classList.add('land', 'got');
    starBurst(sm, 6, 'mini');
    // faixa do capitulo (computador): a estrela nova acende no quadradinho da fase e o total sobe
    const pip = $$('#hud-chapter .pip.now i svg')[i];
    if (pip && !pip.classList.contains('on')) {
      pip.classList.add('on');
      const ch = $('#hud-chapter');
      const n = ch.querySelector('.ch-n');
      ch.dataset.got = String(+ch.dataset.got + 1);
      if (n) {
        n.textContent = ch.dataset.got;
        n.classList.remove('bump');
        void n.offsetWidth;
        n.classList.add('bump');
      }
    }
    const meter = sm.parentElement;
    meter.classList.remove('bump');
    void meter.offsetWidth;
    meter.classList.add('bump');
    onLand?.(i);
  }
}

function starBurst(star, n = 8, kind = '') {
  if (document.documentElement.classList.contains('reduced')) return;
  const box = star.parentElement;
  const b = document.createElement('span');
  b.className = `star-burst ${kind}`;
  // svg nao tem offsetLeft: mede pela caixa na tela
  const r = star.getBoundingClientRect(), rb = box.getBoundingClientRect();
  b.style.left = `${r.left - rb.left + r.width / 2}px`;
  b.style.top = `${r.top - rb.top + r.height / 2}px`;
  for (let k = 0; k < n; k++) {
    const i = document.createElement('i');
    i.style.setProperty('--a', `${(k * 360) / n + 22}deg`);
    b.appendChild(i);
  }
  box.appendChild(b);
  setTimeout(() => b.remove(), 700);
}

/** Estouro de confete saindo de tras das estrelas (na frente do cartao, atras dos botoes). */
function starConfetti(box) {
  if (document.documentElement.classList.contains('reduced')) return;
  const b = document.createElement('span');
  b.className = 'star-confetti';
  const cols = ['#2fd8ff', '#2ff0a8', '#a274ff', '#ff6f61', '#ff5fae', '#ffc14d', '#ffffff'];
  for (let k = 0; k < 26; k++) {
    const i = document.createElement('i');
    // para os lados, subindo pouco (nao passa por cima do titulo)
    const side = k % 2 ? 1 : -1;
    const v = 80 + Math.random() * 90;
    i.style.background = cols[k % cols.length];
    i.style.setProperty('--x', `${(side * v * (0.7 + Math.random() * 0.6)).toFixed(0)}px`);
    i.style.setProperty('--y', `${(-10 - Math.random() * 30).toFixed(0)}px`);
    i.style.setProperty('--r', `${((Math.random() - 0.5) * 720).toFixed(0)}deg`);
    i.style.setProperty('--w', `${(Math.random() * 0.12).toFixed(2)}s`);
    b.appendChild(i);
  }
  box.appendChild(b);
  setTimeout(() => b.remove(), 1600);
}

/** Confete de losangos de cristal (3 estrelas, final da campanha). Dentro de uma tela, cai atras do cartao. */
export function confetti(n = 46, parent = document.body) {
  if (document.documentElement.classList.contains('reduced')) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const cols = ['#2fd8ff', '#2ff0a8', '#a274ff', '#ff6f61', '#ff5fae', '#ffc14d', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.style.left = `${Math.random() * 100}%`;
    el.style.background = cols[i % cols.length];
    el.style.setProperty('--d', `${1.6 + Math.random() * 1.4}s`);
    el.style.setProperty('--w', `${Math.random() * 0.5}s`);
    el.style.setProperty('--x', `${(Math.random() - 0.5) * 160}px`);
    el.style.setProperty('--r', `${(Math.random() - 0.5) * 900}deg`);
    el.style.transform = `scale(${0.6 + Math.random() * 0.9})`;
    box.appendChild(el);
  }
  if (parent === document.body) document.body.appendChild(box);
  else {
    box.classList.add('behind');
    parent.insertBefore(box, parent.firstChild);
  }
  setTimeout(() => box.remove(), 3600);
}

export function setRankChip(text, muted = false) {
  const chip = $('#res-rank');
  const note = $('#res-note');
  // aviso (offline, enviando) vira uma linha pequena embaixo; a posicao no ranking vira o selo
  if (muted) {
    chip.hidden = true;
    note.hidden = !text;
    note.textContent = text || '';
    return;
  }
  note.hidden = true;
  chip.hidden = !text;
  chip.querySelector('span').textContent = text || '';
}

// ---------- ranking ----------

export function renderBoard(board, { period }) {
  const list = $('#rank-list');
  const you = $('#rank-you');
  you.hidden = true;
  if (!board) {
    list.innerHTML = `<li class="rank-empty">${esc(t('rankOffline'))}</li>`;
    return;
  }
  const rows = board.entries || [];
  if (!rows.length) {
    list.innerHTML = `<li class="rank-empty">${esc(t('rankEmpty'))}</li>`;
    return;
  }
  let meIndex = -1;
  list.innerHTML = rows.map((r, i) => {
    if (r.me && meIndex < 0) meIndex = i;
    return `<li class="rank-row${r.me ? ' me' : ''}" style="--i:${Math.min(i, 14)}"><span class="pos">${r.rank}</span><span class="name">${esc(r.name)}</span><span class="score">${formatNumber(r.score)}</span></li>`;
  }).join('');
  const label = period === 'day' ? 'yourRank' : period === 'month' ? 'yourRankMonth' : 'yourRankAll';
  if (meIndex >= 0) {
    you.textContent = t(label, { n: rows[meIndex].rank });
    you.hidden = false;
    const el = list.children[meIndex];
    setTimeout(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 300);
  } else if (board.me) {
    you.textContent = `${t(label, { n: board.me.rank })} · ${formatNumber(board.me.score)}`;
    you.hidden = false;
  }
}

export function skeletonBoard() {
  $('#rank-list').innerHTML = Array.from({ length: 6 }, () => '<li class="rank-row skeleton"></li>').join('');
  $('#rank-you').hidden = true;
}
