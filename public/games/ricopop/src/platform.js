// RICOPOP — ads adapter (CodeCanyon edition). Replaces the portal adapter of the original game.
// The buyer picks the provider in ricopop.config.js (no rebuild needed):
//   ads.provider = 'none'    -> no ads at all (default): no ad buttons, nothing is loaded from the internet
//                  'adsense' -> Google AdSense "H5 Games Ads" (interstitial between levels + rewarded video)
//                  'custom'  -> your own adapter, defined in window.RICOPOP_AD_PROVIDER (see the documentation)
//                  'demo'    -> fake 3-second ad screen, only to test how the game reacts to ads
// Adaptador de anúncios da versão CodeCanyon. O comprador escolhe o provedor em ricopop.config.js.

const noop = () => {};
const cfg = () => (typeof window !== 'undefined' && window.RICOPOP_CONFIG?.ads) || {};

/** If an ad does not even start in this time (no ad available, ad blocker), the game just goes on. */
const START_TIMEOUT_MS = 2500;

// Demo ad: a countdown; in the rewarded one, two buttons to test both outcomes.
function fakeAd(kind) {
  return new Promise((resolve) => {
    const el = document.getElementById('adcover');
    if (!el) return resolve(kind !== 'rewarded');
    const count = el.querySelector('[data-ad-count]');
    const kindEl = el.querySelector('[data-ad-kind]');
    const actions = el.querySelector('[data-ad-actions]');
    const ok = el.querySelector('[data-ad-reward]');
    const skip = el.querySelector('[data-ad-skip]');
    kindEl.textContent = kind === 'rewarded' ? 'rewarded' : 'midgame';
    actions.hidden = true;
    el.classList.add('show');
    let n = kind === 'rewarded' ? 3 : 2;
    count.textContent = n;
    const done = (v) => {
      clearInterval(timer);
      ok.onclick = skip.onclick = null;
      el.classList.remove('show');
      resolve(v);
    };
    skip.onclick = () => done(false);
    ok.onclick = () => done(true);
    const timer = setInterval(() => {
      n--;
      count.textContent = Math.max(0, n);
      if (n <= 0) {
        clearInterval(timer);
        if (kind === 'rewarded') actions.hidden = false;
        else done(true);
      }
    }, 1000);
    skip.hidden = kind !== 'rewarded';
  });
}

export const platform = {
  name: 'local', // 'local' = no ads
  hasRewarded: false,
  onMute: noop,
  onAdPause: noop,
  _sdk: null,
  _portalMuted: false,
  _adMuted: false,
  _busy: false,
  storage: null,
  _provider: null,

  _setAdMuted(muted) {
    this._adMuted = muted;
    this.onMute(this._portalMuted || muted);
  },

  /** Google AdSense: adBreak() 'next' (between levels) and 'reward'. */
  _adsense(client, testMode) {
    const s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
    s.dataset.adClient = client;
    if (testMode) s.dataset.adbreakTest = 'on';
    let blocked = false;
    s.onerror = () => { blocked = true; }; // ad blocker: no ad, no problem
    document.head.appendChild(s);
    window.adsbygoogle = window.adsbygoogle || [];
    const push = (o) => window.adsbygoogle.push(o);
    window.adBreak = push;
    window.adConfig = push;
    window.adConfig({ preloadAdBreaks: 'on', sound: 'on' });

    const run = (opts) => new Promise((resolve) => {
      let over = false;
      let started = false;
      const finish = () => {
        if (over) return;
        over = true;
        this._setAdMuted(false);
        this.onAdPause(false);
        resolve();
      };
      if (blocked) return finish();
      const timer = setTimeout(finish, START_TIMEOUT_MS);
      try {
        window.adBreak({
          ...opts,
          beforeAd: () => { started = true; clearTimeout(timer); this._setAdMuted(true); this.onAdPause(true); },
          afterAd: () => { this._setAdMuted(false); this.onAdPause(false); },
          adBreakDone: () => { clearTimeout(timer); finish(); },
        });
      } catch { clearTimeout(timer); finish(); }
      void started;
    });

    return {
      interstitial: async () => { await run({ type: 'next', name: 'next-level' }); },
      async rewarded() {
        let viewed = false;
        await run({
          type: 'reward',
          name: 'bonus',
          beforeReward: (show) => show(),
          adViewed: () => { viewed = true; },
          adDismissed: () => { viewed = false; },
        });
        return viewed;
      },
    };
  },

  async init() {
    const c = cfg();
    const want = c.provider || 'none';
    try {
      if (want === 'adsense') {
        if (!/^ca-pub-\d+$/.test(c.adsenseClient || '')) throw new Error('ads.adsenseClient must look like ca-pub-1234567890123456');
        this._provider = this._adsense(c.adsenseClient, c.testMode !== false);
        this.name = 'adsense';
        this.hasRewarded = c.rewarded !== false;
      } else if (want === 'custom') {
        const p = window.RICOPOP_AD_PROVIDER;
        if (!p || typeof p.interstitial !== 'function') throw new Error('window.RICOPOP_AD_PROVIDER is missing');
        this._provider = p;
        this.name = 'custom';
        this.hasRewarded = typeof p.rewarded === 'function' && c.rewarded !== false;
      } else if (want === 'demo') {
        this._provider = { interstitial: () => fakeAd('midgame'), rewarded: () => fakeAd('rewarded') };
        this.name = 'fake';
        this.hasRewarded = true;
      } else {
        this.name = 'local';
        this.hasRewarded = false;
      }
    } catch (error) {
      console.warn('[ricopop] Ads disabled:', error.message);
      this.name = 'local';
      this.hasRewarded = false;
    }
  },

  loadingDone: noop,
  gameplayStart: noop,
  gameplayStop: noop,
  happytime: noop,

  midgame() {
    return this._ad('interstitial').then(() => true);
  },
  rewarded() {
    return this._ad('rewarded');
  },

  /** One ad at a time; any failure means "no ad" and the game goes on. */
  async _ad(kind) {
    if (!this._provider || this._busy) return false;
    this._busy = true;
    try {
      if (kind === 'rewarded') {
        if (typeof this._provider.rewarded !== 'function') return false;
        this._setAdMuted(true);
        this.onAdPause(true);
        return (await this._provider.rewarded()) === true;
      }
      this._setAdMuted(true);
      this.onAdPause(true);
      await this._provider.interstitial();
      return true;
    } catch {
      return false;
    } finally {
      this._busy = false;
      this._setAdMuted(false);
      this.onAdPause(false);
    }
  },
};
