(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const BIN_COUNT = 32;
  const FLOATS_PER_INSTANCE = 12; // x, y, angle, size, r, g, b, flash, depthAO, spinEnergy, kintsugi, seed
  const DUST_FLOATS_PER_INSTANCE = 4; // x, y, radius, alpha

  function hexToRgb01(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function pseudoRand(seed) {
    const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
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
  uniform vec3 uHorizonGlow;
  uniform vec3 uKintsugiColor;
  uniform vec4 uMatrixRect; // left, top, right, bottom (px)
  uniform float uMatrixAlpha;
  uniform float uScannerPos;
  uniform float uScannerAlpha;
  uniform vec3 uScannerColor;
  uniform float uIsPortrait;
  uniform float uFloorGlowBoost;
  uniform float uResonanceWave;
  uniform vec3 uResonanceOrigin; // u, v, radial(0/1)
  uniform float uTime;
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

    // Oddychająca poświata za mozaiką
    float haloDist = length(px - uGridCenter) / max(1.0, uGridRadius * 1.08);
    float breath = 0.92 + 0.08 * sin(uTime * 0.65);
    float halo = pow(max(0.0, 1.0 - haloDist), 1.85) * uAmbientGlow.a * breath;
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
        col = mix(col, vec3(0.86, 0.90, 0.98), 0.08 * uMatrixAlpha);
      }
    }

    // Subtelna fala rezonansu w tle przy domknięciu DEFRAG
    if (uResonanceWave >= 0.0 && uResonanceWave <= 1.45) {
      vec2 matrixSize = max(vec2(1.0), uMatrixRect.zw - uMatrixRect.xy);
      vec2 uvM = (px - uMatrixRect.xy) / matrixSize;
      float metric = uResonanceOrigin.z > 0.5
        ? length(uvM - uResonanceOrigin.xy) / 0.78
        : (uvM.x * 0.68 + uvM.y * 0.32);
      float ringDist = abs(metric - uResonanceWave);
      float ring = exp(-ringDist * 11.0) * (1.0 - clamp(uResonanceWave / 1.45, 0.0, 1.0));
      float padMask = smoothstep(-0.35, 0.04, uvM.x) * smoothstep(1.35, 0.96, uvM.x)
                    * smoothstep(-0.35, 0.04, uvM.y) * smoothstep(1.35, 0.96, uvM.y);
      col += uKintsugiColor * ring * padMask * 0.16;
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
        float softHalo = exp(-dist * 0.032) * 0.19;
        float crispCore = exp(-dist * 0.52) * 0.38;
        col += uScannerColor * (softHalo + crispCore) * uScannerAlpha * edgeMask;
      }
    }

    // Delikatna mgiełka atmosferyczna tuż nad linią horyzontu
    if (px.y < uFloorY && px.y > uFloorY - 90.0) {
      float mist = exp(-(uFloorY - px.y) * 0.045);
      float xCenter = 1.0 - min(1.0, abs(px.x - uResolution.x * 0.5) / (uResolution.x * 0.55));
      col += uHorizonGlow * mist * (0.025 + 0.03 * xCenter);
    }

    // Bogatsza podłoga: dwuwarstwowe lustrzane odbicie, cień kontaktowy i linia horyzontu
    if (px.y >= uFloorY) {
      float dy = px.y - uFloorY;
      float fT = clamp(dy / max(1.0, uResolution.y - uFloorY), 0.0, 1.0);
      col = mix(uFloorTop, uFloorBottom, fT);

      // Subtelna mikro-tekstura głębi (delikatne poziome smugi odbicia)
      float ripple = 0.96 + 0.04 * sin(dy * 0.42 + px.x * 0.02 + uTime * 0.35);

      float span = max(1.0, uRightWallX - uLeftWallX);
      float tBin = (px.x - uLeftWallX) / span;
      if (tBin >= -0.04 && tBin <= 1.04) {
        float binF = clamp(tBin, 0.0, 0.9999) * float(${BIN_COUNT - 1});
        int i0 = int(floor(binF));
        int i1 = min(${BIN_COUNT - 1}, i0 + 1);
        float frac = fract(binF);
        vec4 nearCol = mix(uFloorBins[i0], uFloorBins[i1], frac);

        // Szersze, rozmyte próbkowanie dla miękkiej drugiej warstwy odbicia
        int lIdx = max(0, i0 - 1);
        int rIdx = min(${BIN_COUNT - 1}, i1 + 1);
        vec4 wideCol = (nearCol * 2.0 + uFloorBins[lIdx] + uFloorBins[rIdx]) * 0.25;

        // Cień kontaktowy u samej nasady kopca
        float contactShadow = exp(-dy * 0.38) * clamp(nearCol.a * 1.45, 0.0, 0.42);
        col *= (1.0 - contactShadow);

        // Warstwa 1: bliskie, żywe lustrzane odbicie z miękkim wygaszeniem na brzegach kopca
        float edgeFade = smoothstep(-0.02, 0.06, tBin) * smoothstep(1.02, 0.94, tBin);
        float yNear = exp(-dy * 0.095);
        // Warstwa 2: miękkie, rozproszone odbicie w głąb podłogi
        float yWide = exp(-dy * 0.032);
        float boost = (0.56 + uFloorGlowBoost * 0.32) * edgeFade;

        col += nearCol.rgb * nearCol.a * yNear * boost * ripple * 0.92;
        col += wideCol.rgb * wideCol.a * yWide * boost * 0.52;
      }

      // Świetlista linia horyzontu z miękkim blaskiem na środku
      if (dy < 2.2) {
        float xMid = 1.0 - min(1.0, abs(px.x - uResolution.x * 0.5) / (uResolution.x * 0.48));
        float lineFade = exp(-dy * 1.15);
        col = mix(col, uFloorLine.rgb, uFloorLine.a * lineFade);
        col += uHorizonGlow * (0.09 + 0.14 * xMid * xMid) * exp(-dy * 1.8);
      }
    }

    outColor = vec4(col, 1.0);
  }`;

  const DUST_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec2 aCorner;
  layout(location = 1) in vec4 aDust; // x, y, radius, alpha

  uniform vec2 uResolution;

  out vec2 vUv;
  out float vAlpha;

  void main() {
    vec2 world = aDust.xy + aCorner * (aDust.z * 2.0);
    vec2 clip = (world / uResolution) * 2.0 - 1.0;
    clip.y = -clip.y;
    gl_Position = vec4(clip, 0.0, 1.0);
    vUv = aCorner * 2.0; // [-1, 1]
    vAlpha = aDust.w;
  }`;

  const DUST_FS = `#version 300 es
  precision highp float;

  in vec2 vUv;
  in float vAlpha;

  uniform vec3 uDustColor;

  out vec4 outColor;

  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float soft = pow(1.0 - r, 2.4);
    float core = exp(-r * r * 10.0) * 0.6;
    outColor = vec4(uDustColor, (soft * 0.55 + core) * vAlpha);
  }`;

  const TILE_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec2 aCorner;      // [-0.5, 0.5]
  layout(location = 1) in vec4 aPosAngSize;  // x, y, angle, size
  layout(location = 2) in vec4 aColorFlash;  // r, g, b, flash
  layout(location = 3) in vec4 aMeta;        // depthAO, spinEnergy, kintsugi, seed

  uniform vec2 uResolution;

  out vec2 vLocal;
  out vec3 vColor;
  out float vFlash;
  out float vSize;
  out float vAngle;
  out vec2 vRotCS;
  out vec4 vMeta;

  void main() {
    float c = cos(aPosAngSize.z);
    float s = sin(aPosAngSize.z);
    // Margines pod SDF antyaliasing + miękki cień kontaktowy + jednoprzebiegowy soft bloom
    float padSize = aPosAngSize.w + 7.5;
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
    vAngle = aPosAngSize.z;
    vRotCS = vec2(c, s);
    vMeta = aMeta;
  }`;

  const TILE_FS = `#version 300 es
  precision highp float;

  in vec2 vLocal;
  in vec3 vColor;
  in float vFlash;
  in float vSize;
  in float vAngle;
  in vec2 vRotCS;
  in vec4 vMeta; // depthAO, spinEnergy, kintsugi, seed

  uniform float uMaterial; // 0 = metal, 1 = ceramic, 2 = glass
  uniform vec3 uFlashColor;
  uniform vec3 uKintsugiColor;
  uniform vec3 uHorizonGlow;

  out vec4 outColor;

  void main() {
    float depthAO = vMeta.x;
    float spinEnergy = vMeta.y;
    float kintsugi = vMeta.z;
    float seed = vMeta.w;

    float halfSize = vSize * 0.5;
    float radius = clamp(vSize * 0.19, 1.6, 3.2);
    vec2 inner = vec2(halfSize - radius);
    vec2 q = abs(vLocal) - inner;
    float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;

    // Obszar poza bryłą kostki: miękki cień kontaktowy + jednoprzebiegowy soft bloom
    if (sdf > 0.65) {
      // Cień kontaktowy lekko przesunięty w dół i w prawo
      vec2 shQ = abs(vLocal - vec2(1.1, 1.7)) - inner;
      float shSdf = length(max(shQ, 0.0)) + min(max(shQ.x, shQ.y), 0.0) - radius;
      float shadowAlpha = exp(-max(0.0, shSdf) * 0.68) * 0.28 * (1.0 - clamp(vFlash * 0.75, 0.0, 0.75));

      // Jednoprzebiegowy soft bloom (aktywny przy błysku, kintsugi, obrocie lub w zorzy)
      float glassBase = uMaterial > 1.5 ? 0.16 : 0.0;
      float bloomEnergy = clamp(vFlash * 0.9 + kintsugi * 0.55 + spinEnergy * 0.22 + glassBase, 0.0, 1.2);
      float bloomFalloff = exp(-sdf * 0.56);
      float bloomAlpha = bloomFalloff * bloomEnergy * 0.34;

      float totalA = shadowAlpha + bloomAlpha;
      if (totalA < 0.008) discard;

      vec3 bloomCol = mix(vColor, uKintsugiColor, clamp(kintsugi * 0.85, 0.0, 1.0));
      bloomCol = mix(bloomCol, uFlashColor, clamp(vFlash * 0.55, 0.0, 0.65));
      vec3 outC = (bloomCol * bloomAlpha) / max(0.001, totalA);
      outColor = vec4(outC, clamp(totalA, 0.0, 0.65));
      return;
    }

    float alpha = 1.0 - smoothstep(-0.6, 0.65, sdf);
    if (alpha < 0.01) discard;

    // Wektor do krawędzi w przestrzeni świata (główne światło z lewego górnego rogu)
    vec2 worldN = normalize(vec2(
      vLocal.x * vRotCS.x - vLocal.y * vRotCS.y,
      vLocal.x * vRotCS.y + vLocal.y * vRotCS.x
    ) + 0.0001);
    float lightDir = dot(worldN, normalize(vec2(-0.72, -0.82)));
    float bounceDir = max(0.0, dot(worldN, vec2(0.0, 1.0)));

    // Faza 2.5D przy brzegu mikrokostki
    float edgeBand = 1.0 - smoothstep(0.0, max(1.5, vSize * 0.24), -sdf);
    vec3 col = vColor;

    // Subtelny gradient głębi po powierzchni kryształka
    float diagShade = clamp((-vLocal.x - vLocal.y) / max(1.0, vSize), -0.5, 0.5);
    col *= 1.0 + diagShade * 0.16;

    // Dynamiczny kątowy błysk (Dynamic Specular) reagujący na obrót i spinEnergy
    float tiltPhase = vAngle * 2.0 + seed * 3.14159 - 0.65;
    float specGlint = pow(abs(cos(tiltPhase)), 16.0) * (0.12 + 0.88 * spinEnergy);
    float sweepLine = exp(-pow(((vLocal.x * 0.65 + vLocal.y * 0.76) / max(1.0, vSize)) - sin(tiltPhase) * 0.38, 2.0) * 26.0);

    if (uMaterial < 0.5) {
      // Obsidian: anizotropowy połysk szczotkowanego metalu + ciepła faza szampańska
      float brush = sin(vLocal.y * 2.3 + vLocal.x * 0.28 + seed * 6.0) * 0.018;
      float aniso = exp(-pow((vLocal.y - sin(vAngle * 1.5) * halfSize * 0.45) / max(1.0, halfSize * 0.42), 2.0));
      col += vec3(0.32, 0.27, 0.20) * max(0.0, lightDir) * edgeBand;
      col -= vec3(0.22, 0.20, 0.24) * max(0.0, -lightDir) * edgeBand;
      col += vec3(0.14, 0.12, 0.09) * pow(max(0.0, diagShade + 0.30), 2.6);
      col += vec3(0.34, 0.28, 0.19) * (specGlint * 0.65 + aniso * 0.18 * (0.35 + spinEnergy * 0.65));
      col += vec3(0.16, 0.14, 0.11) * sweepLine * spinEnergy * 0.55;
      col += uHorizonGlow * bounceDir * edgeBand * 0.12;
      col += vec3(brush);
    } else if (uMaterial < 1.5) {
      // Ceramika: ciepłe szkliwo raku z delikatną fakturą + złote kintsugi przy pękaniu i domknięciu
      float glaze = smoothstep(-halfSize, halfSize * 0.65, -vLocal.y - vLocal.x * 0.35);
      float grain = sin(vLocal.x * 3.1 + seed * 19.0) * cos(vLocal.y * 2.7 - seed * 11.0) * 0.014;
      col += vec3(0.19, 0.16, 0.12) * max(0.0, lightDir) * edgeBand;
      col -= vec3(0.16, 0.13, 0.11) * max(0.0, -lightDir) * edgeBand;
      col = mix(col, col * 1.11 + vec3(0.036, 0.028, 0.02), glaze * 0.62);
      col += vec3(0.26, 0.21, 0.14) * specGlint * 0.38;
      // Złote żyłki / krawędzie kintsugi
      float kintsugiVein = smoothstep(0.54, 0.95, sin((vLocal.x * 0.9 - vLocal.y * 0.7) * 1.1 + seed * 9.0));
      col += uKintsugiColor * (edgeBand * kintsugi * 1.35 + kintsugiVein * kintsugi * 0.38);
      col += vec3(grain);
    } else {
      // Zorza: mleczne szkło z refrakcją dyspersyjną i wewnętrzną poświatą
      float innerCore = 1.0 - smoothstep(0.0, halfSize * 0.96, length(vLocal));
      col += vColor * (0.26 + spinEnergy * 0.14) * innerCore;
      col += vec3(0.40, 0.46, 0.54) * max(0.0, lightDir) * edgeBand;
      // Subtelna dyspersja krawędzi (cyjan / fiolet)
      vec3 refractTint = mix(vec3(0.12, 0.36, 0.46), vec3(0.32, 0.16, 0.46), clamp(worldN.x * 0.5 + 0.5, 0.0, 1.0));
      col += refractTint * edgeBand * (0.65 + spinEnergy * 0.35);
      col += vec3(0.36, 0.48, 0.58) * (specGlint * 0.78 + sweepLine * spinEnergy * 0.68);
      col += vec3(0.08, 0.11, 0.18) * pow(max(0.0, -lightDir), 2.0) * edgeBand;
      alpha *= 0.92;
    }

    // Subtelne kintsugi w pozostałych motywach przy pękaniu/domknięciu
    if (uMaterial < 0.5 || uMaterial > 1.5) {
      col += uKintsugiColor * edgeBand * kintsugi * 0.55;
    }

    // Pseudo-AO w głębi kopca dla namacalnej trójwymiarowości warstw
    col *= 1.0 - depthAO * 0.34;

    // Błysk przy drganiu, wskoczeniu na miejsce lub fali rezonansu
    col = mix(col, uFlashColor, clamp(vFlash, 0.0, 0.86));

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

      this._dustCount = 72;
      this._dustSeeds = null;
      this._dustData = new Float32Array(this._dustCount * DUST_FLOATS_PER_INSTANCE);
      this._initDustSeeds(this._dustCount);

      this._tryInitWebGL2();
    }

    _initDustSeeds(count) {
      this._dustCount = count;
      const seeds = new Float32Array(count * 6); // u, v, speedX, speedY, radius, phase
      for (let i = 0; i < count; i++) {
        const o = i * 6;
        seeds[o] = pseudoRand(i * 19.3 + 1.1);
        seeds[o + 1] = pseudoRand(i * 37.7 + 4.3);
        seeds[o + 2] = (pseudoRand(i * 13.1 + 7.9) - 0.5) * 0.012;
        seeds[o + 3] = -(0.004 + pseudoRand(i * 29.5 + 2.7) * 0.010);
        seeds[o + 4] = 1.6 + pseudoRand(i * 41.3 + 5.1) * 3.4;
        seeds[o + 5] = pseudoRand(i * 53.9 + 9.4) * Math.PI * 2;
      }
      this._dustSeeds = seeds;
      this._dustData = new Float32Array(count * DUST_FLOATS_PER_INSTANCE);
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
        const dustProg = createProgram(gl, DUST_VS, DUST_FS);
        const tileProg = createProgram(gl, TILE_VS, TILE_FS);

        const bgVao = gl.createVertexArray();

        // Wspólny statyczny quad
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

        // VAO pyłków atmosfery
        const dustVao = gl.createVertexArray();
        gl.bindVertexArray(dustVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const dustBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
        gl.bufferData(gl.ARRAY_BUFFER, this._dustData.byteLength, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, DUST_FLOATS_PER_INSTANCE * 4, 0);
        gl.vertexAttribDivisor(1, 1);

        // VAO mikrokostek
        const tileVao = gl.createVertexArray();
        gl.bindVertexArray(tileVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const instanceBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
        const stride = FLOATS_PER_INSTANCE * 4;

        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
        gl.vertexAttribDivisor(1, 1);

        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
        gl.vertexAttribDivisor(2, 1);

        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 32);
        gl.vertexAttribDivisor(3, 1);

        gl.bindVertexArray(null);

        this.gl = gl;
        this.mode = 'webgl2';
        this.bgProg = bgProg;
        this.dustProg = dustProg;
        this.tileProg = tileProg;
        this.bgVao = bgVao;
        this.dustVao = dustVao;
        this.dustBuf = dustBuf;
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
          uHorizonGlow: gl.getUniformLocation(bgProg, 'uHorizonGlow'),
          uKintsugiColor: gl.getUniformLocation(bgProg, 'uKintsugiColor'),
          uMatrixRect: gl.getUniformLocation(bgProg, 'uMatrixRect'),
          uMatrixAlpha: gl.getUniformLocation(bgProg, 'uMatrixAlpha'),
          uScannerPos: gl.getUniformLocation(bgProg, 'uScannerPos'),
          uScannerAlpha: gl.getUniformLocation(bgProg, 'uScannerAlpha'),
          uScannerColor: gl.getUniformLocation(bgProg, 'uScannerColor'),
          uIsPortrait: gl.getUniformLocation(bgProg, 'uIsPortrait'),
          uFloorGlowBoost: gl.getUniformLocation(bgProg, 'uFloorGlowBoost'),
          uResonanceWave: gl.getUniformLocation(bgProg, 'uResonanceWave'),
          uResonanceOrigin: gl.getUniformLocation(bgProg, 'uResonanceOrigin'),
          uTime: gl.getUniformLocation(bgProg, 'uTime'),
          uFloorY: gl.getUniformLocation(bgProg, 'uFloorY'),
          uLeftWallX: gl.getUniformLocation(bgProg, 'uLeftWallX'),
          uRightWallX: gl.getUniformLocation(bgProg, 'uRightWallX'),
          uGridCenter: gl.getUniformLocation(bgProg, 'uGridCenter'),
          uGridRadius: gl.getUniformLocation(bgProg, 'uGridRadius'),
          uFloorBins: gl.getUniformLocation(bgProg, 'uFloorBins'),
        };

        this.dustLoc = {
          uResolution: gl.getUniformLocation(dustProg, 'uResolution'),
          uDustColor: gl.getUniformLocation(dustProg, 'uDustColor'),
        };

        this.tileLoc = {
          uResolution: gl.getUniformLocation(tileProg, 'uResolution'),
          uMaterial: gl.getUniformLocation(tileProg, 'uMaterial'),
          uFlashColor: gl.getUniformLocation(tileProg, 'uFlashColor'),
          uKintsugiColor: gl.getUniformLocation(tileProg, 'uKintsugiColor'),
          uHorizonGlow: gl.getUniformLocation(tileProg, 'uHorizonGlow'),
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

      const desiredDust = nextH > nextW ? 48 : 72;
      if (desiredDust !== this._dustCount) {
        this._initDustSeeds(desiredDust);
        if (this.gl && this.dustBuf) {
          this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.dustBuf);
          this.gl.bufferData(this.gl.ARRAY_BUFFER, this._dustData.byteLength, this.gl.DYNAMIC_DRAW);
        }
      }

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
      const resWave = typeof state.resonanceWave === 'number' ? state.resonanceWave : -1;
      const resOrig = state.resonanceOrigin || { u: 0.5, v: 0.5, radial: false };
      const t = state.elapsedTime || 0;
      const atmoEnergy = state.atmosphereEnergy || 0;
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

        let kintsugi = b.kintsugi || 0;
        if (resWave >= 0 && resWave <= 1.45) {
          const metric = resOrig.radial
            ? Math.hypot(b.u - resOrig.u, b.v - resOrig.v) / 0.78
            : b.u * 0.65 + b.v * 0.35;
          const dist = Math.abs(metric - resWave);
          if (dist < 0.14) {
            const w = (1 - dist / 0.14);
            flash = Math.max(flash, w * 0.58);
            kintsugi = Math.max(kintsugi, w * 0.92);
          }
        } else if (sweep >= 0) {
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
        inst[io + 8] = b.depthAO || 0;
        inst[io + 9] = b.spinEnergy || 0;
        inst[io + 10] = kintsugi;
        inst[io + 11] = b.seed || 0;

        // Agregacja odbicia kopca w 32 pasmach podłogi
        const distFloor = floorY - (y + b.size * 0.5);
        if (distFloor < 105 && distFloor > -16) {
          let bi = Math.floor(((x - layout.leftWallX) / span) * BIN_COUNT);
          if (bi < 0) bi = 0;
          else if (bi >= BIN_COUNT) bi = BIN_COUNT - 1;
          const weight = 1 - Math.abs(distFloor) / 105;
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
        if (w > 0.15) {
          bins[bo] /= w;
          bins[bo + 1] /= w;
          bins[bo + 2] /= w;
          bins[bo + 3] = Math.min(1.0, w * 0.085);
        } else {
          bins[bo + 3] = 0;
        }
      }

      // 1. Tło + podłoga + dwuwarstwowa łuna + linia horyzontu
      gl.useProgram(this.bgProg);
      gl.bindVertexArray(this.bgVao);

      const bgIn = hexToRgb01(theme.bgInner);
      const bgOut = hexToRgb01(theme.bgOuter);
      const flTop = hexToRgb01(theme.floorTop);
      const flBot = hexToRgb01(theme.floorBottom);
      const flLine = this._parseRgbaUniform(theme.floorLine);
      const amb = this._parseRgbaUniform(theme.ambientGlow);
      const horizonGlow = hexToRgb01(theme.horizonGlow || theme.flashColor);
      const kintsugiRgb = hexToRgb01(theme.kintsugiColor || theme.flashColor);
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
      gl.uniform3f(this.bgLoc.uHorizonGlow, horizonGlow[0], horizonGlow[1], horizonGlow[2]);
      gl.uniform3f(this.bgLoc.uKintsugiColor, kintsugiRgb[0], kintsugiRgb[1], kintsugiRgb[2]);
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
      gl.uniform1f(this.bgLoc.uResonanceWave, resWave);
      gl.uniform3f(this.bgLoc.uResonanceOrigin, resOrig.u, resOrig.v, resOrig.radial ? 1.0 : 0.0);
      gl.uniform1f(this.bgLoc.uTime, t);
      gl.uniform1f(this.bgLoc.uFloorY, layout.floorY);
      gl.uniform1f(this.bgLoc.uLeftWallX, layout.leftWallX);
      gl.uniform1f(this.bgLoc.uRightWallX, layout.rightWallX);
      gl.uniform2f(this.bgLoc.uGridCenter, layout.gridCenterX, layout.gridCenterY);
      gl.uniform1f(this.bgLoc.uGridRadius, Math.max(layout.gridWidth, layout.gridHeight) * 0.9);
      gl.uniform4fv(this.bgLoc.uFloorBins, bins);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Ultradelikatne mikro-pyłki światła w tle (oddech atmosfery)
      const dustSeeds = this._dustSeeds;
      const dustData = this._dustData;
      const resBoost = resWave >= 0 && resWave <= 1.2 ? (1 - resWave / 1.2) * 0.12 : 0;
      const speedMult = 1.0 + atmoEnergy * 1.4;
      for (let i = 0; i < this._dustCount; i++) {
        const so = i * 6;
        const u0 = dustSeeds[so];
        const v0 = dustSeeds[so + 1];
        const vx = dustSeeds[so + 2] * speedMult;
        const vy = dustSeeds[so + 3] * speedMult;
        const radius = dustSeeds[so + 4];
        const phase = dustSeeds[so + 5];

        let du = (u0 + t * vx + Math.sin(t * 0.35 + phase) * 0.012) % 1;
        if (du < 0) du += 1;
        let dv = (v0 + t * vy) % 1;
        if (dv < 0) dv += 1;

        const twinkle = 0.55 + 0.45 * Math.sin(t * 1.1 + phase);
        const alpha = (0.14 + atmoEnergy * 0.18 + resBoost) * twinkle;

        const dOut = i * DUST_FLOATS_PER_INSTANCE;
        dustData[dOut] = du * state.width;
        dustData[dOut + 1] = dv * layout.floorY;
        dustData[dOut + 2] = radius;
        dustData[dOut + 3] = alpha;
      }

      const dustColor = hexToRgb01(theme.dustColor || theme.flashColor);
      gl.useProgram(this.dustProg);
      gl.bindVertexArray(this.dustVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dustData);
      gl.uniform2f(this.dustLoc.uResolution, state.width, state.height);
      gl.uniform3f(this.dustLoc.uDustColor, dustColor[0], dustColor[1], dustColor[2]);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this._dustCount);

      // 3. Wszystkie mikrokostki w jednym wywołaniu GPU
      gl.useProgram(this.tileProg);
      gl.bindVertexArray(this.tileVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, count * FLOATS_PER_INSTANCE));

      const flashRgb = hexToRgb01(theme.flashColor);
      gl.uniform2f(this.tileLoc.uResolution, state.width, state.height);
      gl.uniform1f(this.tileLoc.uMaterial, materialToId(theme.material));
      gl.uniform3f(this.tileLoc.uFlashColor, flashRgb[0], flashRgb[1], flashRgb[2]);
      gl.uniform3f(this.tileLoc.uKintsugiColor, kintsugiRgb[0], kintsugiRgb[1], kintsugiRgb[2]);
      gl.uniform3f(this.tileLoc.uHorizonGlow, horizonGlow[0], horizonGlow[1], horizonGlow[2]);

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
