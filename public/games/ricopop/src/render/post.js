// Pos-processamento em WebGL por cima do canvas 2D: brilho de verdade (bloom), a onda de choque das explosoes
// distorcendo o que esta atras e uma separacao de cor (aberracao) curtinha nos impactos grandes.
// O canvas 2D continua desenhando tudo; aqui ele vira textura e e recomposto. Se nao houver WebGL,
// ou o aparelho ficar lento, a camada some e o jogo segue igual (o canvas 2D fica visivel por baixo).

const VS = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// separa so o que e bem claro e ja reduz a resolucao (4 amostras)
const FS_BRIGHT = `
precision mediump float;
varying vec2 uv;
uniform sampler2D src;
uniform vec2 texel;
uniform float threshold;
vec3 pick(vec2 o) {
  vec3 c = texture2D(src, uv + o * texel).rgb;
  float l = max(c.r, max(c.g, c.b));
  return c * smoothstep(threshold, threshold + 0.25, l);
}
void main() {
  vec3 c = pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

// desfoque gaussiano separavel (9 amostras com interpolacao linear)
const FS_BLUR = `
precision mediump float;
varying vec2 uv;
uniform sampler2D src;
uniform vec2 dir;
void main() {
  vec3 c = texture2D(src, uv).rgb * 0.227027;
  c += texture2D(src, uv + dir * 1.384615).rgb * 0.316216;
  c += texture2D(src, uv - dir * 1.384615).rgb * 0.316216;
  c += texture2D(src, uv + dir * 3.230769).rgb * 0.070270;
  c += texture2D(src, uv - dir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`;

const FS_COMP = `
precision mediump float;
varying vec2 uv;
uniform sampler2D src;
uniform sampler2D bloom;
uniform float bloomK;
uniform float ca;
uniform vec2 aspect;
uniform vec4 waves[4];
void main() {
  vec2 q = uv;
  // ondas de choque: um anel que empurra a imagem para fora
  for (int i = 0; i < 4; i++) {
    vec4 w = waves[i];
    if (w.w > 0.0) {
      vec2 d = (q - w.xy) * aspect;
      float dist = length(d);
      float band = 1.0 - smoothstep(0.0, 0.035, abs(dist - w.z));
      q -= normalize(d + 1e-5) / aspect * band * w.w;
    }
  }
  vec3 c;
  if (ca > 0.0) {
    vec2 off = (q - 0.5) * ca;
    c = vec3(texture2D(src, q + off).r, texture2D(src, q).g, texture2D(src, q - off).b);
  } else c = texture2D(src, q).rgb;
  vec3 b = texture2D(bloom, uv).rgb;
  c += b * bloomK;
  gl_FragColor = vec4(c, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

function program(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

function texture(gl, w, h) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return t;
}

function target(gl, w, h) {
  const tex = texture(gl, w, h);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

export class Post {
  constructor(src) {
    this.src = src;
    this.ok = false;
    this.enabled = true;
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'post';
    this.canvas.setAttribute('aria-hidden', 'true');
    try {
      const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) return;
      this.gl = gl;
      this.bright = program(gl, FS_BRIGHT);
      this.blur = program(gl, FS_BLUR);
      this.comp = program(gl, FS_COMP);
      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      this.srcTex = texture(gl, 0, 0);
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; this.show(false); });
      src.after(this.canvas);
      this.ok = true;
      this.show(this.enabled);
    } catch (err) {
      console.warn('[ricopop] sem pos-processamento', err);
      this.ok = false;
    }
  }

  get active() {
    return this.ok && this.enabled;
  }

  show(on) {
    this.canvas.style.display = on ? 'block' : 'none';
    // com a camada ligada o canvas 2D fica transparente (continua recebendo toque e servindo de textura)
    document.body.classList.toggle('post-on', on);
  }

  setEnabled(on) {
    this.enabled = on;
    this.show(this.active);
  }

  resize() {
    if (!this.ok) return;
    const gl = this.gl;
    const w = this.src.width, h = this.src.height;
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    const bw = Math.max(16, Math.round(w / 4)), bh = Math.max(16, Math.round(h / 4));
    for (const t of [this.a, this.b]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    this.a = target(gl, bw, bh);
    this.b = target(gl, bw, bh);
  }

  pass(prog, fb, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /** fx: { bloom (0..1), ca (aberracao), waves: [{x,y (0..1, de cima), r (fracao da largura), s (forca)}] } */
  render(fx = {}) {
    if (!this.active) return;
    const gl = this.gl;
    this.resize();
    if (!this.w) return;
    // canvas 2D -> textura (de cabeca para baixo: o shader le com y invertido no upload)
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.src);
    // 1) partes claras, em 1/4
    this.pass(this.bright, this.a.fb, this.a.w, this.a.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(this.bright.u.src, 0);
    gl.uniform2f(this.bright.u.texel, 1 / this.w, 1 / this.h);
    gl.uniform1f(this.bright.u.threshold, 0.62);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 2) desfoque H e V (duas vezes, raio maior)
    for (let k = 0; k < 2; k++) {
      this.pass(this.blur, this.b.fb, this.b.w, this.b.h);
      gl.bindTexture(gl.TEXTURE_2D, this.a.tex);
      gl.uniform1i(this.blur.u.src, 0);
      gl.uniform2f(this.blur.u.dir, (1 + k) / this.a.w, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.pass(this.blur, this.a.fb, this.a.w, this.a.h);
      gl.bindTexture(gl.TEXTURE_2D, this.b.tex);
      gl.uniform2f(this.blur.u.dir, 0, (1 + k) / this.a.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // 3) composicao final na tela
    this.pass(this.comp, null, this.w, this.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(this.comp.u.src, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.a.tex);
    gl.uniform1i(this.comp.u.bloom, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.comp.u.bloomK, fx.bloom ?? 0.55);
    gl.uniform1f(this.comp.u.ca, fx.ca || 0);
    gl.uniform2f(this.comp.u.aspect, 1, this.h / this.w);
    const wv = new Float32Array(16);
    (fx.waves || []).slice(0, 4).forEach((w, i) => {
      wv[i * 4] = w.x;
      wv[i * 4 + 1] = 1 - w.y;
      wv[i * 4 + 2] = w.r;
      wv[i * 4 + 3] = w.s;
    });
    gl.uniform4fv(this.comp.u.waves, wv);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
