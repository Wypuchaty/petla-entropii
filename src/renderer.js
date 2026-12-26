(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const BIN_COUNT = 16;
  const FLOATS_PER_INSTANCE = 8; // x, y, angle, size, r, g, b, flash

  function hexToRgb01(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function hexToRgb255(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function materialToId(material) {
    if (material === 'ceramic') return 1;
    if (material === 'glass') return 2;
    return 0;
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${info}`);
    }
    return shader;
  }

  function createProgram(gl, vsSource, fsSource) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program link error: ${info}`);
    }
    return program;
  }

  const BG_VS = `#version 300 es
  precision highp float;
  out vec2 vUv;
  void main() {
    vec2 pos;
    if (gl_VertexID == 0) pos = vec2(-1.0, -1.0);
    else if (gl_VertexID == 1) pos = vec2(3.0, -1.0);
    else pos = vec2(-1.0, 3.0);
    vUv = pos * 0.5 + 0.5;
    gl_Position = vec4(pos, 0.0, 1.0);
  }`;

  const BG_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 outColor;

  uniform vec2 uResolution;
  uniform vec3 uBgInner;
  uniform vec3 uBgOuter;
  uniform vec3 uFloorTop;
  uniform vec3 uFloorBottom;
  uniform vec4 uFloorLine;
  uniform vec4 uAmbientGlow;
  uniform vec4 uMatrixRect; // left, top, right, bottom (px)
  uniform float uMatrixAlpha;
  uniform float uScannerPos;
  uniform float uScannerAlpha;
  uniform vec3 uScannerColor;
  uniform float uIsPortrait;
  uniform float uFloorGlowBoost;
  uniform float uFloorY;
  uniform float uLeftWallX;
  uniform float uRightWallX;
  uniform vec2 uGridCenter;
  uniform float uGridRadius;
  uniform vec4 uFloorBins[${BIN_COUNT}];

  void main() {
    vec2 px = vec2(vUv.x * uResolution.x, (1.0 - vUv.y) * uResolution.y);

    // Głęboka radialna winieta tła
    vec2 bgCenter = vec2(uResolution.x * 0.5, uGridCenter.y + uResolution.y * 0.08);
    float bgDist = length(px - bgCenter) / (length(uResolution) * 0.72);
    vec3 col = mix(uBgInner, uBgOuter, clamp(bgDist, 0.0, 1.0));

    // Subtelna poświata za mozaiką
    float haloDist = length(px - uGridCenter) / max(1.0, uGridRadius);
    float halo = pow(max(0.0, 1.0 - haloDist), 1.8) * uAmbientGlow.a;
    col += uAmbientGlow.rgb * halo;

    // Delikatna rama matrycy docelowej (widoczna w FALL/REST/DEFRAG)
    if (uMatrixAlpha > 0.001) {
      vec2 padMin = uMatrixRect.xy - vec2(6.0);
      vec2 padMax = uMatrixRect.zw + vec2(6.0);
      bool insideX = px.x >= padMin.x && px.x <= padMax.x;
      bool insideY = px.y >= padMin.y && px.y <= padMax.y;
      bool onBorder = (insideX && (abs(px.y - padMin.y) < 0.75 || abs(px.y - padMax.y) < 0.75)) ||
                      (insideY && (abs(px.x - padMin.x) < 0.75 || abs(px.x - padMax.x) < 0.75));
      if (onBorder) {
        col = mix(col, vec3(0.86, 0.90, 0.98), 0.075 * uMatrixAlpha);
      }
    }

    // Subtelna, elegancka wiązka skanera światła w DEFRAG Trybie 2
    if (uScannerAlpha > 0.001) {
      vec2 padMin = uMatrixRect.xy - vec2(12.0);
      vec2 padMax = uMatrixRect.zw + vec2(12.0);
      if (px.x >= padMin.x && px.x <= padMax.x && px.y >= padMin.y && px.y <= padMax.y) {
        float beamPos = uIsPortrait > 0.5
          ? mix(uMatrixRect.y, uMatrixRect.w, uScannerPos)
          : mix(uMatrixRect.x, uMatrixRect.z, uScannerPos);
        float coord = uIsPortrait > 0.5 ? px.y : px.x;
        float dist = abs(coord - beamPos);
        float edgeMask = uIsPortrait > 0.5
          ? smoothstep(padMin.x, uMatrixRect.x + 18.0, px.x) * smoothstep(padMax.x, uMatrixRect.z - 18.0, px.x)
          : smoothstep(padMin.y, uMatrixRect.y + 18.0, px.y) * smoothstep(padMax.y, uMatrixRect.w - 18.0, px.y);
        float softHalo = exp(-dist * 0.036) * 0.17;
        float crispCore = exp(-dist * 0.52) * 0.36;
        col += uScannerColor * (softHalo + crispCore) * uScannerAlpha * edgeMask;
      }
    }

    // Podłoga i 16-pasmowa łuna odbicia kolorów kopca
    if (px.y >= uFloorY) {
      float fT = clamp((px.y - uFloorY) / max(1.0, uResolution.y - uFloorY), 0.0, 1.0);
      col = mix(uFloorTop, uFloorBottom, fT);

      float span = max(1.0, uRightWallX - uLeftWallX);
      float tBin = (px.x - uLeftWallX) / span;
      if (tBin >= -0.05 && tBin <= 1.05) {
        float yFade = exp(-(px.y - uFloorY) * 0.044);
        float binF = clamp(tBin, 0.0, 0.9999) * float(${BIN_COUNT - 1});
        int i0 = int(floor(binF));
        int i1 = min(${BIN_COUNT - 1}, i0 + 1);
        float frac = fract(binF);
        vec4 binCol = mix(uFloorBins[i0], uFloorBins[i1], frac);
        col += binCol.rgb * binCol.a * yFade * (0.50 + uFloorGlowBoost * 0.28);
      }

      if (px.y - uFloorY < 1.2) {
        col = mix(col, uFloorLine.rgb, uFloorLine.a);
      }
    }

    outColor = vec4(col, 1.0);
  }`;

  const TILE_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec2 aCorner;      // [-0.5, 0.5]
  layout(location = 1) in vec4 aPosAngSize;  // x, y, angle, size
  layout(location = 2) in vec4 aColorFlash;  // r, g, b, flash

  uniform vec2 uResolution;

  out vec2 vLocal;
  out vec3 vColor;
  out float vFlash;
  out float vSize;
  out vec2 vRotCS; // cos, sin

  void main() {
    float c = cos(aPosAngSize.z);
    float s = sin(aPosAngSize.z);
    float padSize = aPosAngSize.w + 1.5; // margines pod SDF antyaliasing
    vec2 scaled = aCorner * padSize;
    vec2 rotated = vec2(scaled.x * c - scaled.y * s, scaled.x * s + scaled.y * c);
    vec2 world = aPosAngSize.xy + rotated;

    vec2 clip = (world / uResolution) * 2.0 - 1.0;
    clip.y = -clip.y;
    gl_Position = vec4(clip, 0.0, 1.0);

    vLocal = scaled;
    vColor = aColorFlash.rgb;
    vFlash = aColorFlash.a;
    vSize = aPosAngSize.w;
    vRotCS = vec2(c, s);
  }`;

  const TILE_FS = `#version 300 es
  precision highp float;

  in vec2 vLocal;
  in vec3 vColor;
  in float vFlash;
  in float vSize;
  in vec2 vRotCS;

  uniform float uMaterial; // 0 = metal, 1 = ceramic, 2 = glass
  uniform vec3 uFlashColor;

  out vec4 outColor;

  void main() {
    float halfSize = vSize * 0.5;
    float radius = clamp(vSize * 0.19, 1.6, 3.2);
    vec2 q = abs(vLocal) - vec2(halfSize - radius);
    float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;

    float alpha = 1.0 - smoothstep(-0.6, 0.65, sdf);
    if (alpha < 0.01) discard;

    // Wektor do krawędzi w przestrzeni świata (światło zawsze z lewego górnego rogu)
    vec2 worldN = normalize(vec2(
      vLocal.x * vRotCS.x - vLocal.y * vRotCS.y,
      vLocal.x * vRotCS.y + vLocal.y * vRotCS.x
    ) + 0.0001);
    float lightDir = dot(worldN, normalize(vec2(-0.72, -0.82)));

    // Faza 2.5D przy brzegu mikrokostki
    float edgeBand = 1.0 - smoothstep(0.0, max(1.5, vSize * 0.22), -sdf);
    vec3 col = vColor;

    // Subtelny gradient głębi po powierzchni kryształka
    float diagShade = clamp((-vLocal.x - vLocal.y) / max(1.0, vSize), -0.5, 0.5);
    col *= 1.0 + diagShade * 0.16;

    if (uMaterial < 0.5) {
      // Metal: wyraźna, ciepła faza świetlna, delikatny połysk szczotkowany i ciemniejszy rant
      float brush = sin(vLocal.y * 1.9 + vLocal.x * 0.35) * 0.015;
      col += vec3(0.28, 0.24, 0.18) * max(0.0, lightDir) * edgeBand;
      col -= vec3(0.20, 0.19, 0.22) * max(0.0, -lightDir) * edgeBand;
      col += vec3(0.11, 0.095, 0.075) * pow(max(0.0, diagShade + 0.30), 2.8);
      col += vec3(brush);
    } else if (uMaterial < 1.5) {
      // Ceramika: miękkie, aksamitne szkliwo i ciepły cień
      float glaze = smoothstep(-halfSize, halfSize * 0.65, -vLocal.y - vLocal.x * 0.35);
      col += vec3(0.17, 0.145, 0.115) * max(0.0, lightDir) * edgeBand;
      col -= vec3(0.15, 0.125, 0.105) * max(0.0, -lightDir) * edgeBand;
      col = mix(col, col * 1.09 + vec3(0.032, 0.026, 0.02), glaze * 0.62);
    } else {
      // Mleczne szkło: świetlista krawędź refrakcyjna i delikatne wewnętrzne rozproszenie
      float innerCore = 1.0 - smoothstep(0.0, halfSize * 0.96, length(vLocal));
      col += vColor * 0.22 * innerCore;
      col += vec3(0.36, 0.42, 0.50) * max(0.0, lightDir) * edgeBand;
      col += vec3(0.14, 0.22, 0.30) * edgeBand * 0.65;
      col += vec3(0.06, 0.09, 0.14) * pow(max(0.0, -lightDir), 2.0) * edgeBand;
      alpha *= 0.93;
    }

    // Błysk przy drganiu, wskoczeniu na miejsce lub fali światła po mozaice
    col = mix(col, uFlashColor, clamp(vFlash, 0.0, 0.85));

    outColor = vec4(col, alpha);
  }`;

  class EntropyRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.width = 1;
      this.height = 1;
      this.dpr = 1;
      this._dprCapped = false;
      this._lowFpsTimer = 0;

      this.mode = 'canvas2d';
      this.gl = null;
      this.ctx = null;

      this._cachedThemeId = null;
      this._cachedBlockCount = 0;
      this._blockColors01 = null; // Float32Array (N * 3)
      this._blockColorsCss = null; // Array<string> dla Canvas 2D fallback

      this._instanceData = new Float32Array(0);
      this._floorBins = new Float32Array(BIN_COUNT * 4);
      this._instanceCapacity = 0;

      this._tryInitWebGL2();
    }

    _tryInitWebGL2() {
      try {
        const gl = this.canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'high-performance',
        });
        if (!gl) {
          this._initCanvas2D();
          return;
        }

        const bgProg = createProgram(gl, BG_VS, BG_FS);
        const tileProg = createProgram(gl, TILE_VS, TILE_FS);

        const bgVao = gl.createVertexArray();

        const tileVao = gl.createVertexArray();
        gl.bindVertexArray(tileVao);

        // Statyczny quad
        const quadVerts = new Float32Array([
          -0.5, -0.5,
          0.5, -0.5,
          0.5, 0.5,
          -0.5, -0.5,
          0.5, 0.5,
          -0.5, 0.5,
        ]);
        const quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        // Dynamiczny bufor instancji
        const instanceBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
        const stride = FLOATS_PER_INSTANCE * 4;

        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
        gl.vertexAttribDivisor(1, 1);

        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
        gl.vertexAttribDivisor(2, 1);

        gl.bindVertexArray(null);

        this.gl = gl;
        this.mode = 'webgl2';
        this.bgProg = bgProg;
        this.tileProg = tileProg;
        this.bgVao = bgVao;
        this.tileVao = tileVao;
        this.instanceBuf = instanceBuf;

        this.bgLoc = {
          uResolution: gl.getUniformLocation(bgProg, 'uResolution'),
          uBgInner: gl.getUniformLocation(bgProg, 'uBgInner'),
          uBgOuter: gl.getUniformLocation(bgProg, 'uBgOuter'),
          uFloorTop: gl.getUniformLocation(bgProg, 'uFloorTop'),
          uFloorBottom: gl.getUniformLocation(bgProg, 'uFloorBottom'),
          uFloorLine: gl.getUniformLocation(bgProg, 'uFloorLine'),
          uAmbientGlow: gl.getUniformLocation(bgProg, 'uAmbientGlow'),
          uMatrixRect: gl.getUniformLocation(bgProg, 'uMatrixRect'),
          uMatrixAlpha: gl.getUniformLocation(bgProg, 'uMatrixAlpha'),
          uScannerPos: gl.getUniformLocation(bgProg, 'uScannerPos'),
          uScannerAlpha: gl.getUniformLocation(bgProg, 'uScannerAlpha'),
          uScannerColor: gl.getUniformLocation(bgProg, 'uScannerColor'),
          uIsPortrait: gl.getUniformLocation(bgProg, 'uIsPortrait'),
          uFloorGlowBoost: gl.getUniformLocation(bgProg, 'uFloorGlowBoost'),
          uFloorY: gl.getUniformLocation(bgProg, 'uFloorY'),
          uLeftWallX: gl.getUniformLocation(bgProg, 'uLeftWallX'),
          uRightWallX: gl.getUniformLocation(bgProg, 'uRightWallX'),
          uGridCenter: gl.getUniformLocation(bgProg, 'uGridCenter'),
          uGridRadius: gl.getUniformLocation(bgProg, 'uGridRadius'),
          uFloorBins: gl.getUniformLocation(bgProg, 'uFloorBins'),
        };

        this.tileLoc = {
          uResolution: gl.getUniformLocation(tileProg, 'uResolution'),
          uMaterial: gl.getUniformLocation(tileProg, 'uMaterial'),
          uFlashColor: gl.getUniformLocation(tileProg, 'uFlashColor'),
        };

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      } catch (err) {
        console.warn('WebGL2 niedostępny, przełączam na Canvas 2D:', err);
        this._initCanvas2D();
      }
    }

    _initCanvas2D() {
      this.mode = 'canvas2d';
      this.gl = null;
      this.ctx = this.canvas.getContext('2d', { alpha: false });
    }

    resize(width, height) {
      const nextW = Math.max(1, Math.round(width));
      const nextH = Math.max(1, Math.round(height));
      const targetDpr = this._dprCapped ? 1 : Math.min(window.devicePixelRatio || 1, 2.0);

      if (nextW === this.width && nextH === this.height && targetDpr === this.dpr) {
        return;
      }

      this.width = nextW;
      this.height = nextH;
      this.dpr = targetDpr;

      const bw = Math.round(nextW * targetDpr);
      const bh = Math.round(nextH * targetDpr);
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.canvas.style.width = `${nextW}px`;
      this.canvas.style.height = `${nextH}px`;

      if (this.gl) {
        this.gl.viewport(0, 0, bw, bh);
      } else if (this.ctx) {
        this.ctx.setTransform(targetDpr, 0, 0, targetDpr, 0, 0);
      }
    }

    checkAdaptiveDpr(avgFps, dtSeconds) {
      if (this._dprCapped || this.dpr <= 1.05) return;
      if (avgFps > 0 && avgFps < 45) {
        this._lowFpsTimer += dtSeconds;
        if (this._lowFpsTimer > 1.5) {
          this._dprCapped = true;
          this.resize(this.width, this.height);
        }
      } else {
        this._lowFpsTimer = Math.max(0, this._lowFpsTimer - dtSeconds * 0.5);
      }
    }

    _ensureColors(theme, blocks) {
      const count = blocks.length;
      if (this._cachedThemeId === theme.id && this._cachedBlockCount === count) {
        return;
      }

      const c00 = hexToRgb01(theme.corners[0]);
      const c10 = hexToRgb01(theme.corners[1]);
      const c01 = hexToRgb01(theme.corners[2]);
      const c11 = hexToRgb01(theme.corners[3]);

      const colors01 = new Float32Array(count * 3);
      const colorsCss = this.mode === 'canvas2d' ? new Array(count) : null;

      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        const mu = 1 - b.u;
        const mv = 1 - b.v;
        const scale = 1 + b.shadeJitter;

        const r = clamp01((c00[0] * mu * mv + c10[0] * b.u * mv + c01[0] * mu * b.v + c11[0] * b.u * b.v) * scale);
        const g = clamp01((c00[1] * mu * mv + c10[1] * b.u * mv + c01[1] * mu * b.v + c11[1] * b.u * b.v) * scale);
        const bl = clamp01((c00[2] * mu * mv + c10[2] * b.u * mv + c01[2] * mu * b.v + c11[2] * b.u * b.v) * scale);

        const o = i * 3;
        colors01[o] = r;
        colors01[o + 1] = g;
        colors01[o + 2] = bl;

        if (colorsCss) {
          colorsCss[i] = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(bl * 255)})`;
        }
      }

      this._cachedThemeId = theme.id;
      this._cachedBlockCount = count;
      this._blockColors01 = colors01;
      this._blockColorsCss = colorsCss;

      if (this.gl && count > this._instanceCapacity) {
        this._instanceCapacity = count;
        this._instanceData = new Float32Array(count * FLOATS_PER_INSTANCE);
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
        gl.bufferData(gl.ARRAY_BUFFER, this._instanceData.byteLength, gl.DYNAMIC_DRAW);
      }
    }

    _parseRgbaUniform(str) {
      if (str.startsWith('#')) {
        const rgb = hexToRgb01(str);
        return [rgb[0], rgb[1], rgb[2], 1];
      }
      const match = str.match(/[\d.]+/g);
      if (!match) return [0, 0, 0, 0];
      return [
        parseFloat(match[0]) / 255,
        parseFloat(match[1]) / 255,
        parseFloat(match[2]) / 255,
        match.length > 3 ? parseFloat(match[3]) : 1,
      ];
    }

    _renderWebGL2(state, theme) {
      const gl = this.gl;
      const blocks = state.blocks;
      const count = blocks.length;
      const layout = state.layout;
      const colors01 = this._blockColors01;
      const inst = this._instanceData;
      const bins = this._floorBins;
      bins.fill(0);

      const isOrder = state.phase === root.PHASES.ORDER;
      const sweep = state.completeSweep;
      const sheen = state.sheenProgress;
      const span = Math.max(1, layout.rightWallX - layout.leftWallX);
      const floorY = layout.floorY;

      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        const co = i * 3;
        const r = colors01[co];
        const g = colors01[co + 1];
        const bl = colors01[co + 2];

        let x = b.x;
        const y = b.y;
        if (b.shudder > 0) {
          x += Math.sin(i * 19.7 + state.phaseTime * 68) * b.shudder * 1.4;
        }

        let flash = 0;
        if (b.shudder > 0) flash = b.shudder * 0.45;
        else if (b.snapPulse > 0) flash = b.snapPulse * 0.65;

        if (sweep >= 0) {
          const diag = b.u * 0.65 + b.v * 0.35;
          const dist = Math.abs(diag - sweep);
          if (dist < 0.14) flash = Math.max(flash, (1 - dist / 0.14) * 0.52);
        } else if (isOrder) {
          const diag = b.u * 0.72 + b.v * 0.28;
          const band = sheen * 1.45 - 0.2;
          const dist = Math.abs(diag - band);
          if (dist < 0.12) flash = Math.max(flash, (1 - dist / 0.12) * 0.28);
        }

        const io = i * FLOATS_PER_INSTANCE;
        inst[io] = x;
        inst[io + 1] = y;
        inst[io + 2] = b.angle;
        inst[io + 3] = b.size;
        inst[io + 4] = r;
        inst[io + 5] = g;
        inst[io + 6] = bl;
        inst[io + 7] = flash;

        // Agregacja odbicia kopca w 16 pasmach podłogi
        const distFloor = floorY - (y + b.size * 0.5);
        if (distFloor < 90 && distFloor > -16) {
          let bi = Math.floor(((x - layout.leftWallX) / span) * BIN_COUNT);
          if (bi < 0) bi = 0;
          else if (bi >= BIN_COUNT) bi = BIN_COUNT - 1;
          const weight = 1 - Math.abs(distFloor) / 90;
          const bo = bi * 4;
          bins[bo] += r * weight;
          bins[bo + 1] += g * weight;
          bins[bo + 2] += bl * weight;
          bins[bo + 3] += weight;
        }
      }

      for (let i = 0; i < BIN_COUNT; i++) {
        const bo = i * 4;
        const w = bins[bo + 3];
        if (w > 0.2) {
          bins[bo] /= w;
          bins[bo + 1] /= w;
          bins[bo + 2] /= w;
          bins[bo + 3] = Math.min(1.0, w * 0.045);
        } else {
          bins[bo + 3] = 0;
        }
      }

      // 1. Tło + podłoga + łuna
      gl.useProgram(this.bgProg);
      gl.bindVertexArray(this.bgVao);

      const bgIn = hexToRgb01(theme.bgInner);
      const bgOut = hexToRgb01(theme.bgOuter);
      const flTop = hexToRgb01(theme.floorTop);
      const flBot = hexToRgb01(theme.floorBottom);
      const flLine = this._parseRgbaUniform(theme.floorLine);
      const amb = this._parseRgbaUniform(theme.ambientGlow);
      const matrixAlpha = isOrder ? 0 : state.phase === root.PHASES.DEFRAG ? 1.0 : 0.45;
      const scanColor = hexToRgb01(theme.scannerColor || theme.flashColor);
      const glowBoost = state.phase === root.PHASES.REST ? 1.0 : 0.0;

      gl.uniform2f(this.bgLoc.uResolution, state.width, state.height);
      gl.uniform3f(this.bgLoc.uBgInner, bgIn[0], bgIn[1], bgIn[2]);
      gl.uniform3f(this.bgLoc.uBgOuter, bgOut[0], bgOut[1], bgOut[2]);
      gl.uniform3f(this.bgLoc.uFloorTop, flTop[0], flTop[1], flTop[2]);
      gl.uniform3f(this.bgLoc.uFloorBottom, flBot[0], flBot[1], flBot[2]);
      gl.uniform4f(this.bgLoc.uFloorLine, flLine[0], flLine[1], flLine[2], flLine[3]);
      gl.uniform4f(this.bgLoc.uAmbientGlow, amb[0], amb[1], amb[2], amb[3]);
      gl.uniform4f(
        this.bgLoc.uMatrixRect,
        layout.gridLeft,
        layout.gridTop,
        layout.gridLeft + layout.gridWidth,
        layout.gridTop + layout.gridHeight
      );
      gl.uniform1f(this.bgLoc.uMatrixAlpha, matrixAlpha);
      gl.uniform1f(this.bgLoc.uScannerPos, state.scannerPos >= 0 ? state.scannerPos : 0);
      gl.uniform1f(this.bgLoc.uScannerAlpha, state.scannerAlpha || 0);
      gl.uniform3f(this.bgLoc.uScannerColor, scanColor[0], scanColor[1], scanColor[2]);
      gl.uniform1f(this.bgLoc.uIsPortrait, layout.isPortrait ? 1.0 : 0.0);
      gl.uniform1f(this.bgLoc.uFloorGlowBoost, glowBoost);
      gl.uniform1f(this.bgLoc.uFloorY, layout.floorY);
      gl.uniform1f(this.bgLoc.uLeftWallX, layout.leftWallX);
      gl.uniform1f(this.bgLoc.uRightWallX, layout.rightWallX);
      gl.uniform2f(this.bgLoc.uGridCenter, layout.gridCenterX, layout.gridCenterY);
      gl.uniform1f(this.bgLoc.uGridRadius, Math.max(layout.gridWidth, layout.gridHeight) * 0.9);
      gl.uniform4fv(this.bgLoc.uFloorBins, bins);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Wszystkie 1600 mikrokostek w jednym wywołaniu GPU
      gl.useProgram(this.tileProg);
      gl.bindVertexArray(this.tileVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, count * FLOATS_PER_INSTANCE));

      const flashRgb = hexToRgb01(theme.flashColor);
      gl.uniform2f(this.tileLoc.uResolution, state.width, state.height);
      gl.uniform1f(this.tileLoc.uMaterial, materialToId(theme.material));
      gl.uniform3f(this.tileLoc.uFlashColor, flashRgb[0], flashRgb[1], flashRgb[2]);

      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }

    _renderCanvas2D(state, theme) {
      const ctx = this.ctx;
      const { width, height, layout, blocks } = state;
      const colors = this._blockColorsCss;

      ctx.fillStyle = theme.bgOuter;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = theme.floorTop;
      ctx.fillRect(0, layout.floorY, width, height - layout.floorY);
      ctx.fillStyle = theme.floorLine;
      ctx.fillRect(0, layout.floorY, width, 1);

      const dpr = this.dpr;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const size = b.size;
        const half = size * 0.5;
        ctx.fillStyle = colors[i];
        if (Math.abs(b.angle) > 0.01) {
          const c = Math.cos(b.angle) * dpr;
          const s = Math.sin(b.angle) * dpr;
          ctx.setTransform(c, s, -s, c, b.x * dpr, b.y * dpr);
          ctx.fillRect(-half, -half, size, size);
        } else {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillRect(b.x - half, b.y - half, size, size);
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    render(state) {
      const theme = (root.THEMES && root.THEMES[state.themeId]) || root.THEMES.obsidian;
      this._ensureColors(theme, state.blocks);

      if (this.gl) {
        this._renderWebGL2(state, theme);
      } else {
        this._renderCanvas2D(state, theme);
      }
    }
  }

  root.EntropyRenderer = EntropyRenderer;
})();
