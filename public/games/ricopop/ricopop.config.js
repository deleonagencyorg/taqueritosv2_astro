/*
 * RICOPOP — settings. Edit this file; no rebuild needed. / Configurações. Edite este arquivo; não precisa recompilar.
 * Save it and reload the page (Ctrl+F5). / Salve e recarregue a página (Ctrl+F5).
 */
window.RICOPOP_CONFIG = {
  ads: {
    // 'none'    = no ads (default) / sem anúncios (padrão)
    // 'adsense' = Google AdSense (ads between levels + optional rewarded video) / anúncios entre as fases e vídeo com recompensa
    // 'custom'  = your own adapter, defined in window.RICOPOP_AD_PROVIDER (see the documentation) / seu próprio adaptador
    // 'demo'    = fake 3-second ad, only to test / anúncio de mentira, só para testar
    provider: 'none',
    // AdSense: your publisher ID / seu ID de editor, e.g. 'ca-pub-1234567890123456'
    adsenseClient: '',
    // true = Google TEST ads (use while testing) / anúncios de TESTE do Google (use enquanto estiver testando)
    testMode: true,
    // false = no rewarded-video buttons ("one more chance", "free skin"); only ads between levels
    // false = sem os botões de vídeo com recompensa; só anúncios entre as fases
    rewarded: true,
    // Ads between levels / anúncios entre as fases: not before this level, and never closer than this (milliseconds)
    midgame: true,
    minLevel: 2,
    midgameEveryMs: 150000,
  },
  // false = start straight on the menu, without the "Tap to start" screen (sound then starts at the first tap anyway)
  // false = abre direto no menu, sem a tela "Tap to start" (o som começa no primeiro toque mesmo assim)
  tapToStart: true,
  // false = hide the full-screen button / esconde o botão de tela cheia
  fullscreen: true,
  ranking: {
    // ONLINE LEADERBOARD: on / off.   RANKING ONLINE: ligar / desligar.
    //   false = OFF (default): the ranking screen only shows the player's own best on this device. No PHP needed.
    //           desligado (padrão): a tela mostra só o melhor do próprio jogador neste aparelho. Não precisa de PHP.
    //   true  = ON: needs the api/ folder uploaded, PHP 7.4+ and a writable folder (see the documentation).
    //           ligado: precisa da pasta api/ enviada, PHP 7.4+ e permissão de escrita (veja a documentação).
    enabled: false,
    // true = hide the leaderboard button completely (no board, not even the private one)
    // true = esconde o botão do ranking por completo (nem o placar privado aparece)
    hide: false,
    // Path of the PHP file (usually leave as is) / caminho do arquivo PHP (normalmente não precisa mudar)
    url: './api/ranking.php',
  },
};
