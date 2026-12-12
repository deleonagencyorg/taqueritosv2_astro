// Ricopop: ponto de entrada. Liga simulacao, apresentacao, som, telas, salvamento, portal, anuncios e ranking.
import { Game } from './game.js?v=taqueritos-puntos-1';
import { View } from './render/view.js?v=taqueritos-puntos-1';
import { loadScoreArt } from './render/score-popup.js';
import { loadPacks } from './render/sprites.js?v=taqueritos-empaques-1';
import { Sound } from './audio/sound.js';
import { Store } from './storage.js';
import { Progress } from './save.js';
import { platform } from './platform.js';
import { bindInput } from './input.js';
import { applyTexts, lang, setLang, t, formatNumber } from './i18n.js';
import { LEVELS } from './levels.js';
import { SKINS, prismHex, skinById, themeForLevel } from './render/palette.js';
import { Logo } from './ui/logo.js?v=taqueritos-20261121-7';
import { Post } from './render/post.js';
import { explosionAtlas } from './render/flipbook.js';
import { createRanking, cleanNickname } from './ranking.js';
import { fullscreen } from './fullscreen.js';
import { viewportSize } from './viewport.js';
import { PHASE, Sim } from './sim/sim.js';
import * as ui from './ui.js?v=taqueritos-empaques-1';
import { applyRedTheme, MENU_SCENERY } from './render/red-theme.js?v=taqueritos-empaques-1';

applyRedTheme();

const params = new URLSearchParams(location.search);
// SDK de anuncio travado nao pode prender o jogador: depois do prazo, segue sem anuncio
const withTimeout = (p, ms) => Promise.race([Promise.resolve(p), new Promise((res) => setTimeout(() => res(false), ms))]);
// Native ads own their load/display deadlines; waiting on the end card must not lose an earned reward.
const requestAd = (kind, ms) => platform.name === 'admob' ? platform[kind]() : withTimeout(platform[kind](), ms);
const CONFIG = window.RICOPOP_CONFIG || {};
const premium = () => platform.name === 'admob' && window.RICOPOP_PREMIUM?.owned === true;

// barra da tela de carregamento (o HTML ja mostra o carregador antes de qualquer script)
const loader = {
  set(p) {
    const f = document.getElementById('ld-fill');
    if (f) f.style.width = `${Math.round(Math.min(1, p) * 100)}%`;
    document.getElementById('loader')?.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  },
  done() {
    const el = document.getElementById('loader');
    if (!el) return;
    this.set(1);
    setTimeout(() => { el.classList.add('done'); setTimeout(() => el.remove(), 400); }, 150);
  },
};

async function boot() {
  loader.set(0.1);
  await platform.init();
  loader.set(0.2);
  const store = new Store('ricopop', platform.storage || (platform.name === 'crazygames' ? platform._sdk.data : null));
  const progress = new Progress(store);
  const settings = { music: 0.55, sfx: 0.85, voice: 0.9, reduced: false, haptics: true, post: true, ...store.get('settings', {}) };
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && store.get('settings', null) === null) settings.reduced = true;

  const sound = new Sound('./assets/');
  await sound.loadManifest();
  sound.vol = { music: settings.music, sfx: settings.sfx, voice: settings.voice };
  sound.setLang(lang);
  loader.set(0.3);
  // fontes e sons baixados durante o carregamento (no maximo 8 s: depois segue e baixa na hora)
  await withTimeout(Promise.all([
    document.fonts?.ready,
    sound.prefetch((d, n) => loader.set(0.3 + 0.65 * (d / n))),
  ]), 8000);

  const canvas = document.getElementById('game');
  const view = new View(canvas);
  view.setSkin(progress.data.skin);
  view.symbols = !!settings.symbols;
  view.reduced = settings.reduced;
  document.documentElement.classList.toggle('reduced', settings.reduced);

  const ranking = createRanking({ gameId: 'ricopop' });
  view.chainLabel = t('chain');
  view.bankLabel = t('bank');
  view.pulseLabel = t('pulseArmed');
  view.lastRowLabel = t('lastRow');
  view.rowsLabel = (n) => t(n === 1 ? 'rowOne' : 'rowMany', { n });
  const hud = document.getElementById('hud');
  let inLevel = false;
  let paused = false;
  let lastAdAt = performance.now();
  let levelsSinceAd = 0;
  let adBusy = false;
  let initialAdRequested = false;
  let lastResult = null;

  // ---------- jogo ----------
  const game = new Game({
    view,
    sound,
    hooks: {
      onHud: (h) => {
        const rec = progress.level(LEVELS[h.level - 1].id);
        // "fresh": fase ainda nao vencida (o celular mostra a dica da mecanica antes do primeiro disparo)
        // capitulo da fase (5 fases): melhores estrelas de cada uma, para a faixa do cartao do computador
        const c0 = Math.floor((h.level - 1) / 5) * 5;
        const chapter = LEVELS.slice(c0, c0 + 5).map((L, i) => ({ n: c0 + i + 1, stars: progress.level(L.id)?.stars || 0, open: c0 + i < progress.data.unlocked }));
        ui.updateHud({ ...h, best: rec?.best || 0, fresh: !(rec?.clears > 0), chapter });
        hudLogo.resize();
      },
      onWin: (r) => onWin(r),
      onLose: (r) => onLose(r),
      onHappy: () => platform.happytime(),
      onSpeed: (s) => { settings.speed = s; saveSettings(); },
    },
  });
  game.haptics = settings.haptics;
  game.reduced = settings.reduced;
  // faiscas de carga voam ate o botao do Pulso
  view.pulseTarget = () => {
    const b = document.getElementById('btn-pulse');
    const r = b.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  view.onOrb = () => {
    const b = document.getElementById('btn-pulse');
    b.classList.remove('orb-hit');
    void b.offsetWidth;
    b.classList.add('orb-hit');
    ui.pulseOrbLanded();
    sound.play('hit_glass', { rate: 2.2, vol: 0.35 });
  };
  game.speed = settings.speed === 2 ? 2 : 1;

  // demonstracao atras do titulo (sem som)
  const silent = new Proxy({}, { get: () => () => false });
  const demo = new Game({ view, sound: silent, hooks: {} });
  demo.haptics = false;
  demo.reduced = settings.reduced;
  let demoT = 0;
  const startDemo = () => {
    demo.start(9);
    view.setTheme(MENU_SCENERY);
    view.banner = null;
    demoT = 0;
  };
  const runDemo = (dt) => {
    demoT += dt;
    const s = demo.sim;
    if (!s) return startDemo();
    if (s.phase === PHASE.READY && demoT > 1.6) {
      demoT = 0;
      demo.aim.cd = 3000 + Math.floor(Math.random() * 12000);
      demo.mode = 'play';
      demo.fire();
    }
    if ((s.phase === PHASE.WON || s.phase === PHASE.LOST) && demoT > 2.5) startDemo();
    const want = ui.screen() === 'title' ? 0.5 : 0.45;
    document.body.classList.toggle('menu', !inLevel && !settings.reduced);
    view.dim += (want - view.dim) * Math.min(1, dt * 4);
    demo.update(dt);
  };

  const saveSettings = () => store.set('settings', settings);

  // ---------- layout ----------
  const readSafe = () => {
    const cs = getComputedStyle(document.getElementById('safe-probe'));
    return { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  };
  const resize = () => {
    const { w, h } = viewportSize();
    const layout = view.layout(w, h, readSafe());
    ui.placeHud(layout);
    // menus e cartoes crescem em telas grandes (monitor 1080p, tablet), do mesmo jeito que a HUD
    const uiZ = w > h * 1.08 ? Math.max(1, Math.min(1.6, w / 1180, h / 740)) : Math.max(1, Math.min(1.45, w / 440, h / 900));
    document.documentElement.style.setProperty('--ui-z', uiZ.toFixed(3));
    if (!document.getElementById('scr-title').hidden) logo.resize();
    if (!hud.hidden) hudLogo.resize();
    ui.resizeResultLogo();
  };

  // ---------- logo ----------
  // Rico no cartao de resultado (feliz na vitoria, tristinho na derrota)
  ui.setRicoDrawer((ctx, x, baseY, k, M) => view.drawMascotAt(ctx, x, baseY, k, M));
  // bolinha do visual novo no resultado (o desenho do jogo, parado)
  ui.setBallPreview((cv, id) => {
    const sk = skinById(id);
    if (!sk) return;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    const prev = view.skin;
    view.skin = sk;
    view.drawBall(g, cv.width / 2, cv.height / 2, 0, cv.width / 22, false, 0, 0);
    view.skin = prev;
  });
  // vitoria: estrelas voam do ultimo cristal ate o medidor da HUD
  // so a fase de verdade mexe na HUD (a demonstracao atras do titulo usa a mesma arena e tambem vence)
  view.onStarFly = (i, x, y, p) => { if (inLevel || i < 0) ui.hudStarFly(i, x, y, p, () => sound.play('star', { rate: 1 + i * 0.12, vol: 0.55 })); };
  view.onWinStart = () => { if (inLevel) ui.hudStarsCollect(); };
  const logo = new Logo(document.getElementById('logo'));
  const hudLogo = new Logo(document.getElementById('hud-logo'));
  await Promise.all([logo.ready, hudLogo.ready, loadPacks(), loadScoreArt()]);

  // ---------- telas ----------
  ui.fillLangs();
  ui.setLangSelects(lang);
  ui.buildPulseRing();
  applyTexts();

  const showTitle = () => {
    inLevel = false;
    paused = false;
    hud.hidden = true;
    hudLogo.stop();
    ui.updateTitle(progress);
    ui.show('title');
    logo.resize();
    logo.start();
    sound.music('menu');
    sound.setMuffled(false);
    platform.gameplayStop();
    startDemo();
  };

  const startLevel = async (index, { fromNext = false } = {}) => {
    if (adBusy) return;
    if (['gamedistribution', 'gamemonetize'].includes(platform.name) && !initialAdRequested) {
      initialAdRequested = true;
      adBusy = true;
      setButtonsBusy(true);
      try { await platform.midgame(); } catch { /* Continue when no ad is available. */ }
      finally { adBusy = false; setButtonsBusy(false); }
      lastAdAt = performance.now();
    }
    index = Math.max(0, Math.min(index, progress.data.unlocked - 1, LEVELS.length - 1));
    if (fromNext) await maybeMidgame();
    ui.hideAll();
    logo.stop();
    hud.hidden = false;
    hud.classList.remove('enter');
    void hud.offsetWidth;
    if (!settings.reduced) hud.classList.add('enter');
    inLevel = true;
    paused = false;
    view.dim = 0;
    document.body.classList.remove('menu');
    demo.attempt++;
    demo.sim = null;
    game.start(index);
    game.speed = settings.speed === 2 ? 2 : 1;
    for (const c of [...document.body.classList]) if (c.startsWith('th-')) document.body.classList.remove(c);
    document.body.classList.add(`th-${themeForLevel(index).id}`);
    hudLogo.start();
    if (!settings.reduced) {
      const wipe = document.getElementById('wipe');
      wipe.classList.remove('run');
      void wipe.offsetWidth;
      wipe.classList.add('run');
      clearTimeout(startLevel.wipeT);
      startLevel.wipeT = setTimeout(() => wipe.classList.remove('run'), 650);
    }
    progress.recordPlay(LEVELS[index].id);
    lastResult = null;
    sound.music(index === LEVELS.length - 1 ? 'finale' : 'game');
    sound.setMuffled(false);
    if (index === 0 && !fromNext) sound.voice('letsgo', { priority: 2, delay: 0.4 });
    platform.gameplayStart();
    if (ranking.available) ranking.startRun();
    resize();
  };

  const pause = () => {
    if (!inLevel || paused || ui.screen() !== null || game.mode === 'won' || game.mode === 'lost') return;
    paused = true;
    game.setPaused(true);
    platform.gameplayStop();
    sound.setMuffled(true);
    ui.show('pause');
  };
  const resume = () => {
    paused = false;
    game.setPaused(false);
    ui.hideAll();
    sound.setMuffled(false);
    platform.gameplayStart();
  };

  // ---------- resultado ----------
  let nextEnabledAt = 0;
  const onWin = (r) => {
    platform.gameplayStop();
    const info = progress.recordWin(r.index, r);
    // proximo visual liberado por estrelas (barra de progresso no resultado)
    const have = progress.totalStars;
    const next = SKINS.find((s) => s.stars > have && !progress.data.skins.includes(s.id));
    info.nextSkin = next ? { id: next.id, need: next.stars, have, before: info.starsBefore } : null;
    lastResult = { ...r, ...info };
    // as estrelas ja pousaram no medidor da HUD: de la elas voam ate o cartao (continuidade)
    const meter = document.getElementById('star-meter');
    const mr = meter && meter.getClientRects().length ? meter.getBoundingClientRect() : null;
    if (mr) lastResult.from = { x: mr.left + mr.width / 2, y: mr.top + mr.height / 2 };
    else if (view.lastShatterX !== undefined) {
      const [fx, fy] = view.toScreen(view.lastShatterX, view.lastShatterY);
      lastResult.from = { x: fx, y: fy };
    }
    levelsSinceAd++;
    // o cartao entra limpo: faixa e numeros da arena saem antes
    if (view.banner) view.banner.fadeOut = view.banner.fadeOut || 0.001;
    for (const q of view.fx.texts) if (q.on) q.life = Math.min(q.life, q.t + 0.15);
    // resultado toca a musica dos menus (a das fases volta no proximo jogo, intercalada)
    sound.setMuffled(false);
    sound.music('menu');
    const mine = lastResult;
    const still = () => lastResult === mine && ui.screen() === 'results';
    ui.showResults(lastResult, {
      onStar: (i) => {
        if (!still()) return;
        sound.play('star', { rate: 1 + i * 0.12 });
        if (i === 2) sound.voice('perfect', { priority: 9, force: true });
      },
      onEquipSkin: (id) => {
        sound.click();
        progress.setSkin(id);
        view.setSkin(id);
      },
      onCount: () => { if (still() && info.newBest && !info.firstClear) sound.voice('newrecord', { priority: 5 }); },
      still,
    });
    if (info.newSkins.length) setTimeout(() => { if (still()) sound.play('unlock'); }, 900);
    nextEnabledAt = performance.now() + 450;
    // vitoria com segunda chance: nao vale recorde nem ranking (o servidor confere jogada por jogada)
    if (r.assisted) ui.setRankChip(t('rankAssisted'), true);
    else submitRanking(r.index);
  };
  const onLose = (r) => {
    platform.gameplayStop();
    lastResult = r;
    sound.setMuffled(false);
    sound.music('menu');
    ui.showResults({ ...r, won: false, adAvailable: premium() || platform.hasRewarded, premium: premium() }, {});
    nextEnabledAt = performance.now() + 450;
    if (ranking.available) ranking.endRun();
  };

  const submitRanking = async (index) => {
    if (!ranking.available) return;
    const mine = lastResult;
    if (!ranking.hasRun()) {
      ui.setRankChip(t('rankNoRun'), true);
      return;
    }
    ui.setRankChip(t('rankSending'), true);
    try {
      const res = await ranking.submit({ total: progress.totalScore, bundle: progress.replayBundle() });
      if (ui.screen() === 'results' && lastResult === mine) ui.setRankChip(t('rankChip', { n: res.day.rank }));
      if (!lastResult || lastResult !== mine) return;
      lastResult.rank = res;
      if (index === LEVELS.length - 1 && mine.finishedNow && !mine.championShown) {
        setTimeout(() => {
          if (ui.screen() === 'results' && lastResult === mine && !mine.championShown) {
            mine.championShown = true;
            openRanking({ final: true });
          }
        }, 1400);
      }
    } catch (err) {
      if (ui.screen() === 'results' && lastResult === mine) ui.setRankChip(err?.reason === 'network' ? t('rankOffline') : '', true);
    }
  };

  // botao Proxima: o gesto que terminou a fase nunca aperta o botao novo
  let lastDownAt = 0;
  window.addEventListener('pointerdown', () => { lastDownAt = performance.now(); }, true);
  const guardClick = (el, fn) => {
    el.addEventListener('click', (e) => {
      const now = performance.now();
      // teclado (detail 0) passa; toque/clique so se o gesto comecou depois do botao aparecer
      if (now < nextEnabledAt || (e.detail > 0 && lastDownAt < nextEnabledAt)) { e.preventDefault(); return; }
      fn();
    });
  };
  guardClick(document.getElementById('btn-next'), () => {
    sound.click();
    const i = lastResult ? lastResult.index : game.index;
    if (i >= LEVELS.length - 1) {
      const first = lastResult && lastResult.finishedNow && !lastResult.championShown;
      if (lastResult) lastResult.championShown = true;
      return openRanking({ final: first, from: 'results' });
    }
    startLevel(i + 1, { fromNext: true });
  });
  guardClick(document.getElementById('btn-retry'), () => { sound.click(); startLevel(lastResult ? lastResult.index : game.index); });
  guardClick(document.getElementById('btn-res-levels'), () => { sound.click(); openLevels(); });
  // segunda chance: anuncio recompensado -> os cristais sobem e a fase continua de onde parou
  let rescueBusy = false;
  guardClick(document.getElementById('btn-continue'), async () => {
    if (rescueBusy || !lastResult || lastResult.won || !inLevel) return;
    const btn = document.getElementById('btn-continue');
    rescueBusy = true;
    btn.disabled = true;
    sound.click();
    const ok = premium() || await requestAd('rewarded', 90000).catch(() => false);
    rescueBusy = false;
    btn.disabled = false;
    sound.resume();
    if (!ok) { ui.toast(t('adFail')); return; }
    if (!inLevel || !game.rescue()) return;
    lastResult = null;
    ui.hideAll();
    platform.gameplayStart();
    sound.setMuffled(false);
    sound.music(game.index === LEVELS.length - 1 ? 'finale' : 'game');
  });
  document.getElementById('res-rank').addEventListener('click', () => { sound.click(); openRanking({ from: 'results' }); });

  // ---------- anuncios ----------
  const ADS = { midgame: true, midgameEveryMs: 150000, minLevel: 2, ...(CONFIG.ads || {}) };
  if (params.get('ads') === 'none') ADS.midgame = false;
  async function maybeMidgame() {
    if (premium() || !ADS.midgame || adBusy || platform.name === 'local') return;
    const i = lastResult ? lastResult.index : 0;
    if (i + 1 < ADS.minLevel || levelsSinceAd < 2 || performance.now() - lastAdAt < ADS.midgameEveryMs) return;
    adBusy = true;
    setButtonsBusy(true);
    try { await requestAd('midgame', 45000); } catch { /* sem anuncio */ }
    adBusy = false;
    setButtonsBusy(false);
    lastAdAt = performance.now();
    levelsSinceAd = 0;
    sound.resume();
  }
  const setButtonsBusy = (b) => { for (const el of ui.$$('.screen button')) el.disabled = b || el.dataset.lockedLevel === '1'; };

  // ---------- fases e visuais ----------
  let sheetFrom = 'title';
  const openLevels = () => {
    sheetFrom = inLevel ? 'game' : 'title';
    paused = false;
    game.setPaused(false);
    if (inLevel) { inLevel = false; game.attempt++; hud.hidden = true; platform.gameplayStop(); sound.music('menu'); startDemo(); }
    ui.renderLevels(progress, (i) => { sound.click(); startLevel(i); });
    ui.show('levels');
    sound.setMuffled(false);
  };
  // previa animada: a bola do visual quicando numa faixa escura, com a trilha de verdade
  const drawSkinPreview = (c, skin, unlocked, time = 0) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-z')) || 1);
    const w = Math.max(60, Math.round(c.clientWidth || 140)), h = Math.max(40, Math.round(c.clientHeight || 84));
    if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    // janela
    const k = 8;
    g.beginPath();
    g.moveTo(k, 0); g.lineTo(w - k, 0); g.lineTo(w, k); g.lineTo(w, h - k); g.lineTo(w - k, h); g.lineTo(k, h); g.lineTo(0, h - k); g.lineTo(0, k); g.closePath();
    g.fillStyle = 'rgba(8,10,40,0.6)';
    g.fill();
    g.save();
    g.clip();
    // gira numa elipse no meio da janela (longe dos selos dos cantos); cada cartao com uma fase diferente
    const ph = SKINS.indexOf(skin) * 0.83;
    const cx = w / 2, cy = h / 2, rx = Math.max(10, w / 2 - 36), ry = Math.max(6, h / 2 - 22);
    const pos = (tt) => {
      const a = tt * 1.6 + ph;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    };
    const tt = time; // todas se movem; as trancadas ficam apagadas
    const col = (i) => (skin.trail === 'prism' ? prismHex(tt + i * 0.05, i) : skin.trail);
    const halo = skin.halo === 'prism' ? prismHex(tt, 0) : skin.halo;
    g.globalAlpha = unlocked ? 1 : 0.4;
    g.globalCompositeOperation = 'lighter';
    const N = 22;
    for (let i = N; i > 0; i--) {
      const [x, y] = pos(tt - i * 0.018);
      g.fillStyle = col(i);
      g.globalAlpha = (unlocked ? 1 : 0.4) * (1 - i / N) * 0.6;
      g.beginPath();
      g.arc(x, y, 11 * (1 - i / N) + 1, 0, Math.PI * 2);
      g.fill();
    }
    const [x, y] = pos(tt);
    const [px, py] = pos(tt - 0.02);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = unlocked ? 1 : 0.45;
    // a bola e desenhada pelo mesmo codigo do jogo (forma, chama, giro)
    const prev = view.skin;
    view.skin = skin;
    view.drawBall(g, x, y, 0, 2, false, (x - px) * 0.2, (y - py) * 0.2);
    view.skin = prev;
    g.restore();
    g.globalAlpha = 1;
  };
  let skinRaf = 0;
  const animateSkins = () => {
    cancelAnimationFrame(skinRaf);
    const t0 = performance.now();
    const tick = (now) => {
      if (ui.screen() !== 'skins') return;
      const reduced = settings.reduced;
      for (const c of document.querySelectorAll('#skin-grid canvas')) {
        const s = skinById(c.dataset.skin);
        drawSkinPreview(c, s, c.dataset.unlocked === '1', reduced ? 0.55 : Math.max(0, now - t0) / 1000);
      }
      if (!reduced) skinRaf = requestAnimationFrame(tick);
    };
    skinRaf = requestAnimationFrame(tick);
  };
  const openSkins = () => {
    sheetFrom = 'title';
    ui.renderSkins(progress, {
      adAvailable: !premium() && platform.hasRewarded,
      drawPreview: drawSkinPreview,
      onEquip: (id) => {
        sound.click();
        progress.setSkin(id);
        view.setSkin(id);
        openSkins();
      },
      onAd: async (id, btn) => {
        if (premium()) return;
        if (adBusy) return;
        adBusy = true;
        btn.disabled = true;
        sound.click();
        const ok = await requestAd('rewarded', 90000).catch(() => false);
        adBusy = false;
        sound.resume();
        if (ok) {
          progress.unlockSkin(id, true);
          progress.setSkin(id);
          view.setSkin(id);
          sound.play('unlock');
          ui.toast(t('skinNew'));
        } else ui.toast(t('adFail'));
        openSkins();
      },
    });
    ui.show('skins');
    animateSkins();
  };

  // ---------- ranking ----------
  let rankFrom = 'title';
  let rankPeriod = 'day';
  let rankReq = 0;
  const openRanking = ({ final = false, from = null } = {}) => {
    rankFrom = from || (ui.screen() === 'results' ? 'results' : final ? 'final' : 'title');
    document.getElementById('final-block').hidden = !final;
    document.getElementById('rank-title').textContent = final ? t('finalTitle') : t('ranking');
    document.getElementById('final-total').textContent = formatNumber(progress.totalScore);
    document.getElementById('final-sub').textContent = t('finalSub', { n: LEVELS.length });
    document.getElementById('final-stars').textContent = `${progress.totalStars}/${LEVELS.length * 3}`;
    document.getElementById('nick-input').value = ranking.getName() || store.get('nick', '');
    document.getElementById('nick-status').textContent = '';
    if (final) {
      ui.confetti(80);
      sound.music('menu');
      sound.voice('champion', { priority: 9, force: true, delay: 0.3, always: true });
      sound.play('win');
    }
    ui.show('rank');
    loadBoard('day');
  };
  const loadBoard = async (period) => {
    rankPeriod = period;
    for (const tab of ui.$$('#scr-rank .tab')) tab.classList.toggle('on', tab.dataset.period === period);
    const req = ++rankReq;
    ui.skeletonBoard();
    let board = null;
    try { board = ranking.available ? await ranking.top(period, 50) : null; } catch { board = null; }
    if (req !== rankReq) return;
    ui.renderBoard(board, { period });
  };
  for (const tab of ui.$$('#scr-rank .tab')) tab.addEventListener('click', () => { sound.click(); loadBoard(tab.dataset.period); });
  document.getElementById('btn-rank-close').addEventListener('click', () => {
    sound.back();
    if (rankFrom === 'results') ui.show('results');
    else showTitle();
  });
  // Salvar o apelido: troca no servidor (vale tambem para o que ja foi enviado). Um envio por vez; nome igual nao reenvia.
  let nickBusy = false;
  let nickSent = '';
  document.getElementById('nick-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (nickBusy) return;
    const input = document.getElementById('nick-input');
    const status = document.getElementById('nick-status');
    const btn = document.getElementById('btn-nick');
    const name = cleanNickname(input.value);
    if (!name) {
      const f = document.getElementById('nick-form');
      f.classList.remove('shake');
      void f.offsetWidth;
      f.classList.add('shake');
      status.textContent = t('enterName');
      status.classList.add('error');
      return;
    }
    input.value = name;
    input.blur();
    store.set('nick', name);
    status.classList.remove('error');
    if (name === nickSent) { status.textContent = t('saved'); return; }
    nickBusy = true;
    btn.disabled = true;
    const saved = await withTimeout(ranking.saveName(name), 8000).catch(() => null);
    nickBusy = false;
    btn.disabled = false;
    if (saved) {
      nickSent = name;
      input.value = cleanNickname(saved) || name;
      status.textContent = t('saved');
      sound.play('star');
      loadBoard(rankPeriod);
    } else {
      ranking.setName(name);
      status.textContent = t('savedLocal');
    }
  });
  document.getElementById('nick-input').addEventListener('input', (e) => {
    const clean = cleanNickname(e.target.value);
    if (clean !== e.target.value.trim()) e.target.value = clean;
  });

  // ---------- ajustes ----------
  let settingsFrom = 'title';
  // volume de cada canal: numero em %, icone de alto-falante (cortado quando mudo) e o trilho preenchido
  const paintVol = (k) => {
    const v = Math.round(settings[k] * 100);
    const el = document.querySelector(`[data-vol="${k}"]`);
    if (el) { el.value = v; el.style.setProperty('--p', `${v}%`); }
    const out = document.querySelector(`[data-out="${k}"]`);
    if (out) out.textContent = `${v}%`;
    const mb = document.querySelector(`[data-mute="${k}"]`);
    if (mb) {
      mb.classList.toggle('muted', v === 0);
      mb.setAttribute('aria-pressed', String(v === 0));
      mb.setAttribute('aria-label', t(v === 0 ? 'unmute' : 'mute'));
      mb.querySelector('use').setAttribute('href', v === 0 ? '#i-mute' : '#i-sound');
    }
  };
  const openSettings = (from = null) => {
    settingsFrom = from || ui.screen() || 'title';
    for (const k of ['music', 'sfx', 'voice']) paintVol(k);
    for (const el of ui.$$('[data-setting]')) el.checked = !!settings[el.dataset.setting];
    ui.show('settings');
  };
  for (const b of ui.$$('[data-open-settings]')) b.addEventListener('click', () => { sound.unlock(); sound.click(); openSettings(); });
  document.getElementById('btn-settings-close').addEventListener('click', () => {
    sound.back();
    saveSettings();
    if (settingsFrom === 'pause') ui.show('pause');
    else if (settingsFrom === 'hud') resume();
    else showTitle();
  });
  // engrenagem no HUD: pausa a fase e abre os ajustes; ao fechar, volta direto para o jogo
  document.getElementById('btn-hud-settings').addEventListener('click', () => {
    if (!inLevel || game.mode === 'won' || game.mode === 'lost' || ui.screen() !== null) return;
    sound.unlock();
    sound.click();
    paused = true;
    game.setPaused(true);
    sound.setMuffled(true);
    platform.gameplayStop();
    openSettings('hud');
  });
  for (const mb of ui.$$('[data-mute]')) {
    mb.addEventListener('click', () => {
      sound.unlock();
      const k = mb.dataset.mute;
      if (settings[k] > 0) { settings[`${k}Prev`] = settings[k]; settings[k] = 0; }
      else settings[k] = settings[`${k}Prev`] || 0.7;
      sound.setVolume(k, settings[k]);
      saveSettings();
      paintVol(k);
      if (settings[k] > 0 && k === 'sfx') sound.play('ui_click');
    });
  }
  for (const el of ui.$$('[data-vol]')) {
    el.addEventListener('input', () => {
      sound.unlock();
      const k = el.dataset.vol;
      settings[k] = el.value / 100;
      sound.setVolume(k, settings[k]);
      paintVol(k);
    });
    el.addEventListener('change', () => {
      saveSettings();
      if (el.dataset.vol === 'sfx') sound.play('break_glass');
      if (el.dataset.vol === 'voice') sound.voice(['nice', 'great', 'awesome', 'boom'][Math.floor(Math.random() * 4)], { force: true, always: true });
    });
  }
  for (const el of ui.$$('[data-setting]')) {
    el.addEventListener('change', () => {
      const k = el.dataset.setting;
      settings[k] = el.checked;
      saveSettings();
      if (k === 'reduced') {
        view.reduced = game.reduced = demo.reduced = settings.reduced;
        document.documentElement.classList.toggle('reduced', settings.reduced);
      }
      if (k === 'post') post.setEnabled(settings.post);
      if (k === 'symbols') view.symbols = settings.symbols;
      if (k === 'haptics') {
        game.haptics = settings.haptics;
        if (settings.haptics) try { navigator.vibrate?.(20); } catch { /* sem vibracao */ }
      }
      sound.click();
    });
  }
  for (const sel of ui.$$('[data-lang-select]')) {
    sel.addEventListener('change', () => {
      setLang(sel.value);
      ui.setLangSelects(sel.value);
      sound.setLang(sel.value);
      applyTexts();
      view.comboLabel = t('combo');
      view.chainLabel = t('chain');
      view.bankLabel = t('bank');
      view.pulseLabel = t('pulseArmed');
      view.lastRowLabel = t('lastRow');
      view.rowsLabel = (n) => t(n === 1 ? 'rowOne' : 'rowMany', { n });
      ui.updateTitle(progress);
      if (game.sim) game.hud();
      sound.click();
    });
  }

  // ---------- botoes do titulo / pausa / HUD ----------
  const on = (id, fn) => document.getElementById(id).addEventListener('click', fn);
  on('btn-play', () => { sound.click(); startLevel(ui.nextLevelIndex(progress)); });
  on('btn-levels', () => { sound.click(); openLevels(); });
  on('btn-skins', () => { sound.click(); openSkins(); });
  on('btn-rank', () => { sound.click(); openRanking({}); });
  for (const b of ui.$$('[data-back]')) b.addEventListener('click', () => { sound.back(); showTitle(); });
  on('btn-pause', () => { sound.click(); pause(); });
  on('btn-resume', () => { sound.click(); resume(); });
  on('btn-restart', () => { sound.click(); startLevel(game.index); });
  on('btn-pause-levels', () => { sound.click(); openLevels(); });
  on('btn-pause-home', () => { sound.back(); showTitle(); });
  on('btn-pulse', () => game.togglePulse());
  on('btn-speed', () => game.toggleSpeed());
  on('btn-end', () => game.endShot());
  if (!ranking.available) document.getElementById('btn-rank').hidden = true;

  // tela cheia (some no iPhone e nos portais que trazem a propria)
  const fsCfg = CONFIG.fullscreen;
  const fsOn = fullscreen.supported && fsCfg !== false && (fsCfg === true || !['crazygames', 'poki'].includes(platform.name));
  const fsButtons = ui.$$('[data-fullscreen]');
  const syncFs = () => {
    for (const b of fsButtons) {
      b.hidden = !fsOn;
      b.querySelector('use').setAttribute('href', fullscreen.active ? '#i-compress' : '#i-expand');
    }
  };
  for (const b of fsButtons) b.addEventListener('click', () => { sound.click(); fullscreen.toggle(); });
  fullscreen.onChange(() => { syncFs(); setTimeout(resize, 100); });
  syncFs();

  // ---------- entrada ----------
  const blocked = () => !inLevel || paused || (ui.screen() !== null && ui.screen() !== undefined);
  const togglePause = () => {
    if (!inLevel) return;
    if (paused) {
      if (ui.screen() === 'pause') resume();
    } else pause();
  };
  bindInput({ canvas, game, view, onPause: togglePause, isBlocked: blocked });

  // ---------- portal ----------
  platform.onMute = (m) => sound.setMuted(m);
  sound.setMuted(platform._portalMuted);
  let resumeAfterAd = false;
  platform.onAdPause = (p) => {
    if (p) { resumeAfterAd = inLevel && !paused && ui.screen() == null; pause(); }
    else if (resumeAfterAd) { resumeAfterAd = false; if (paused && ui.screen() === 'pause') resume(); }
  };

  // ---------- janela ----------
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(document.documentElement);
  // celular deitado: o aviso de virar cobre o jogo, entao a fase pausa
  const rotMq = window.matchMedia?.('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
  rotMq?.addEventListener?.('change', (e) => { if (e.matches) { pause(); ui.drawRotRico(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      sound.suspend();
    } else sound.resume();
  });
  document.addEventListener('ricopop:app-state', ({ detail: active }) => {
    if (!active) { pause(); sound.suspend(); }
    else sound.resume();
  });

  // ---------- toque para comecar ----------
  const title = document.getElementById('scr-title');
  const splash = CONFIG.tapToStart !== false && !params.has('debug') && !params.has('nosplash');
  const unlockAll = () => {
    sound.unlock();
    sound.music('menu');
  };
  if (splash) {
    let ignoreUntil = 0;
    const leave = (e) => {
      if (!title.classList.contains('splash')) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      ignoreUntil = performance.now() + 600;
      title.classList.remove('splash');
      title.classList.add('reveal');
      unlockAll();
      sound.play('tap_start');
      sound.voice('title', { priority: 5, delay: 0.12, force: true, always: true });
      logo.replay();
      setTimeout(() => title.classList.remove('reveal'), 900);
    };
    // o clique que sai do splash nao pode apertar o Jogar que aparece embaixo do dedo
    title.addEventListener('click', (e) => { if (performance.now() < ignoreUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
    // Safari libera o audio no pointerup/touchend: o som comeca dentro desse gesto
    title.addEventListener('pointerup', leave, true);
    window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') leave(e); });
  } else {
    title.classList.remove('splash');
    window.addEventListener('pointerup', unlockAll, { once: true, capture: true });
    window.addEventListener('keydown', unlockAll, { once: true });
  }
  // qualquer toque depois tambem tenta destravar (iOS pode suspender o contexto)
  window.addEventListener('pointerup', () => sound.unlock(), { capture: true });

  // ---------- depuracao ----------
  if (params.has('debug') || params.has('e2e')) {
    window.__ricopop = { game, view, sound, progress, store, startLevel, showTitle, ui, LEVELS, Sim, PHASE, ranking, logo, openRanking };
    window.__ricopopView = view;
  }

  resize();
  if (document.fonts?.ready) document.fonts.ready.then(() => { view.sprites.cache.clear(); resize(); });
  try {
    showTitle();
  } catch (err) {
    console.warn('[ricopop] save invalido, recomecando', err);
    progress.data = (await import('./save.js')).emptySave();
    progress.save();
    showTitle();
  }
  platform.loadingDone();
  loader.done();
  // atlas da explosao gerado com o jogo parado (evita um tranco na primeira cadeia)
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 600));
  idle(() => explosionAtlas());
  if (params.has('level')) startLevel(Math.max(0, (+params.get('level') || 1) - 1));

  // ---------- laco ----------
  let last = performance.now();
  let slow = 0.016;
  let perfT = 0;
  const post = new Post(document.getElementById('game'));
  post.setEnabled(!!settings.post);
  if (!post.ok) document.querySelector('[data-setting="post"]')?.closest('label')?.setAttribute('hidden', '');
  const frame = (dt) => {
    if (inLevel) game.update(dt);
    else runDemo(dt);
    post.render(view.postFx());
  };
  // depuracao: relogio manual (capturas quadro a quadro sem depender da velocidade do navegador)
  const manual = { on: false };
  if (window.__ricopop) {
    window.__ricopop.tick = (n = 1, dt = 1 / 60) => { manual.on = true; for (let i = 0; i < n; i++) frame(dt); };
    Object.assign(window.__ricopop, { post, resize });
  }
  const loop = (now) => {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (manual.on) { requestAnimationFrame(loop); return; }
    try {
      frame(dt);
      // tela pesada: baixa a densidade de pixels
      // media movel do tempo de quadro (~3 s); aparelho lento: baixa a densidade ate 1.5, depois desliga o
      // brilho nesta sessao (sem gravar: o ajuste do jogador continua valendo), por fim densidade 1.25
      slow = slow * 0.985 + dt * 0.015;
      perfT += dt;
      if (perfT > 3 && slow > 0.028) {
        perfT = 0;
        if ((view.maxDpr || 2.5) > 1.5) {
          view.maxDpr = Math.max(1.5, (view.maxDpr || 2.5) - 0.5);
          resize();
          frame(0); // redesenha na hora: nada de quadro preto
        } else if (post.active) post.setEnabled(false);
        else if ((view.maxDpr || 2.5) > 1.25) {
          view.maxDpr = 1.25;
          resize();
          frame(0);
        }
        slow = 0.016;
      }
    } catch (err) {
      if (!loop.warned) console.error('[ricopop] erro no quadro', err);
      loop.warned = true;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

boot().catch((err) => {
  // nunca deixa o jogador preso na tela de carregamento
  console.error('[ricopop] falha ao iniciar', err);
  loader.done();
});
