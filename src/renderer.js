(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const BIN_COUNT = 32;
  const FLOATS_PER_INSTANCE = 16; // posAngSize(4), colorFlash(4), meta(4), sculpt(4)
  const DUST_FLOATS_PER_INSTANCE = 4; // x, y, radius, alpha
  const TRAIL_FLOATS_PER_INSTANCE = 8; // x0, y0, x1, y1, r, g, b, alphaWithWidth
  const MAX_TRAILS = 1850; // ~1600 smug + 180 iskier

  function hexToRgb01(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function lerp3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function smoothstep(edge0, edge1, x) {
    if (edge0 === edge1) return x < edge0 ? 0 : 1;
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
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

  const FULLSCREEN_VS = `#version 300 es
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
  uniform vec3 uSpotColor;
  uniform vec4 uMatrixRect; // left, top, right, bottom (px)
  uniform float uMatrixAlpha;
  uniform float uScannerPos;
  uniform float uScannerAlpha;
  uniform vec3 uScannerColor;
  uniform float uIsPortrait;
  uniform float uFloorGlowBoost;
  uniform float uResonanceWave;
  uniform vec3 uResonanceOrigin;
  uniform float uTime;
  uniform float uFloorY;
  uniform float uLeftWallX;
  uniform float uRightWallX;
  uniform vec2 uGridCenter;
  uniform float uGridRadius;
  uniform float uFormType;
  uniform vec2 uLightPos;
  uniform vec4 uFloorBins[${BIN_COUNT}];

  void main() {
    vec2 px = vec2(vUv.x * uResolution.x, (1.0 - vUv.y) * uResolution.y);

    // Głęboka architektoniczna winieta tła
    vec2 bgCenter = vec2(uResolution.x * 0.5, uGridCenter.y + uResolution.y * 0.06);
    float bgDist = length(px - bgCenter) / (length(uResolution) * 0.72);
    vec3 col = mix(uBgInner, uBgOuter, clamp(bgDist, 0.0, 1.0));

    // Wolumetryczne światło galeryjne kierowane delikatnie w stronę ruchomego reflektora
    vec2 lightSrc = vec2(mix(uResolution.x * 0.14, uLightPos.x, 0.25), -uResolution.y * 0.28);
    vec2 toPx = px - lightSrc;
    vec2 toTarget = normalize(uLightPos - lightSrc + vec2(0.001));
    float targetAngle = atan(toTarget.y, toTarget.x);
    float rayLen = length(toPx);
    float rayAngle = atan(toPx.y, toPx.x);
    float beam1 = exp(-pow((rayAngle - targetAngle) * 5.0, 2.0));
    float beam2 = exp(-pow((rayAngle - (targetAngle + 0.24)) * 7.8, 2.0));
    float beamAtt = exp(-rayLen / max(1.0, length(uResolution) * 0.88));
    float shimmer = 0.88 + 0.12 * sin(rayAngle * 14.0 + uTime * 0.28);
    col += uSpotColor * (beam1 * 0.048 + beam2 * 0.024) * beamAtt * shimmer;

    // Oddychająca poświata za monolitem
    float haloDist = length(px - uGridCenter) / max(1.0, uGridRadius * 1.12);
    float breath = 0.90 + 0.10 * sin(uTime * 0.62);
    float halo = pow(max(0.0, 1.0 - haloDist), 1.95) * uAmbientGlow.a * breath;
    col += uAmbientGlow.rgb * halo * 1.25;

    // Precyzyjna, architektoniczna rama dopasowana do aktualnej formy rzeźby
    if (uMatrixAlpha > 0.001) {
      bool onBorder = false;
      if (uFormType < 0.5) {
        vec2 padMin = uMatrixRect.xy - vec2(7.0);
        vec2 padMax = uMatrixRect.zw + vec2(7.0);
        bool insideX = px.x >= padMin.x && px.x <= padMax.x;
        bool insideY = px.y >= padMin.y && px.y <= padMax.y;
        onBorder = (insideX && (abs(px.y - padMin.y) < 0.7 || abs(px.y - padMax.y) < 0.7)) ||
                   (insideY && (abs(px.x - padMin.x) < 0.7 || abs(px.x - padMax.x) < 0.7));
      } else if (uFormType < 2.5) {
        float ringR = min(uMatrixRect.z - uMatrixRect.x, uMatrixRect.w - uMatrixRect.y) * 0.52 + 8.0;
        float distC = length(px - uGridCenter);
        onBorder = abs(distC - ringR) < 0.75;
      } else {
        vec2 mSize = max(vec2(1.0), uMatrixRect.zw - uMatrixRect.xy);
        float rx = mSize.x * 0.45 + 10.0;
        float ry = mSize.y * 0.52 + 10.0;
        float dDiam = abs(px.x - uGridCenter.x) / rx + abs(px.y - uGridCenter.y) / ry;
        onBorder = abs(dDiam - 1.0) < 0.0045;
      }
      if (onBorder) {
        col = mix(col, uHorizonGlow, 0.12 * uMatrixAlpha);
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
      float ring = exp(-ringDist * 10.5) * (1.0 - clamp(uResonanceWave / 1.45, 0.0, 1.0));
      float padMask = smoothstep(-0.35, 0.04, uvM.x) * smoothstep(1.35, 0.96, uvM.x)
                    * smoothstep(-0.35, 0.04, uvM.y) * smoothstep(1.35, 0.96, uvM.y);
      col += uKintsugiColor * ring * padMask * 0.24;
    }

    // Elegancka wiązka skanera światła w DEFRAG Trybie 2
    if (uScannerAlpha > 0.001) {
      vec2 padMin = uMatrixRect.xy - vec2(14.0);
      vec2 padMax = uMatrixRect.zw + vec2(14.0);
      if (px.x >= padMin.x && px.x <= padMax.x && px.y >= padMin.y && px.y <= padMax.y) {
        float beamPos = uIsPortrait > 0.5
          ? mix(uMatrixRect.y, uMatrixRect.w, uScannerPos)
          : mix(uMatrixRect.x, uMatrixRect.z, uScannerPos);
        float coord = uIsPortrait > 0.5 ? px.y : px.x;
        float dist = abs(coord - beamPos);
        float edgeMask = uIsPortrait > 0.5
          ? smoothstep(padMin.x, uMatrixRect.x + 18.0, px.x) * smoothstep(padMax.x, uMatrixRect.z - 18.0, px.x)
          : smoothstep(padMin.y, uMatrixRect.y + 18.0, px.y) * smoothstep(padMax.y, uMatrixRect.w - 18.0, px.y);
        float softHalo = exp(-dist * 0.032) * 0.24;
        float crispCore = exp(-dist * 0.58) * 0.52;
        col += uScannerColor * (softHalo + crispCore) * uScannerAlpha * edgeMask;
      }
    }

    // Delikatna mgiełka atmosferyczna tuż nad bazaltową podłogą
    if (px.y < uFloorY && px.y > uFloorY - 96.0) {
      float mist = exp(-(uFloorY - px.y) * 0.042);
      float xCenter = 1.0 - min(1.0, abs(px.x - uResolution.x * 0.5) / (uResolution.x * 0.55));
      col += uHorizonGlow * mist * (0.022 + 0.036 * xCenter);
    }

    // Podłoga z wypolerowanego czarnego bazaltu: dwuwarstwowe odbicie + kaustyka + horyzont
    if (px.y >= uFloorY) {
      float dy = px.y - uFloorY;
      float fT = clamp(dy / max(1.0, uResolution.y - uFloorY), 0.0, 1.0);
      col = mix(uFloorTop, uFloorBottom, fT);

      // Subtelne tańczące kaustyki świetlne na wypolerowanym bazalcie
      float cWave1 = sin(px.x * 0.032 + dy * 0.14 + uTime * 0.42);
      float cWave2 = cos(px.x * 0.021 - dy * 0.19 - uTime * 0.31);
      float caustic = 0.88 + 0.16 * smoothstep(-0.3, 0.9, cWave1 * cWave2);

      float span = max(1.0, uRightWallX - uLeftWallX);
      float tBin = (px.x - uLeftWallX) / span;
      if (tBin >= -0.04 && tBin <= 1.04) {
        float binF = clamp(tBin, 0.0, 0.9999) * float(${BIN_COUNT - 1});
        int i0 = int(floor(binF));
        int i1 = min(${BIN_COUNT - 1}, i0 + 1);
        float frac = fract(binF);
        vec4 nearCol = mix(uFloorBins[i0], uFloorBins[i1], frac);

        int lIdx = max(0, i0 - 1);
        int rIdx = min(${BIN_COUNT - 1}, i1 + 1);
        vec4 wideCol = (nearCol * 2.0 + uFloorBins[lIdx] + uFloorBins[rIdx]) * 0.25;

        // Cień kontaktowy u samej nasady kopca
        float contactShadow = exp(-dy * 0.36) * clamp(nearCol.a * 1.5, 0.0, 0.50);
        col *= (1.0 - contactShadow);

        float edgeFade = smoothstep(-0.02, 0.07, tBin) * smoothstep(1.02, 0.93, tBin);
        float yNear = exp(-dy * 0.088);
        float yWide = exp(-dy * 0.028);
        float boost = (0.72 + uFloorGlowBoost * 0.36) * edgeFade;

        col += nearCol.rgb * nearCol.a * yNear * boost * caustic * 1.05;
        col += wideCol.rgb * wideCol.a * yWide * boost * 0.58;
      }

      // Świetlista linia horyzontu z miękkim blaskiem na środku
      if (dy < 2.4) {
        float xMid = 1.0 - min(1.0, abs(px.x - uResolution.x * 0.5) / (uResolution.x * 0.46));
        float lineFade = exp(-dy * 1.15);
        col = mix(col, uFloorLine.rgb, uFloorLine.a * lineFade);
        col += uHorizonGlow * (0.12 + 0.20 * xMid * xMid) * exp(-dy * 1.75);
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
    vUv = aCorner * 2.0;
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
    float soft = pow(1.0 - r, 2.2);
    float core = exp(-r * r * 11.0) * 0.75;
    outColor = vec4(uDustColor, (soft * 0.52 + core) * vAlpha);
  }`;

  const TILE_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec2 aCorner;      // [-0.5, 0.5]
  layout(location = 1) in vec4 aPosAngSize;  // x, y, angle, size
  layout(location = 2) in vec4 aColorFlash;  // r, g, b, flash
  layout(location = 3) in vec4 aMeta;        // depthAO, spinEnergy, kintsugi, seed
  layout(location = 4) in vec4 aSculpt;      // tiltX, tiltY, accentMask, depthZ

  uniform vec2 uResolution;
  uniform vec2 uCamOffset;

  out vec2 vLocal;
  out vec3 vColor;
  out float vFlash;
  out float vSize;
  out float vAngle;
  out vec2 vRotCS;
  out vec4 vMeta;
  out vec4 vSculpt;
  out vec2 vWorldPos;
  out float vDepthZ;

  void main() {
    float c = cos(aPosAngSize.z);
    float s = sin(aPosAngSize.z);

    // Projekcja perspektywiczna osi Z + delikatna paralaksa kamery
    float depthZ = aSculpt.w;
    float persp = 880.0 / max(420.0, 880.0 + depthZ);
    vec2 screenCenter = uResolution * 0.5;
    vec2 projCenter = screenCenter + (aPosAngSize.xy - screenCenter + uCamOffset * (1.0 - persp * 0.65)) * persp;

    float sizeP = aPosAngSize.w * persp;
    float padSize = sizeP + 6.5 * persp;
    vec2 scaled = aCorner * padSize;

    // Delikatne 3D skrócenie perspektywiczne przy obrocie fasetek (tiltX, tiltY)
    float scaleX = max(0.38, abs(cos(aSculpt.x * 0.85)));
    float scaleY = max(0.42, abs(cos(aSculpt.y * 0.85)));
    vec2 tilted = vec2(scaled.x * scaleX, scaled.y * scaleY);

    vec2 rotated = vec2(tilted.x * c - tilted.y * s, tilted.x * s + tilted.y * c);
    vec2 world = projCenter + rotated;

    vec2 clip = (world / uResolution) * 2.0 - 1.0;
    clip.y = -clip.y;
    gl_Position = vec4(clip, 0.0, 1.0);

    vLocal = scaled;
    vColor = aColorFlash.rgb;
    vFlash = aColorFlash.a;
    vSize = sizeP;
    vAngle = aPosAngSize.z;
    vRotCS = vec2(c, s);
    vMeta = aMeta;
    vSculpt = aSculpt;
    vWorldPos = projCenter;
    vDepthZ = depthZ;
  }`;

  const TILE_FS = `#version 300 es
  precision highp float;

  in vec2 vLocal;
  in vec3 vColor;
  in float vFlash;
  in float vSize;
  in float vAngle;
  in vec2 vRotCS;
  in vec4 vMeta;   // depthAO, spinEnergy, kintsugi, seed
  in vec4 vSculpt; // tiltX, tiltY, accentMask, depthZ
  in vec2 vWorldPos;
  in float vDepthZ;

  uniform float uMaterial; // 0 = metal, 1 = ceramic, 2 = glass
  uniform vec3 uFlashColor;
  uniform vec3 uKintsugiColor;
  uniform vec3 uHorizonGlow;
  uniform vec3 uSpotColor;
  uniform vec2 uLightPos;
  uniform float uTime;

  out vec4 outColor;

  void main() {
    float depthAO = vMeta.x;
    float spinEnergy = vMeta.y;
    float kintsugi = vMeta.z;
    float seed = vMeta.w;
    float tiltX = vSculpt.x;
    float tiltY = vSculpt.y;
    float accent = vSculpt.z;

    float halfSize = vSize * 0.5;
    float radius = clamp(vSize * 0.17, 1.4, 2.8);
    vec2 inner = vec2(halfSize - radius);
    vec2 q = abs(vLocal) - inner;
    float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;

    // Obszar poza bryłą kryształu: miękki cień kontaktowy
    if (sdf > 0.65) {
      vec2 shQ = abs(vLocal - vec2(1.2, 1.9)) - inner;
      float shSdf = length(max(shQ, 0.0)) + min(max(shQ.x, shQ.y), 0.0) - radius;
      float shadowAlpha = exp(-max(0.0, shSdf) * 0.72) * 0.36 * (1.0 - clamp(vFlash * 0.7, 0.0, 0.7));
      if (shadowAlpha < 0.01) discard;
      outColor = vec4(0.0, 0.0, 0.0, shadowAlpha);
      return;
    }

    float alpha = 1.0 - smoothstep(-0.6, 0.65, sdf);
    if (alpha < 0.01) discard;

    // 4-ścienny, fazowany szlif kryształu (chiseled crystal bevel)
    float bevelWidth = max(1.9, vSize * 0.25);
    float edgeMask = 1.0 - smoothstep(0.0, bevelWidth, -sdf);
    vec2 absL = abs(vLocal);
    vec2 facetDir = absL.x > absL.y
      ? vec2(sign(vLocal.x), 0.0)
      : vec2(0.0, sign(vLocal.y));
    float cornerBlend = smoothstep(0.75, 1.0, min(absL.x, absL.y) / max(0.01, max(absL.x, absL.y)));
    vec2 bevelXY = normalize(mix(facetDir, normalize(vLocal + 0.0001), cornerBlend * 0.65));

    // Normalna 3D uwzględniająca obrót w 2D + przechył 3D (tiltX, tiltY)
    vec2 rotBevel = vec2(
      bevelXY.x * vRotCS.x - bevelXY.y * vRotCS.y,
      bevelXY.x * vRotCS.y + bevelXY.y * vRotCS.x
    );
    vec3 N = normalize(vec3(
      rotBevel.x * edgeMask * 0.72 + sin(tiltX) * 0.48,
      rotBevel.y * edgeMask * 0.72 + sin(tiltY) * 0.48,
      1.0 - edgeMask * 0.30
    ));

    // Dwuświatłowe oświetlenie galeryjne z ruchomym reflektorem śledzącym kursor
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 Lkey = normalize(vec3(-0.52, -0.68, 0.52));
    vec3 Ldyn = normalize(vec3((uLightPos - vWorldPos) * 0.0034, 0.68));
    vec3 L1 = normalize(mix(Lkey, Ldyn, 0.58));
    vec3 L2 = normalize(vec3(0.48, 0.70, 0.52));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float diff1 = max(0.0, dot(N, L1));
    float diff2 = max(0.0, dot(N, L2));
    float specPow = uMaterial < 0.5 ? 28.0 : (uMaterial < 1.5 ? 18.0 : 38.0);
    float spec1 = pow(max(0.0, dot(N, H1)), specPow);
    float spec2 = pow(max(0.0, dot(N, H2)), 20.0);
    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);

    // Oddychający nurt płynnego złota w żyłach
    float veinFlow = 0.80 + 0.34 * sin(vWorldPos.x * 0.013 + vWorldPos.y * 0.009 - uTime * 1.45);
    float depthShade = 1.0 - clamp(vDepthZ / 260.0, -0.14, 0.22);

    vec3 col = vColor;
    // Subtelny gradient głębi po powierzchni fasetki
    float crownShade = 1.0 + ((-vLocal.x - vLocal.y) / max(1.0, vSize)) * 0.14;
    col *= crownShade * depthShade * (0.72 + diff1 * 0.52 + diff2 * 0.16);

    // Wewnętrzne krawędzie korony szlifu (micro-chamfer highlight)
    float innerRidge = exp(-pow(abs(-sdf - bevelWidth * 0.85) * 1.4, 2.0));

    if (uMaterial < 0.5) {
      // Obsidian & Liquid Gold: anizotropowy metal + rzeźbiarskie płynące złoto
      float brush = sin(vLocal.y * 2.5 + vLocal.x * 0.25 + seed * 6.28) * 0.015;
      float metallic = mix(0.42, 1.35, accent);
      col += mix(uSpotColor, uKintsugiColor, accent) * spec1 * (0.55 + metallic * 0.55 + spinEnergy * 0.45);
      col += uHorizonGlow * spec2 * 0.22 * (0.4 + accent * 0.6);
      col += uKintsugiColor * innerRidge * (0.04 + accent * 0.30 * veinFlow + spinEnergy * 0.14);
      col += uHorizonGlow * fresnel * (0.14 + accent * 0.30);
      // Delikatna, żywa emisja płynnego złota zasilająca FBO bloom
      col += vColor * accent * (0.30 * veinFlow + spinEnergy * 0.26);
      col += vec3(brush);
    } else if (uMaterial < 1.5) {
      // Alabaster, Terakota i Kintsugi: aksamitna ceramika + żywe złote szwy
      float grain = sin(vLocal.x * 3.2 + seed * 19.0) * cos(vLocal.y * 2.8 - seed * 11.0) * 0.016;
      col += uSpotColor * spec1 * (0.26 + accent * 0.52);
      col += uKintsugiColor * spec2 * 0.14;
      float veinLine = smoothstep(0.56, 0.94, sin((vLocal.x * 0.88 - vLocal.y * 0.72) * 1.15 + seed * 9.0));
      float goldPower = max(kintsugi, accent * 0.65 * veinFlow);
      col += uKintsugiColor * (edgeMask * goldPower * 0.94 + veinLine * goldPower * 0.34);
      col += uKintsugiColor * innerRidge * accent * 0.24 * veinFlow;
      col += vColor * accent * 0.20 * veinFlow;
      col += vec3(grain);
    } else {
      // Szafir i Srebrna Zorza: czysty kryształ z chłodną refrakcją i srebrnym połyskiem
      float innerCore = 1.0 - smoothstep(0.0, halfSize * 0.95, length(vLocal));
      col += vColor * (0.22 + accent * 0.34 * veinFlow + spinEnergy * 0.18) * innerCore;
      col += uSpotColor * spec1 * (0.72 + accent * 0.55 + spinEnergy * 0.40);
      col += uKintsugiColor * spec2 * 0.32;
      col += uKintsugiColor * fresnel * (0.30 + accent * 0.38);
      col += uKintsugiColor * innerRidge * (0.12 + accent * 0.26);
      alpha *= 0.94;
    }

    // Złote / świetliste krawędzie przy pękaniu i domknięciu
    col += uKintsugiColor * edgeMask * kintsugi * 0.85;

    // Pseudo-AO w głębi kopca dla namacalnej masy warstw
    col *= 1.0 - depthAO * 0.38;

    // Błysk kinetyczny / fala rezonansu (zasila również FBO bloom!)
    col = mix(col, uFlashColor * 1.25, clamp(vFlash, 0.0, 0.88));

    outColor = vec4(col, alpha);
  }`;

  const TRAIL_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec2 aCorner;   // [-0.5, 0.5]
  layout(location = 1) in vec4 aSeg;      // x0, y0, x1, y1
  layout(location = 2) in vec4 aColAlpha; // r, g, b, packed(alpha + width*100)

  uniform vec2 uResolution;

  out vec2 vUv;
  out vec3 vColor;
  out float vAlpha;
  out float vIsSpark;

  void main() {
    float packedAW = aColAlpha.w;
    float alpha = fract(packedAW);
    float width = floor(packedAW) * 0.05; // 0.05px precision
    float isSpark = 0.0;

    vec2 p0 = aSeg.xy;
    vec2 p1 = aSeg.zw;
    vec2 dir = p1 - p0;
    float len = length(dir);

    vec2 world;
    if (len < 0.05) {
      // Punktowa mikro-iskra
      isSpark = 1.0;
      world = p1 + aCorner * (width * 2.0);
      vUv = aCorner * 2.0;
    } else {
      vec2 t = dir / len;
      vec2 n = vec2(-t.y, t.x);
      float along = aCorner.x + 0.5; // 0 (ogon) -> 1 (głowa)
      vec2 center = mix(p0, p1, along);
      world = center + n * (aCorner.y * width);
      vUv = vec2(along, aCorner.y * 2.0);
    }

    vec2 clip = (world / uResolution) * 2.0 - 1.0;
    clip.y = -clip.y;
    gl_Position = vec4(clip, 0.0, 1.0);
    vColor = aColAlpha.rgb;
    vAlpha = alpha;
    vIsSpark = isSpark;
  }`;

  const TRAIL_FS = `#version 300 es
  precision highp float;

  in vec2 vUv;
  in vec3 vColor;
  in float vAlpha;
  in float vIsSpark;

  out vec4 outColor;

  void main() {
    if (vIsSpark > 0.5) {
      float r = length(vUv);
      if (r > 1.0) discard;
      float glow = pow(1.0 - r, 2.2);
      float core = exp(-r * r * 14.0);
      outColor = vec4(vColor * (1.2 + core * 0.8), (glow * 0.55 + core * 0.85) * vAlpha);
      return;
    }
    float tail = pow(clamp(vUv.x, 0.0, 1.0), 1.6);
    float across = max(0.0, 1.0 - abs(vUv.y));
    float a = tail * across * across * vAlpha;
    if (a < 0.004) discard;
    outColor = vec4(vColor * 1.18, a);
  }`;

  const BLOOM_EXTRACT_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 outColor;
  uniform sampler2D uTex;
  void main() {
    vec3 c = texture(uTex, vUv).rgb;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float knee = smoothstep(0.58, 1.08, luma);
    outColor = vec4(c * knee, 1.0);
  }`;

  const KAWASE_BLUR_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 outColor;
  uniform sampler2D uTex;
  uniform vec2 uTexelOffset;
  void main() {
    vec3 sum = texture(uTex, vUv + vec2(-uTexelOffset.x, -uTexelOffset.y)).rgb;
    sum += texture(uTex, vUv + vec2(uTexelOffset.x, -uTexelOffset.y)).rgb;
    sum += texture(uTex, vUv + vec2(-uTexelOffset.x, uTexelOffset.y)).rgb;
    sum += texture(uTex, vUv + vec2(uTexelOffset.x, uTexelOffset.y)).rgb;
    sum += texture(uTex, vUv).rgb * 1.0;
    outColor = vec4(sum * 0.2, 1.0);
  }`;

  const COMPOSITE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 outColor;
  uniform sampler2D uSceneTex;
  uniform sampler2D uBloomTex;
  uniform float uBloomStrength;
  uniform float uTime;
  uniform vec4 uShockwave; // originU, originV, radius, strength
  uniform vec2 uResolution;

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;
    float chromShift = 0.0;

    // Soczewkowa fala uderzeniowa z pryzmatyczną dyspersją
    if (uShockwave.w > 0.001) {
      float aspect = uResolution.x / max(1.0, uResolution.y);
      vec2 origin = vec2(uShockwave.x, 1.0 - uShockwave.y);
      vec2 diff = uv - origin;
      vec2 diffA = vec2(diff.x * aspect, diff.y);
      float dist = length(diffA);
      float ring = exp(-pow((dist - uShockwave.z) * 20.0, 2.0)) * uShockwave.w;
      vec2 dir = dist > 0.0001 ? normalize(diff) : vec2(0.0);
      uv += dir * ring * 0.015;
      chromShift = ring * 0.0028;
    }

    vec3 scene;
    if (chromShift > 0.0001) {
      scene.r = texture(uSceneTex, uv + vec2(chromShift, 0.0)).r;
      scene.g = texture(uSceneTex, uv).g;
      scene.b = texture(uSceneTex, uv - vec2(chromShift, 0.0)).b;
    } else {
      scene = texture(uSceneTex, uv).rgb;
    }
    vec3 bloom = texture(uBloomTex, uv).rgb;
    vec3 hdr = scene + bloom * uBloomStrength;

    // Kinowe mapowanie tonalne ACES (zero przepalonych białych plam!)
    vec3 mapped = acesFilm(hdr * 1.06);

    // Subtelna kinowa winieta
    vec2 center = vUv - 0.5;
    float vig = 1.0 - dot(center, center) * 0.32;
    mapped *= clamp(vig, 0.72, 1.0);

    // Ultradelikatny film grain (usuwa banding w ciemnych przejściach)
    float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5) * 0.012;
    mapped = clamp(mapped + vec3(grain), 0.0, 1.0);

    outColor = vec4(mapped, 1.0);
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
      this._cachedVariation = -1;
      this._cachedFormVersion = -1;
      this._blockColors01 = null; // Float32Array (N * 3)
      this._blockAccent = null;   // Float32Array (N)
      this._blockColorsCss = null;

      this._camX = 0;
      this._camY = 0;
      this._lightX = 640;
      this._lightY = 240;

      this._instanceData = new Float32Array(0);
      this._floorBins = new Float32Array(BIN_COUNT * 4);
      this._trailData = new Float32Array(MAX_TRAILS * TRAIL_FLOATS_PER_INSTANCE);
      this._instanceCapacity = 0;

      this._dustCount = 80;
      this._dustSeeds = null;
      this._dustData = new Float32Array(this._dustCount * DUST_FLOATS_PER_INSTANCE);
      this._initDustSeeds(this._dustCount);

      this._fboReady = false;
      this.sceneFbo = null;
      this.sceneTex = null;
      this.bloomFboA = null;
      this.bloomTexA = null;
      this.bloomFboB = null;
      this.bloomTexB = null;
      this._fboW = 0;
      this._fboH = 0;
      this._bloomW = 0;
      this._bloomH = 0;

      this._tryInitWebGL2();
    }

    _initDustSeeds(count) {
      this._dustCount = count;
      const seeds = new Float32Array(count * 6);
      for (let i = 0; i < count; i++) {
        const o = i * 6;
        seeds[o] = pseudoRand(i * 19.3 + 1.1);
        seeds[o + 1] = pseudoRand(i * 37.7 + 4.3);
        seeds[o + 2] = (pseudoRand(i * 13.1 + 7.9) - 0.5) * 0.011;
        seeds[o + 3] = -(0.004 + pseudoRand(i * 29.5 + 2.7) * 0.010);
        seeds[o + 4] = 1.6 + pseudoRand(i * 41.3 + 5.1) * 3.2;
        seeds[o + 5] = pseudoRand(i * 53.9 + 9.4) * Math.PI * 2;
      }
      this._dustSeeds = seeds;
      this._dustData = new Float32Array(count * DUST_FLOATS_PER_INSTANCE);
    }

    _createRenderTarget(gl, w, h) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteTexture(tex);
        gl.deleteFramebuffer(fbo);
        return null;
      }
      return { fbo, tex };
    }

    _disposeFbos() {
      const gl = this.gl;
      if (!gl) return;
      if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
      if (this.sceneTex) gl.deleteTexture(this.sceneTex);
      if (this.bloomFboA) gl.deleteFramebuffer(this.bloomFboA);
      if (this.bloomTexA) gl.deleteTexture(this.bloomTexA);
      if (this.bloomFboB) gl.deleteFramebuffer(this.bloomFboB);
      if (this.bloomTexB) gl.deleteTexture(this.bloomTexB);
      this.sceneFbo = this.sceneTex = null;
      this.bloomFboA = this.bloomTexA = null;
      this.bloomFboB = this.bloomTexB = null;
      this._fboReady = false;
    }

    _rebuildFbos(bw, bh) {
      const gl = this.gl;
      if (!gl) return;
      this._disposeFbos();
      const qw = Math.max(1, bw >> 2);
      const qh = Math.max(1, bh >> 2);
      const scene = this._createRenderTarget(gl, bw, bh);
      const bloomA = this._createRenderTarget(gl, qw, qh);
      const bloomB = this._createRenderTarget(gl, qw, qh);
      if (!scene || !bloomA || !bloomB) {
        if (scene) { gl.deleteFramebuffer(scene.fbo); gl.deleteTexture(scene.tex); }
        if (bloomA) { gl.deleteFramebuffer(bloomA.fbo); gl.deleteTexture(bloomA.tex); }
        if (bloomB) { gl.deleteFramebuffer(bloomB.fbo); gl.deleteTexture(bloomB.tex); }
        this._fboReady = false;
        return;
      }
      this.sceneFbo = scene.fbo;
      this.sceneTex = scene.tex;
      this.bloomFboA = bloomA.fbo;
      this.bloomTexA = bloomA.tex;
      this.bloomFboB = bloomB.fbo;
      this.bloomTexB = bloomB.tex;
      this._fboW = bw;
      this._fboH = bh;
      this._bloomW = qw;
      this._bloomH = qh;
      this._fboReady = true;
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

        const bgProg = createProgram(gl, FULLSCREEN_VS, BG_FS);
        const dustProg = createProgram(gl, DUST_VS, DUST_FS);
        const tileProg = createProgram(gl, TILE_VS, TILE_FS);
        const trailProg = createProgram(gl, TRAIL_VS, TRAIL_FS);
        const extractProg = createProgram(gl, FULLSCREEN_VS, BLOOM_EXTRACT_FS);
        const blurProg = createProgram(gl, FULLSCREEN_VS, KAWASE_BLUR_FS);
        const compositeProg = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);

        const bgVao = gl.createVertexArray();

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

        // VAO pyłków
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

        // VAO smug i iskier
        const trailVao = gl.createVertexArray();
        gl.bindVertexArray(trailVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const trailBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
        gl.bufferData(gl.ARRAY_BUFFER, this._trailData.byteLength, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, TRAIL_FLOATS_PER_INSTANCE * 4, 0);
        gl.vertexAttribDivisor(1, 1);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, TRAIL_FLOATS_PER_INSTANCE * 4, 16);
        gl.vertexAttribDivisor(2, 1);

        // VAO kryształków 3D
        const tileVao = gl.createVertexArray();
        gl.bindVertexArray(tileVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const instanceBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
        const stride = FLOATS_PER_INSTANCE * 4;
        for (let a = 0; a < 4; a++) {
          gl.enableVertexAttribArray(1 + a);
          gl.vertexAttribPointer(1 + a, 4, gl.FLOAT, false, stride, a * 16);
          gl.vertexAttribDivisor(1 + a, 1);
        }

        gl.bindVertexArray(null);

        this.gl = gl;
        this.mode = 'webgl2';
        this.bgProg = bgProg;
        this.dustProg = dustProg;
        this.tileProg = tileProg;
        this.trailProg = trailProg;
        this.extractProg = extractProg;
        this.blurProg = blurProg;
        this.compositeProg = compositeProg;

        this.bgVao = bgVao;
        this.dustVao = dustVao;
        this.dustBuf = dustBuf;
        this.trailVao = trailVao;
        this.trailBuf = trailBuf;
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
          uSpotColor: gl.getUniformLocation(bgProg, 'uSpotColor'),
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
          uFormType: gl.getUniformLocation(bgProg, 'uFormType'),
          uLightPos: gl.getUniformLocation(bgProg, 'uLightPos'),
          uFloorBins: gl.getUniformLocation(bgProg, 'uFloorBins'),
        };

        this.dustLoc = {
          uResolution: gl.getUniformLocation(dustProg, 'uResolution'),
          uDustColor: gl.getUniformLocation(dustProg, 'uDustColor'),
        };

        this.tileLoc = {
          uResolution: gl.getUniformLocation(tileProg, 'uResolution'),
          uCamOffset: gl.getUniformLocation(tileProg, 'uCamOffset'),
          uMaterial: gl.getUniformLocation(tileProg, 'uMaterial'),
          uFlashColor: gl.getUniformLocation(tileProg, 'uFlashColor'),
          uKintsugiColor: gl.getUniformLocation(tileProg, 'uKintsugiColor'),
          uHorizonGlow: gl.getUniformLocation(tileProg, 'uHorizonGlow'),
          uSpotColor: gl.getUniformLocation(tileProg, 'uSpotColor'),
          uLightPos: gl.getUniformLocation(tileProg, 'uLightPos'),
          uTime: gl.getUniformLocation(tileProg, 'uTime'),
        };

        this.trailLoc = {
          uResolution: gl.getUniformLocation(trailProg, 'uResolution'),
        };

        this.extractLoc = {
          uTex: gl.getUniformLocation(extractProg, 'uTex'),
        };

        this.blurLoc = {
          uTex: gl.getUniformLocation(blurProg, 'uTex'),
          uTexelOffset: gl.getUniformLocation(blurProg, 'uTexelOffset'),
        };

        this.compositeLoc = {
          uSceneTex: gl.getUniformLocation(compositeProg, 'uSceneTex'),
          uBloomTex: gl.getUniformLocation(compositeProg, 'uBloomTex'),
          uBloomStrength: gl.getUniformLocation(compositeProg, 'uBloomStrength'),
          uTime: gl.getUniformLocation(compositeProg, 'uTime'),
          uShockwave: gl.getUniformLocation(compositeProg, 'uShockwave'),
          uResolution: gl.getUniformLocation(compositeProg, 'uResolution'),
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

      if (nextW === this.width && nextH === this.height && targetDpr === this.dpr && this._fboReady) {
        return;
      }

      this.width = nextW;
      this.height = nextH;
      this.dpr = targetDpr;

      const desiredDust = nextH > nextW ? 52 : 80;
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
        this._rebuildFbos(bw, bh);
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

    _sampleSculptedPalette(theme, u, v, shadeJitter, variation) {
      const p = theme.palette;
      const baseDark = hexToRgb01(p.baseDark);
      const baseMid = hexToRgb01(p.baseMid);
      const baseLight = hexToRgb01(p.baseLight);
      const veinMid = hexToRgb01(p.veinMid);
      const veinBright = hexToRgb01(p.veinBright);
      const veinHot = hexToRgb01(p.veinHot);
      const shift = variation * 0.62;

      let rgb;
      let accent = 0;

      if (theme.pattern === 'goldVeins') {
        // Obsydian + rzeźbiarskie rzeki płynnego złota (domain-warped flow field)
        const wx = u + 0.14 * Math.sin(v * 5.2 + shift) + 0.06 * Math.cos(u * 8.4 - v * 4.1);
        const wy = v + 0.12 * Math.cos(u * 4.6 - shift * 0.7) + 0.05 * Math.sin(v * 9.0 + u * 3.8);
        const stoneT = clamp01(0.5 + 0.45 * Math.sin(wx * 4.0 + wy * 3.1 + shift) + shadeJitter * 1.4);
        rgb = lerp3(baseDark, stoneT > 0.5 ? baseLight : baseMid, stoneT > 0.5 ? (stoneT - 0.5) * 1.6 : stoneT * 2.0);

        const river1 = Math.abs(Math.sin((wx * 1.55 + wy * 1.05) * Math.PI + 0.25 + shift * 0.35));
        const river2 = Math.abs(Math.sin((wx * 0.9 - wy * 1.45) * Math.PI + 1.15 - shift * 0.25));
        const vein1 = smoothstep(0.20, 0.0, river1);
        const vein2 = smoothstep(0.13, 0.0, river2) * 0.88;
        const vein = Math.max(vein1, vein2);
        const core = smoothstep(0.055, 0.0, Math.min(river1, river2 * 1.15));

        rgb = lerp3(rgb, veinMid, smoothstep(0.04, 0.55, vein) * 0.94);
        rgb = lerp3(rgb, veinBright, smoothstep(0.32, 0.86, vein));
        rgb = lerp3(rgb, veinHot, core * 0.78);
        accent = clamp01(vein * 0.90 + core * 0.28);
      } else if (theme.pattern === 'zenWaves') {
        // Alabaster, terakota i złote kintsugi (fale japońskiego ogrodu zen)
        const d1 = Math.hypot(u - 0.18, v - 0.82);
        const d2 = Math.hypot(u - 0.84, v - 0.22);
        const ripple = 0.5 + 0.5 * Math.sin((d1 * 15.0 - d2 * 9.0) + shift);
        const sandMix = smoothstep(0.18, 0.82, ripple);
        rgb = lerp3(baseDark, baseMid, smoothstep(0.0, 0.48, u * 0.45 + v * 0.55));
        rgb = lerp3(rgb, baseLight, sandMix * 0.62);

        const terraBand = smoothstep(0.60, 0.92, 0.5 + 0.5 * Math.sin((u * 3.8 + v * 2.4) * Math.PI + shift * 0.6));
        rgb = lerp3(rgb, veinMid, terraBand * 0.78);

        // 2 wyrafinowane, skośne szwy złotego kintsugi
        const crack1 = Math.abs((v - 0.18 - u * 0.62) + Math.sin(u * 9.5 + shift) * 0.045);
        const crack2 = Math.abs((v - 0.78 + u * 0.48) + Math.cos(u * 8.2 - shift) * 0.04);
        const seam = Math.max(smoothstep(0.068, 0.0, crack1), smoothstep(0.056, 0.0, crack2));
        rgb = lerp3(rgb, veinBright, seam * 0.95);
        rgb = lerp3(rgb, veinHot, smoothstep(0.022, 0.0, Math.min(crack1, crack2)) * 0.72);
        accent = clamp01(seam * 0.95 + terraBand * 0.16);
      } else {
        // Szafir i Srebrna Zorza: wielowarstwowe, jedwabiste kurtyny polarne z platynowymi włóknami
        const w1 = Math.sin(u * 7.2 + Math.sin(v * 3.8 + shift) * 1.35 + shift * 0.4);
        const w2 = Math.sin(u * 12.6 - Math.cos(v * 2.9 - shift * 0.5) * 1.1 + 1.4);
        const w3 = Math.cos(u * 5.0 + v * 4.2 + shift * 0.8);
        const ribbon1 = smoothstep(0.32, 0.94, w1 * 0.5 + 0.5);
        const ribbon2 = smoothstep(0.55, 0.97, w2 * 0.5 + 0.5) * 0.72;
        const ribbon3 = smoothstep(0.62, 0.98, w3 * 0.5 + 0.5) * 0.45;
        const vertFade = smoothstep(0.0, 0.62, 1.0 - Math.abs(v - 0.42) * 1.42);
        const silk = clamp01(Math.max(ribbon1, ribbon2, ribbon3) * (0.38 + 0.62 * vertFade));

        rgb = lerp3(baseDark, baseMid, smoothstep(0.05, 0.52, silk + shadeJitter * 0.4));
        rgb = lerp3(rgb, baseLight, smoothstep(0.28, 0.78, silk) * 0.78);
        rgb = lerp3(rgb, veinMid, smoothstep(0.42, 0.86, silk) * 0.92);
        rgb = lerp3(rgb, veinBright, smoothstep(0.64, 0.96, silk) * 0.95);
        // Cienkie srebrno-platynowe włókna na grzbietach kurtyn
        const filament = Math.max(
          smoothstep(0.84, 0.99, ribbon1),
          smoothstep(0.88, 0.995, w2 * 0.5 + 0.5)
        ) * (0.4 + 0.6 * vertFade);
        rgb = lerp3(rgb, veinHot, filament * 0.92);
        accent = clamp01(silk * 0.55 + filament * 0.65);
      }

      const scale = 1 + shadeJitter * (0.65 - accent * 0.35);
      return {
        r: clamp01(rgb[0] * scale),
        g: clamp01(rgb[1] * scale),
        b: clamp01(rgb[2] * scale),
        accent,
      };
    }

    _ensureColors(theme, blocks, cycleCount, formVersion) {
      const count = blocks.length;
      const variation = (cycleCount || 0) % 6;
      const fv = formVersion || 0;
      if (
        this._cachedThemeId === theme.id &&
        this._cachedBlockCount === count &&
        this._cachedVariation === variation &&
        this._cachedFormVersion === fv
      ) {
        return;
      }

      const colors01 = new Float32Array(count * 3);
      const accents = new Float32Array(count);
      const colorsCss = this.mode === 'canvas2d' ? new Array(count) : null;

      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        const sample = this._sampleSculptedPalette(theme, b.u, b.v, b.shadeJitter, variation);
        const o = i * 3;
        colors01[o] = sample.r;
        colors01[o + 1] = sample.g;
        colors01[o + 2] = sample.b;
        accents[i] = sample.accent;

        if (colorsCss) {
          colorsCss[i] = `rgb(${Math.round(sample.r * 255)},${Math.round(sample.g * 255)},${Math.round(sample.b * 255)})`;
        }
      }

      this._cachedThemeId = theme.id;
      this._cachedBlockCount = count;
      this._cachedVariation = variation;
      this._cachedFormVersion = fv;
      this._blockColors01 = colors01;
      this._blockAccent = accents;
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
      const accents = this._blockAccent;
      const inst = this._instanceData;
      const bins = this._floorBins;
      const trails = this._trailData;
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

      const kintsugiRgb = hexToRgb01(theme.kintsugiColor || theme.flashColor);
      const flashRgb = hexToRgb01(theme.flashColor);
      const horizonGlow = hexToRgb01(theme.horizonGlow || theme.flashColor);
      const spotColor = hexToRgb01(theme.spotColor || theme.flashColor);

      // Płynna paralaksa kamery i ruchomy reflektor galeryjny śledzący kursor (lub leniwa ósemka)
      const targetCamX = state.hoverActive
        ? ((state.hoverX / Math.max(1, state.width)) - 0.5) * 28
        : Math.sin(t * 0.28) * 10;
      const targetCamY = state.hoverActive
        ? ((state.hoverY / Math.max(1, state.height)) - 0.5) * 18
        : Math.cos(t * 0.21) * 7;
      this._camX += (targetCamX - this._camX) * 0.08;
      this._camY += (targetCamY - this._camY) * 0.08;

      const targetLightX = state.hoverActive
        ? state.hoverX
        : state.width * (0.5 + Math.sin(t * 0.34) * 0.28);
      const targetLightY = state.hoverActive
        ? state.hoverY
        : state.height * (0.30 + Math.sin(t * 0.68) * 0.14);
      this._lightX += (targetLightX - this._lightX) * 0.09;
      this._lightY += (targetLightY - this._lightY) * 0.09;

      let trailCount = 0;

      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        const co = i * 3;
        const r = colors01[co];
        const g = colors01[co + 1];
        const bl = colors01[co + 2];
        const acc = accents[i];

        let x = b.x;
        const y = b.y;
        if (b.shudder > 0) {
          x += Math.sin(i * 19.7 + state.phaseTime * 68) * b.shudder * 1.4;
        }

        let flash = 0;
        if (b.shudder > 0) flash = b.shudder * 0.52;
        else if (b.snapPulse > 0) flash = b.snapPulse * 0.68;

        let kintsugi = b.kintsugi || 0;
        if (resWave >= 0 && resWave <= 1.45) {
          const metric = resOrig.radial
            ? Math.hypot(b.u - resOrig.u, b.v - resOrig.v) / 0.78
            : b.u * 0.65 + b.v * 0.35;
          const dist = Math.abs(metric - resWave);
          if (dist < 0.14) {
            const w = 1 - dist / 0.14;
            flash = Math.max(flash, w * 0.64);
            kintsugi = Math.max(kintsugi, w * 1.0);
          }
        } else if (sweep >= 0) {
          const diag = b.u * 0.65 + b.v * 0.35;
          const dist = Math.abs(diag - sweep);
          if (dist < 0.14) flash = Math.max(flash, (1 - dist / 0.14) * 0.56);
        } else if (isOrder) {
          const diag = b.u * 0.72 + b.v * 0.28;
          const band = sheen * 1.45 - 0.2;
          const dist = Math.abs(diag - band);
          if (dist < 0.12) flash = Math.max(flash, (1 - dist / 0.12) * 0.26);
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
        inst[io + 12] = b.tiltX || 0;
        inst[io + 13] = b.tiltY || 0;
        inst[io + 14] = acc;
        inst[io + 15] = b.z || 0;

        // Smugi lotu dla szybkich kryształków w FALL / DEFRAG
        if (trailCount < MAX_TRAILS - 180) {
          const dx = b.x - b.prevX;
          const dy = b.y - b.prevY;
          const speed = Math.hypot(dx, dy);
          if (speed > 2.2) {
            const stretch = Math.min(34, speed * 3.1);
            const invS = 1 / speed;
            const tailX = b.x - dx * invS * stretch;
            const tailY = b.y - dy * invS * stretch;
            const alpha = Math.min(0.42, (speed - 2.0) * 0.045) * (0.55 + acc * 0.65);
            const widthPx = Math.max(1.0, b.size * 0.34);
            const to = trailCount * TRAIL_FLOATS_PER_INSTANCE;
            trails[to] = tailX;
            trails[to + 1] = tailY;
            trails[to + 2] = b.x;
            trails[to + 3] = b.y;
            trails[to + 4] = r * (1 - acc * 0.35) + kintsugiRgb[0] * (acc * 0.35);
            trails[to + 5] = g * (1 - acc * 0.35) + kintsugiRgb[1] * (acc * 0.35);
            trails[to + 6] = bl * (1 - acc * 0.35) + kintsugiRgb[2] * (acc * 0.35);
            trails[to + 7] = Math.round(widthPx * 20) + Math.min(0.99, alpha);
            trailCount++;
          }
        }

        // Agregacja odbicia kopca w 32 pasmach podłogi
        const distFloor = floorY - (y + b.size * 0.5);
        if (distFloor < 110 && distFloor > -16) {
          let bi = Math.floor(((x - layout.leftWallX) / span) * BIN_COUNT);
          if (bi < 0) bi = 0;
          else if (bi >= BIN_COUNT) bi = BIN_COUNT - 1;
          const weight = (1 - Math.abs(distFloor) / 110) * (0.85 + acc * 0.75);
          const bo = bi * 4;
          bins[bo] += r * weight;
          bins[bo + 1] += g * weight;
          bins[bo + 2] += bl * weight;
          bins[bo + 3] += weight;
        }
      }

      // Dodaj aktywne mikro-iskry do bufora addytywnego
      const sp = state.sparks;
      if (sp && sp.count > 0) {
        for (let i = 0; i < sp.count && trailCount < MAX_TRAILS; i++) {
          const life = sp.life[i];
          if (life <= 0) continue;
          const lifeT = clamp01(life / Math.max(0.01, sp.maxLife[i]));
          const isFlash = sp.kind[i] > 0.5;
          const col = isFlash ? flashRgb : kintsugiRgb;
          const alpha = Math.min(0.98, Math.pow(lifeT, 0.75) * 0.92);
          const wPx = sp.size[i] * (0.65 + lifeT * 0.85);
          const to = trailCount * TRAIL_FLOATS_PER_INSTANCE;
          trails[to] = sp.x[i];
          trails[to + 1] = sp.y[i];
          trails[to + 2] = sp.x[i];
          trails[to + 3] = sp.y[i];
          trails[to + 4] = col[0];
          trails[to + 5] = col[1];
          trails[to + 6] = col[2];
          trails[to + 7] = Math.round(wPx * 20) + alpha;
          trailCount++;
        }
      }

      for (let i = 0; i < BIN_COUNT; i++) {
        const bo = i * 4;
        const w = bins[bo + 3];
        if (w > 0.15) {
          bins[bo] /= w;
          bins[bo + 1] /= w;
          bins[bo + 2] /= w;
          bins[bo + 3] = Math.min(1.0, w * 0.095);
        } else {
          bins[bo + 3] = 0;
        }
      }

      // --- PASS 1: Scena główna (do sceneFbo lub bezpośrednio na ekran jako fallback) ---
      const useFbo = this._fboReady;
      if (useFbo) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
        gl.viewport(0, 0, this._fboW, this._fboH);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, Math.round(state.width * this.dpr), Math.round(state.height * this.dpr));
      }

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // 1A. Tło + wolumetryczne światło + podłoga z bazaltu i kaustyki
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
      gl.uniform3f(this.bgLoc.uHorizonGlow, horizonGlow[0], horizonGlow[1], horizonGlow[2]);
      gl.uniform3f(this.bgLoc.uKintsugiColor, kintsugiRgb[0], kintsugiRgb[1], kintsugiRgb[2]);
      gl.uniform3f(this.bgLoc.uSpotColor, spotColor[0], spotColor[1], spotColor[2]);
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
      gl.uniform1f(this.bgLoc.uFormType, state.sculptureForm || 0);
      gl.uniform2f(this.bgLoc.uLightPos, this._lightX, this._lightY);
      gl.uniform4fv(this.bgLoc.uFloorBins, bins);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 1B. Mikro-pyłki światła w powietrzu
      const dustSeeds = this._dustSeeds;
      const dustData = this._dustData;
      const resBoost = resWave >= 0 && resWave <= 1.2 ? (1 - resWave / 1.2) * 0.16 : 0;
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
        const twinkle = 0.52 + 0.48 * Math.sin(t * 1.15 + phase);
        const alpha = (0.16 + atmoEnergy * 0.22 + resBoost) * twinkle;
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

      // 1C. Fasetowane kryształki 3D w jednym wywołaniu GPU
      gl.useProgram(this.tileProg);
      gl.bindVertexArray(this.tileVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.subarray(0, count * FLOATS_PER_INSTANCE));
      gl.uniform2f(this.tileLoc.uResolution, state.width, state.height);
      gl.uniform2f(this.tileLoc.uCamOffset, this._camX, this._camY);
      gl.uniform1f(this.tileLoc.uMaterial, materialToId(theme.material));
      gl.uniform3f(this.tileLoc.uFlashColor, flashRgb[0], flashRgb[1], flashRgb[2]);
      gl.uniform3f(this.tileLoc.uKintsugiColor, kintsugiRgb[0], kintsugiRgb[1], kintsugiRgb[2]);
      gl.uniform3f(this.tileLoc.uHorizonGlow, horizonGlow[0], horizonGlow[1], horizonGlow[2]);
      gl.uniform3f(this.tileLoc.uSpotColor, spotColor[0], spotColor[1], spotColor[2]);
      gl.uniform2f(this.tileLoc.uLightPos, this._lightX, this._lightY);
      gl.uniform1f(this.tileLoc.uTime, t);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);

      // 1D. Addytywne smugi lotu i mikro-iskry
      if (trailCount > 0) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(this.trailProg);
        gl.bindVertexArray(this.trailVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, trails.subarray(0, trailCount * TRAIL_FLOATS_PER_INSTANCE));
        gl.uniform2f(this.trailLoc.uResolution, state.width, state.height);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, trailCount);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }

      if (!useFbo) return;

      // --- PASS 2: Ekstrakcja jasnych refleksów do quarter-res bloomFboA ---
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboA);
      gl.viewport(0, 0, this._bloomW, this._bloomH);
      gl.useProgram(this.extractProg);
      gl.bindVertexArray(this.bgVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(this.extractLoc.uTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // --- PASS 3: Dwukrotny ping-pong Kawase Blur ---
      gl.useProgram(this.blurProg);
      gl.uniform1i(this.blurLoc.uTex, 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboB);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomTexA);
      gl.uniform2f(this.blurLoc.uTexelOffset, 1.35 / this._bloomW, 1.35 / this._bloomH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomFboA);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomTexB);
      gl.uniform2f(this.blurLoc.uTexelOffset, 2.75 / this._bloomW, 2.75 / this._bloomH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // --- PASS 4: Kompozycja finalna + ACES Filmic Tone Mapping + grain ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this._fboW, this._fboH);
      gl.useProgram(this.compositeProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(this.compositeLoc.uSceneTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomTexA);
      gl.uniform1i(this.compositeLoc.uBloomTex, 1);
      gl.uniform1f(this.compositeLoc.uBloomStrength, theme.material === 'glass' ? 0.52 : 0.44);
      gl.uniform1f(this.compositeLoc.uTime, t);
      const sw = state.shockwave;
      gl.uniform4f(
        this.compositeLoc.uShockwave,
        sw && sw.active ? sw.u : 0.5,
        sw && sw.active ? sw.v : 0.5,
        sw && sw.active ? sw.radius : 0.0,
        sw && sw.active ? sw.strength : 0.0
      );
      gl.uniform2f(this.compositeLoc.uResolution, state.width, state.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.BLEND);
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
      this._ensureColors(theme, state.blocks, state.cycleCount, state.formVersion);

      if (this.gl) {
        this._renderWebGL2(state, theme);
      } else {
        this._renderCanvas2D(state, theme);
      }
    }
  }

  root.EntropyRenderer = EntropyRenderer;
})();
