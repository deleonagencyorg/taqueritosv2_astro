// Tamanho real da area visivel. Em iframe (portal, artifact) o innerWidth pode vir maior
// que o que aparece; o visualViewport e o clientWidth do documento sao mais confiaveis.
export function viewportSize() {
  const de = document.documentElement;
  const vv = window.visualViewport;
  const cands = [window.innerWidth, de.clientWidth, vv ? vv.width : 0].filter((v) => v > 0);
  const candsH = [window.innerHeight, de.clientHeight, vv ? vv.height : 0].filter((v) => v > 0);
  // nunca deixa medida zerada ou negativa (quadro que nasce com tamanho zero)
  const w = cands.length ? Math.min(...cands) : 0;
  const h = candsH.length ? Math.min(...candsH) : 0;
  return { w: Math.max(Math.floor(w), 320), h: Math.max(Math.floor(h), 360) };
}
