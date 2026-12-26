(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const FIXED_DT = 1 / 60;
  const MAX_DT = 0.05;
  const MAX_SPARKS = 180;

  const PHASES = {
    ORDER: 'ORDER',
    FALL: 'FALL',
    REST: 'REST',
    DEFRAG: 'DEFRAG',
  };

  const DEFAULT_CONFIG = {
    desktopCols: 50,
    desktopRows: 32,
    portraitCols: 28,
    portraitRows: 54,
    orderDuration: 2.7,
    fallReleaseSpan: 1.08,
    fallSettleHold: 0.45,
    fallMaxDuration: 5.0,
    restDuration: 2.0,
    defragStagger: 0.0019,
    defragFlightDuration: 0.68,
    defragTailHold: 0.46,
    gravity: 1320,
    restitution: 0.2,
    friction: 0.66,
    airDrag: 0.996,
    solverIterations: 2,
    settleSpeedThreshold: 14,
    settleFraction: 0.97,
  };

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function shortestAngleDelta(from, to) {
    let delta = (to - from) % (Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    return delta;
  }

  function pseudoRandom(seed) {
    const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  class EntropySimulation {
    constructor(options = {}) {
      this.config = Object.assign({}, DEFAULT_CONFIG, options.config);
      this.onImpact = typeof options.onImpact === 'function' ? options.onImpact : null;
      this.onSnap = typeof options.onSnap === 'function' ? options.onSnap : null;
      this.onPhaseChange = typeof options.onPhaseChange === 'function' ? options.onPhaseChange : null;
      this.onDefragComplete = typeof options.onDefragComplete === 'function' ? options.onDefragComplete : null;
      this.onSandBrush = typeof options.onSandBrush === 'function' ? options.onSandBrush : null;

      this.width = Math.max(options.width || 1280, 320);
      this.height = Math.max(options.height || 720, 320);
      this.themeId = options.themeId || 'obsidian';
      this.rendererMode = 'unknown';

      this.phase = PHASES.ORDER;
      this.phaseTime = 0;
      this.settleTimer = 0;
      this.defragDuration = 4.3;
      this.defragMode = 0;
      this.scannerPos = -1;
      this.scannerAlpha = 0;
      this.defragCompleteFired = false;
      this.cycleCount = 0;
      this.paused = false;

      this.sheenProgress = 0;
      this.completeSweep = -1;
      this.resonanceWave = -1;
      this.resonanceOrigin = { u: 0.5, v: 0.5, radial: false };
      this.atmosphereEnergy = 0;
      this.elapsedTime = 0;
      this.restDisturbed = false;
      this.restIdleTimer = 0;
      this.restExtraDuration = 0;
      this.forcedDefragMode = null;
      this.sculptureForm = 0; // 0=Monolit, 1=Zaćmienie, 2=Spirala Fibonacciego, 3=Diament
      this.forcedForm = null;
      this.formVersion = 0;
      this.shockwave = { active: false, u: 0.5, v: 0.45, radius: 0, strength: 0 };
      this._fractureOrigin = null;
      this._pileTopY = new Float32Array(32);

      // Kinetyczna fala pod kursorem w fazie ORDER
      this.hoverX = 0;
      this.hoverY = 0;
      this.hoverActive = false;

      // Zero-GC pula mikro-iskier (ring buffer)
      this.maxSparks = MAX_SPARKS;
      this._sparkCursor = 0;
      this.sparkX = new Float32Array(MAX_SPARKS);
      this.sparkY = new Float32Array(MAX_SPARKS);
      this.sparkVx = new Float32Array(MAX_SPARKS);
      this.sparkVy = new Float32Array(MAX_SPARKS);
      this.sparkLife = new Float32Array(MAX_SPARKS);
      this.sparkMaxLife = new Float32Array(MAX_SPARKS);
      this.sparkSize = new Float32Array(MAX_SPARKS);
      this.sparkKind = new Float32Array(MAX_SPARKS);
      this._snapSparkCounter = 0;

      this.accumulator = 0;
      this.lastFrameMs = 16.67;
      this.maxFrameMs = 0;
      this.avgFps = 60;
      this.fpsSamples = [];
      this.maxRestDeltaPx = 0;
      this.maxDefragOvershootPx = 0;

      this.layout = null;
      this.blocks = [];
      this._sortedIndices = [];
      this.hashCols = 1;
      this.hashRows = 1;
      this.cellHead = new Int32Array(1);
      this.cellNext = new Int32Array(1);
      this._impactCooldown = 0;

      this._initWorld();
    }

    _computeLayout(width, height) {
      const isPortrait = height > width;
      const cols = isPortrait ? this.config.portraitCols : this.config.desktopCols;
      const rows = isPortrait ? this.config.portraitRows : this.config.desktopRows;

      const sidePad = Math.max(20, width * (isPortrait ? 0.08 : 0.1));
      const maxGridW = Math.min(width - sidePad * 2, isPortrait ? 520 : 860);
      const maxGridH = Math.min(height * (isPortrait ? 0.56 : 0.5), isPortrait ? 560 : 450);
      const gap = 1.5;

      const sizeByW = (maxGridW - (cols - 1) * gap) / cols;
      const sizeByH = (maxGridH - (rows - 1) * gap) / rows;
      const blockSize = Math.floor(clamp(Math.min(sizeByW, sizeByH), 7, 15));

      const gridWidth = cols * blockSize + (cols - 1) * gap;
      const gridHeight = rows * blockSize + (rows - 1) * gap;
      const gridLeft = Math.round((width - gridWidth) * 0.5);
      const gridTop = Math.round(
        clamp(height * (isPortrait ? 0.08 : 0.11), 24, Math.max(30, height * 0.18 - gridHeight * 0.08))
      );
      const floorY = Math.round(height - clamp(height * 0.075, 34, 64));

      // Szeroka niecka — kopiec rozlewa się w naturalny, szeroki stożek piasku
      const leftWallX = Math.max(14, Math.round(width * 0.04));
      const rightWallX = Math.min(width - 14, Math.round(width * 0.96));

      return {
        width,
        height,
        isPortrait,
        cols,
        rows,
        blockSize,
        gap,
        gridWidth,
        gridHeight,
        gridLeft,
        gridTop,
        gridCenterX: gridLeft + gridWidth * 0.5,
        gridCenterY: gridTop + gridHeight * 0.5,
        floorY,
        leftWallX,
        rightWallX,
      };
    }

    _initWorld() {
        const layout = this._computeLayout(this.width, this.height);
      const { cols, rows, blockSize, gap, gridLeft, gridTop } = layout;
      this.layout = layout;

      const count = cols * rows;
      const blocks = new Array(count);

      for (let r = 0; r < rows; r++) {
        const v = rows > 1 ? r / (rows - 1) : 0;
        for (let c = 0; c < cols; c++) {
          const u = cols > 1 ? c / (cols - 1) : 0;
          const index = r * cols + c;
          const targetX = gridLeft + c * (blockSize + gap) + blockSize * 0.5;
          const targetY = gridTop + r * (blockSize + gap) + blockSize * 0.5;
          const shadeJitter = (pseudoRandom(index * 17.3 + 2.1) - 0.5) * 0.11;

          blocks[index] = {
            id: index,
            row: r,
            col: c,
            u,
            v,
            shadeJitter,
            size: blockSize,
            targetX,
            targetY,
            targetZ: 0,
            targetAngle: 0,
            x: targetX,
            y: targetY,
            z: 0,
            prevX: targetX,
            prevY: targetY,
            vx: 0,
            vy: 0,
            vz: 0,
            angle: 0,
            angVel: 0,
            tiltX: 0,
            tiltY: 0,
            restX: targetX,
            restY: targetY,
            restZ: 0,
            restAngle: 0,
            released: false,
            releaseDelay: 0,
            shudder: 0,
            snapPulse: 0,
            depthAO: 0,
            spinEnergy: 0,
            kintsugi: 0,
            seed: pseudoRandom(index * 31.7 + 0.9),
            inFlight: false,
            defrag: null,
          };
        }
      }

      this.blocks = blocks;
      this._sortedIndices = new Array(count);
      for (let i = 0; i < count; i++) {
        this._sortedIndices[i] = i;
      }

      // Alokacja płaskiego spatial-hasha Zero-GC (Int32Array)
      const cellSize = blockSize * 1.15;
      this.hashCols = Math.max(4, Math.ceil(this.width / cellSize) + 2);
      this.hashRows = Math.max(4, Math.ceil(this.height / cellSize) + 2);
      this.cellHead = new Int32Array(this.hashCols * this.hashRows);
      this.cellNext = new Int32Array(count);

      this.forcedForm = this.forcedForm;
      this.sculptureForm = this.forcedForm !== null ? this.forcedForm : 0;
      this._assignSculptureTargets(this.sculptureForm, true);

      this.phase = PHASES.ORDER;
      this.phaseTime = 0;
      this.settleTimer = 0;
      this.defragMode = this.forcedDefragMode !== null ? this.forcedDefragMode : this.cycleCount % 4;
      const nextForm = this.forcedForm !== null ? this.forcedForm : (this.cycleCount + 1) % 4;
      this._assignSculptureTargets(nextForm, false);
      this.scannerPos = -1;
      this.scannerAlpha = 0;
      this.defragCompleteFired = false;
      this.sheenProgress = 0;
      this.completeSweep = -1;
      this.resonanceWave = -1;
      this.resonanceOrigin = { u: 0.5, v: 0.5, radial: false };
      this.shockwave.active = false;
      this.shockwave.strength = 0;
      this.restDisturbed = false;
      this.restIdleTimer = 0;
      this.restExtraDuration = 0;
      this._fractureOrigin = null;
      this.maxDefragOvershootPx = 0;
      this.sparkLife.fill(0);
    }

    _assignSculptureTargets(formIndex, snapPositions) {
      const form = ((formIndex | 0) % 4 + 4) % 4;
      this.sculptureForm = form;
      this.formVersion += 1;

      const blocks = this.blocks;
      const count = blocks.length;
      const { cols, rows, blockSize, gap, gridLeft, gridTop, gridWidth, gridHeight, gridCenterX, gridCenterY, floorY } = this.layout;
      const minY = gridTop;
      const maxY = Math.max(minY + 80, floorY - blockSize * 4.5);
      const availH = maxY - minY;
      const safeCenterY = minY + availH * 0.48;
      const maxR = Math.min(gridWidth * 0.46, availH * 0.46);

      if (form === 0) {
        // Forma 0: Monolit (klasyczna tafla z reliefem 3D)
        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          const u = cols > 1 ? b.col / (cols - 1) : 0.5;
          const v = rows > 1 ? b.row / (rows - 1) : 0.5;
          b.u = u;
          b.v = v;
          b.targetX = gridLeft + b.col * (blockSize + gap) + blockSize * 0.5;
          b.targetY = gridTop + b.row * (blockSize + gap) + blockSize * 0.5;
          b.targetZ = 0;
          b.targetAngle = 0;
        }
      } else if (form === 1) {
        // Forma 1: Zaćmienie (monumentalny pierścień z obsydianu i złota)
        const innerR = maxR * 0.42;
        const outerR = maxR * 1.0;
        const ringSpacing = Math.max(blockSize * 1.08, 9.5);
        const numRings = Math.max(5, Math.round((outerR - innerR) / ringSpacing));
        let sumR = 0;
        const radii = new Float32Array(numRings);
        for (let r = 0; r < numRings; r++) {
          const frac = numRings > 1 ? r / (numRings - 1) : 0.5;
          radii[r] = innerR + frac * (outerR - innerR);
          sumR += radii[r];
        }
        let assigned = 0;
        for (let r = 0; r < numRings; r++) {
          const isLast = r === numRings - 1;
          let ringCount = isLast ? count - assigned : Math.round((radii[r] / sumR) * count);
          if (ringCount < 1) ringCount = 1;
          if (assigned + ringCount > count) ringCount = count - assigned;
          const radius = radii[r];
          const phaseShift = r * 0.14;
          for (let k = 0; k < ringCount; k++) {
            const b = blocks[assigned++];
            const theta = (k / ringCount) * Math.PI * 2 + phaseShift;
            const tx = gridCenterX + Math.cos(theta) * radius;
            const ty = clamp(safeCenterY + Math.sin(theta) * radius, minY, maxY);
            b.targetX = tx;
            b.targetY = ty;
            b.targetZ = Math.sin(theta * 2.0 + r * 0.5) * 6;
            b.targetAngle = theta;
            b.u = clamp((tx - (gridCenterX - maxR)) / (2 * maxR), 0, 1);
            b.v = clamp((ty - (safeCenterY - maxR)) / (2 * maxR), 0, 1);
          }
        }
      } else if (form === 2) {
        // Forma 2: Spirala Fibonacciego (Phyllotaxis — Złoty Kąt)
        const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          const t = (i + 0.5) / count;
          const radius = maxR * 0.98 * Math.sqrt(t);
          const theta = i * GOLDEN_ANGLE;
          const tx = gridCenterX + Math.cos(theta) * radius;
          const ty = clamp(safeCenterY + Math.sin(theta) * radius, minY, maxY);
          b.targetX = tx;
          b.targetY = ty;
          b.targetZ = (1 - t) * 18 - 6;
          b.targetAngle = theta + Math.PI * 0.25;
          b.u = clamp((tx - (gridCenterX - maxR)) / (2 * maxR), 0, 1);
          b.v = clamp((ty - (safeCenterY - maxR)) / (2 * maxR), 0, 1);
        }
      } else {
        // Forma 3: Kryształowy Diament (zagnieżdżony architektoniczny romb)
        const rx = Math.min(gridWidth * 0.44, maxR * 1.08);
        const ry = Math.min(availH * 0.47, maxR * 0.99);
        let assigned = 0;
        const maxLayers = 32;
        const layerCounts = new Int32Array(maxLayers);
        let weightSum = 0;
        for (let l = 1; l <= maxLayers; l++) weightSum += l;
        for (let l = 0; l < maxLayers && assigned < count; l++) {
          const isLast = l === maxLayers - 1;
          let n = isLast ? count - assigned : Math.max(4, Math.round(((l + 1) / weightSum) * count));
          if (assigned + n > count) n = count - assigned;
          layerCounts[l] = n;
          assigned += n;
        }
        assigned = 0;
        for (let l = 0; l < maxLayers && assigned < count; l++) {
          const n = layerCounts[l];
          if (n <= 0) continue;
          const scale = (l + 1) / maxLayers;
          for (let k = 0; k < n; k++) {
            const b = blocks[assigned++];
            const p = (k / n) * 4;
            const side = Math.floor(p);
            const f = p - side;
            let nx = 0;
            let ny = 0;
            if (side === 0) { nx = f; ny = -1 + f; }
            else if (side === 1) { nx = 1 - f; ny = f; }
            else if (side === 2) { nx = -f; ny = 1 - f; }
            else { nx = -1 + f; ny = -f; }
            const tx = gridCenterX + nx * rx * scale;
            const ty = clamp(safeCenterY + ny * ry * scale, minY, maxY);
            b.targetX = tx;
            b.targetY = ty;
            b.targetZ = (1 - scale) * 20 - 8;
            b.targetAngle = Math.PI * 0.25;
            b.u = clamp((tx - (gridCenterX - rx)) / Math.max(1, 2 * rx), 0, 1);
            b.v = clamp((ty - (safeCenterY - ry)) / Math.max(1, 2 * ry), 0, 1);
          }
        }
      }

      if (snapPositions) {
        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          b.x = b.targetX;
          b.y = b.targetY;
          b.z = b.targetZ;
          b.prevX = b.targetX;
          b.prevY = b.targetY;
          b.angle = b.targetAngle;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          b.angVel = 0;
          b.tiltX = 0;
          b.tiltY = 0;
        }
      }
    }

    triggerShockwave(u, v, strength) {
      this.shockwave.active = true;
      this.shockwave.u = clamp(u, 0, 1);
      this.shockwave.v = clamp(v, 0, 1);
      this.shockwave.radius = 0.01;
      this.shockwave.strength = clamp(strength || 0.85, 0, 1.2);
    }

    _emitSpark(x, y, vx, vy, life, size, kind) {
      const i = this._sparkCursor;
      this._sparkCursor = (i + 1) % this.maxSparks;
      this.sparkX[i] = x;
      this.sparkY[i] = y;
      this.sparkVx[i] = vx;
      this.sparkVy[i] = vy;
      this.sparkLife[i] = life;
      this.sparkMaxLife[i] = life;
      this.sparkSize[i] = size;
      this.sparkKind[i] = kind || 0;
    }

    _stepSparks(dt) {
      const n = this.maxSparks;
      for (let i = 0; i < n; i++) {
        const life = this.sparkLife[i];
        if (life <= 0) continue;
        const nextLife = life - dt;
        if (nextLife <= 0) {
          this.sparkLife[i] = 0;
          continue;
        }
        this.sparkLife[i] = nextLife;
        this.sparkVx[i] *= 0.965;
        this.sparkVy[i] = this.sparkVy[i] * 0.965 - 24 * dt; // lekkie unoszenie jak złoty pył
        this.sparkX[i] += this.sparkVx[i] * dt;
        this.sparkY[i] += this.sparkVy[i] * dt;
      }
    }

    _notifyPhaseChange() {
      if (this.onPhaseChange) {
        this.onPhaseChange(this.phase, this.cycleCount, this.defragMode);
      }
    }

    _beginFall(options = null) {
      this.phase = PHASES.FALL;
      this.phaseTime = 0;
      this.settleTimer = 0;
      this.completeSweep = -1;
      this.resonanceWave = -1;
      this.scannerPos = -1;
      this.scannerAlpha = 0;
      this.restDisturbed = false;
      this.restIdleTimer = 0;
      this.restExtraDuration = 0;

      const hasOrigin =
        options && typeof options.originX === 'number' && typeof options.originY === 'number';
      if (hasOrigin) {
        this._fractureOrigin = { x: options.originX, y: options.originY };
        this.resonanceOrigin = {
          u: clamp((options.originX - this.layout.gridLeft) / Math.max(1, this.layout.gridWidth), 0, 1),
          v: clamp((options.originY - this.layout.gridTop) / Math.max(1, this.layout.gridHeight), 0, 1),
          radial: true,
        };
        this.triggerShockwave(
          options.originX / Math.max(1, this.width),
          options.originY / Math.max(1, this.height),
          1.0
        );
        // Elegancki wybuch złotych mikro-iskier w epicentrum pęknięcia
        for (let s = 0; s < 32; s++) {
          const ang = (s / 32) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
          const spd = 65 + Math.random() * 195;
          this._emitSpark(
            options.originX,
            options.originY,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd - 20,
            0.65 + Math.random() * 0.75,
            2.2 + Math.random() * 2.8,
            s % 3 === 0 ? 1 : 0
          );
        }
      } else {
        this._fractureOrigin = null;
      }

      const { cols, rows, gridWidth, gridHeight } = this.layout;
      const { fallReleaseSpan } = this.config;
      const pattern = this.cycleCount % 3;
      const centerCol = (cols - 1) * 0.5;
      const centerRow = (rows - 1) * 0.5;
      const maxOriginDist = Math.max(80, Math.hypot(gridWidth, gridHeight) * 0.82);

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        let metric = 0;
        let initialKintsugi = 0;
        let initialPulse = 0;

        if (hasOrigin) {
          const dx = b.targetX - options.originX;
          const dy = b.targetY - options.originY;
          const dist = Math.hypot(dx, dy);
          const crackNoise = Math.sin(Math.atan2(dy, dx) * 7.0 + b.seed * 6.0) * 0.04;
          metric = clamp((dist / maxOriginDist) * 0.85 + crackNoise, 0, 0.92);
          if (dist < 90) {
            const near = 1 - dist / 90;
            initialKintsugi = 0.55 + near * 0.45;
            initialPulse = 0.45 + near * 0.35;
          }
        } else if (pattern === 0) {
          // Fala od dołu-środka ku górze
          const bottom = 1 - b.row / Math.max(1, rows - 1);
          const distX = Math.abs(b.col - centerCol) / Math.max(1, centerCol);
          metric = bottom * 0.68 + distX * 0.24;
        } else if (pattern === 1) {
          // Ukośne pęknięcie jak tafla szkła z lekkim uskokiem wzdłuż linii pęknięcia
          const fault = b.u * 0.52 + (1 - b.v) * 0.48;
          const step = Math.sin(b.u * 10.5 - b.v * 7.2) * 0.035;
          metric = clamp(fault * 0.9 + step, 0, 0.94);
        } else {
          // Implozja / rozsypanie od środka na zewnątrz
          const dx = (b.col - centerCol) / Math.max(1, centerCol);
          const dy = (b.row - centerRow) / Math.max(1, centerRow);
          metric = clamp(Math.hypot(dx, dy) / 1.42, 0, 1) * 0.92;
        }

        const noise = pseudoRandom(i * 11.7 + this.cycleCount * 41.3) * (hasOrigin ? 0.055 : 0.085);
        b.released = false;
        b.releaseDelay = clamp((metric + noise) * fallReleaseSpan, 0, fallReleaseSpan + 0.08);
        b.shudder = 0;
        b.snapPulse = initialPulse;
        b.kintsugi = initialKintsugi;
        b.depthAO = 0;
        b.spinEnergy = 0;
        b.inFlight = false;
        b.defrag = null;
        b.x = b.targetX;
        b.y = b.targetY;
        b.z = b.targetZ;
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.angle = b.targetAngle;
        b.angVel = 0;
      }

      if (hasOrigin && this.onImpact) {
        this.onImpact(0.72);
      }

      this._notifyPhaseChange();
    }

    _releaseBlock(b) {
      b.released = true;
      b.shudder = 0;
      const pattern = this.cycleCount % 3;
      const seed = b.id * 23.1 + this.cycleCount * 67.3 + 5.7;

      if (this._fractureOrigin) {
        const dx = b.x - this._fractureOrigin.x;
        const dy = b.y - this._fractureOrigin.y;
        const len = Math.max(18, Math.hypot(dx, dy));
        const nearBoost = clamp(1 - len / 320, 0.25, 1.0);
        const push = (120 + pseudoRandom(seed) * 185) * nearBoost;
        b.vx = (dx / len) * push + (pseudoRandom(seed + 1.1) - 0.5) * 130;
        b.vy = (dy / len) * push * 0.55 - 45 + pseudoRandom(seed + 1.9) * 75;
        b.vz = (pseudoRandom(seed + 4.1) - 0.5) * 240;
        b.angVel = (pseudoRandom(seed + 2.9) - 0.5) * (9.5 + nearBoost * 4.0);
        b.kintsugi = Math.max(b.kintsugi, 0.85);
        b.spinEnergy = Math.max(b.spinEnergy, 0.72);
        return;
      }

      if (pattern === 2) {
        // Subtelny impuls radialny przy implozji/rozsypaniu od środka
        const dx = b.x - this.layout.gridCenterX;
        const dy = b.y - this.layout.gridCenterY;
        const len = Math.max(20, Math.hypot(dx, dy));
        const push = 95 + pseudoRandom(seed) * 145;
        b.vx = (dx / len) * push + (pseudoRandom(seed + 1.1) - 0.5) * 160;
        b.vy = (dy / len) * push * 0.45 - 35 + pseudoRandom(seed + 1.9) * 70;
      } else if (pattern === 1) {
        // Delikatny poślizg wzdłuż ukośnego uskoku szkła
        b.vx = (pseudoRandom(seed) - 0.5) * 300 - 45;
        b.vy = -40 + pseudoRandom(seed + 1.3) * 90;
      } else {
        b.vx = (pseudoRandom(seed) - 0.5) * 340;
        b.vy = -45 + pseudoRandom(seed + 1.3) * 85;
      }
      b.vz = (pseudoRandom(seed + 4.1) - 0.5) * 190;
      b.angVel = (pseudoRandom(seed + 2.9) - 0.5) * 8.0;
      b.kintsugi = Math.max(b.kintsugi, 0.55);
    }

    _stepGranularPhysics(dt) {
      const blocks = this.blocks;
      const count = blocks.length;
      const { floorY, leftWallX, rightWallX, blockSize } = this.layout;
      const half = blockSize * 0.5;
      const minDist = blockSize * 0.94;
      const minDistSq = minDist * minDist;
      const cellSize = blockSize * 1.15;
      const invCell = 1 / cellSize;

      const hashCols = this.hashCols;
      const hashRows = this.hashRows;
      const cellHead = this.cellHead;
      const cellNext = this.cellNext;

      const { gravity, restitution, friction, airDrag, solverIterations } = this.config;
      const wallMinX = leftWallX + half;
      const wallMaxX = rightWallX - half;
      const maxFloorY = floorY - half;
      const invBlockSize = 1 / Math.max(6, blockSize);

      let impactEnergy = 0;

      // 1. Integracja prędkości i pozycji
      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        if (!b.released) continue;

        b.vy += gravity * dt;
        b.vx *= airDrag;
        b.vy *= airDrag;
        b.angVel *= 0.975;

        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.angVel * dt;
      }

      // 2. Relaksacja kolizji Zero-GC O(N) przez Int32Array
      for (let iter = 0; iter < solverIterations; iter++) {
        cellHead.fill(-1);

        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          if (!b.released) continue;
          let cx = (b.x * invCell) | 0;
          let cy = (b.y * invCell) | 0;
          if (cx < 0) cx = 0;
          else if (cx >= hashCols) cx = hashCols - 1;
          if (cy < 0) cy = 0;
          else if (cy >= hashRows) cy = hashRows - 1;

          const cellIdx = cy * hashCols + cx;
          cellNext[i] = cellHead[cellIdx];
          cellHead[cellIdx] = i;
        }

        for (let i = 0; i < count; i++) {
          const a = blocks[i];
          if (!a.released) continue;

          let cx = (a.x * invCell) | 0;
          let cy = (a.y * invCell) | 0;
          if (cx < 0) cx = 0;
          else if (cx >= hashCols) cx = hashCols - 1;
          if (cy < 0) cy = 0;
          else if (cy >= hashRows) cy = hashRows - 1;

          const minY = cy > 0 ? cy - 1 : 0;
          const maxY = cy < hashRows - 1 ? cy + 1 : hashRows - 1;
          const minX = cx > 0 ? cx - 1 : 0;
          const maxX = cx < hashCols - 1 ? cx + 1 : hashCols - 1;

          for (let nyCell = minY; nyCell <= maxY; nyCell++) {
            const rowOffset = nyCell * hashCols;
            for (let nxCell = minX; nxCell <= maxX; nxCell++) {
              let j = cellHead[rowOffset + nxCell];
              while (j !== -1) {
                if (j > i) {
                  const b = blocks[j];
                  let dx = b.x - a.x;
                  let dy = b.y - a.y;
                  const distSq = dx * dx + dy * dy;

                  if (distSq < minDistSq) {
                    let dist = Math.sqrt(distSq);
                    if (dist < 0.001) {
                      dx = 0.01;
                      dy = -1;
                      dist = 1;
                    }

                    const nx = dx / dist;
                    const ny = dy / dist;
                    const push = (minDist - dist) * 0.5;

                    a.x -= nx * push;
                    a.y -= ny * push;
                    b.x += nx * push;
                    b.y += ny * push;

                    if (iter === 0) {
                      const rvx = b.vx - a.vx;
                      const rvy = b.vy - a.vy;
                      const relNormal = rvx * nx + rvy * ny;

                      if (relNormal < 0) {
                        const impulse = -(1 + restitution) * relNormal * 0.5;
                        a.vx -= impulse * nx;
                        a.vy -= impulse * ny;
                        b.vx += impulse * nx;
                        b.vy += impulse * ny;

                        const tx = -ny;
                        const ty = nx;
                        const relTangent = rvx * tx + rvy * ty;
                        const maxF = Math.abs(impulse) * friction;
                        let fi = relTangent * 0.5;
                        if (fi > maxF) fi = maxF;
                        else if (fi < -maxF) fi = -maxF;

                        a.vx += fi * tx;
                        a.vy += fi * ty;
                        b.vx -= fi * tx;
                        b.vy -= fi * ty;

                        const torque = fi * invBlockSize * 0.42;
                        a.angVel -= torque;
                        b.angVel += torque;

                        if (-relNormal > 95) {
                          impactEnergy += -relNormal;
                          if (-relNormal > 240 && Math.random() < 0.08) {
                            this._emitSpark(
                              (a.x + b.x) * 0.5,
                              (a.y + b.y) * 0.5,
                              (Math.random() - 0.5) * 90,
                              -35 - Math.random() * 65,
                              0.4 + Math.random() * 0.45,
                              1.8 + Math.random() * 2.0,
                              Math.random() < 0.35 ? 1 : 0
                            );
                          }
                        }
                      }
                    }
                  }
                }
                j = cellNext[j];
              }
            }
          }
        }

        // Granice podłogi i szerokich ścian bocznych
        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          if (!b.released) continue;

          if (b.y > maxFloorY) {
            b.y = maxFloorY;
            if (b.vy > 0) {
              if (iter === 0 && b.vy > 110) {
                impactEnergy += b.vy * 0.85;
              }
              b.vy = -b.vy * restitution;
              if (Math.abs(b.vy) < 28) b.vy = 0;
              b.vx *= 1 - friction * 0.34;
              b.angVel *= 0.78;
              const flatDelta = shortestAngleDelta(
                b.angle,
                Math.round(b.angle / (Math.PI * 0.5)) * (Math.PI * 0.5)
              );
              b.angle += flatDelta * 0.16;
            }
          }

          if (b.x < wallMinX) {
            b.x = wallMinX;
            if (b.vx < 0) {
              b.vx = -b.vx * 0.38;
              b.vy *= 0.94;
            }
          } else if (b.x > wallMaxX) {
            b.x = wallMaxX;
            if (b.vx > 0) {
              b.vx = -b.vx * 0.38;
              b.vy *= 0.94;
            }
          }
        }
      }

      if (this._impactCooldown > 0) {
        this._impactCooldown = Math.max(0, this._impactCooldown - dt);
      }
      if (this.onImpact && impactEnergy > 450 && this._impactCooldown <= 0) {
        this.onImpact(clamp(impactEnergy / 5200, 0.08, 1));
        this._impactCooldown = 0.045;
      }
    }

    _beginRest() {
      this.phase = PHASES.REST;
      this.phaseTime = 0;
      this.maxRestDeltaPx = 0;
      this.restDisturbed = false;
      this.restIdleTimer = 0;
      this.restExtraDuration = 0;
      this.scannerPos = -1;
      this.scannerAlpha = 0;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.angVel = 0;
        b.tiltX = 0;
        b.tiltY = 0;
        b.shudder = 0;
        b.restX = b.x;
        b.restY = b.y;
        b.restZ = b.z;
        b.prevX = b.x;
        b.prevY = b.y;
        b.restAngle = b.angle;
      }

      this._notifyPhaseChange();
    }

    _beginDefrag() {
      this.phase = PHASES.DEFRAG;
      this.phaseTime = 0;
      this.completeSweep = -1;
      this.resonanceWave = -1;
      this.defragCompleteFired = false;
      this.defragMode = this.forcedDefragMode !== null ? this.forcedDefragMode : this.cycleCount % 4;
      const nextForm = this.forcedForm !== null ? this.forcedForm : (this.cycleCount + 1) % 4;
      this._assignSculptureTargets(nextForm, false);
      this.scannerPos = -1;
      this.scannerAlpha = 0;
      this.restDisturbed = false;
      this.restIdleTimer = 0;
      this.restExtraDuration = 0;

      const { defragStagger, defragFlightDuration, defragTailHold } = this.config;
      const blocks = this.blocks;
      const count = blocks.length;
      const { floorY, gridTop, isPortrait } = this.layout;
      const mode = this.defragMode;

      // Tryb 1: Surface-Peel — jednorazowe sortowanie indeksów od wierzchu kopca ku podłodze
      let rankByBlock = null;
      if (mode === 1) {
        const indices = this._sortedIndices;
        indices.sort((ia, ib) => {
          const dy = blocks[ia].y - blocks[ib].y;
          if (Math.abs(dy) > 0.5) return dy;
          return blocks[ia].x - blocks[ib].x;
        });
        rankByBlock = new Int32Array(count);
        for (let rank = 0; rank < count; rank++) {
          rankByBlock[indices[rank]] = rank;
        }
      }

      const leadIn = mode === 0 ? 0.34 : mode === 1 ? 0.24 : mode === 3 ? 0.32 : 0.3;
      const scanDuration = 2.65;
      const m0Stagger = defragStagger * 0.62;
      let maxEnd = 0;

      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        const restX = b.x;
        const restY = b.y;
        const endX = b.targetX;
        const endY = b.targetY;

        const heightFromFloor = clamp((floorY - restY) / 145, 0, 1);
        const seed = b.id * 13.7 + this.cycleCount * 29.3;

        // Ograniczamy unoszenie tak, aby p0y nigdy nie wyleciało ponad górną krawędź mozaiki
        const minSafeY = Math.min(restY, Math.max(gridTop, endY));
        let liftHeight = 16 + heightFromFloor * 24 + pseudoRandom(seed) * 18;
        let liftDriftX = (pseudoRandom(seed + 2.1) - 0.5) * 18;
        let liftDuration = clamp(0.42 + (1 - heightFromFloor) * 0.26 + pseudoRandom(seed + 4.3) * 0.12, 0.38, 0.88);

        let delay = 0;
        let duration = defragFlightDuration;

        if (mode === 0) {
          // Tryb 0: nieważkość kopca -> gęsty, mięsisty strumień magnetyczny od lewego górnego rogu
          const rowWave = Math.sin(b.u * Math.PI) * 0.045;
          delay = leadIn + i * m0Stagger + rowWave;
          liftHeight = 18 + heightFromFloor * 28 + pseudoRandom(seed) * 18;
          duration = 0.92;
        } else if (mode === 1) {
          // Tryb 1: Surface-Peel — kopiec rozpływa się elegancko warstwa po warstwie od wierzchu
          const rank = rankByBlock[i];
          delay = leadIn + rank * defragStagger;
          liftHeight = 10 + heightFromFloor * 18 + pseudoRandom(seed) * 10;
          liftDriftX = (pseudoRandom(seed + 2.1) - 0.5) * 12;
          liftDuration = clamp(0.32 + (rank / Math.max(1, count)) * 0.48, 0.32, 0.82);
          duration = defragFlightDuration + 0.14;
        } else if (mode === 2) {
          // Tryb 2: Fazowy skaner światła — w poziomie (desktop) lub w pionie (telefon)
          const sliceCoord = isPortrait ? b.v : b.u;
          const smallWave = Math.sin((isPortrait ? b.u : b.v) * Math.PI) * 0.08;
          const jitter = (pseudoRandom(seed + 7.1) - 0.5) * 0.06;
          delay = leadIn + clamp(sliceCoord * scanDuration + smallWave + jitter, 0, scanDuration + 0.18);
          liftHeight = 14 + heightFromFloor * 26 + pseudoRandom(seed) * 16;
          liftDriftX = (pseudoRandom(seed + 2.1) - 0.5) * 22;
          duration = 0.88;
        } else {
          // Tryb 3: Złota Spirala / Fala Harmoniczna od środka na zewnątrz
          const du = b.u - 0.5;
          const dv = b.v - 0.5;
          const r = Math.hypot(du, dv) / 0.7071;
          const theta = Math.atan2(dv, du);
          const spiral =
            r * 0.58 +
            ((theta + Math.PI) / (Math.PI * 2)) * 0.22 +
            Math.sin(r * Math.PI * 3.0 - theta * 2.0) * 0.06;
          delay = leadIn + clamp(spiral, 0, 1) * 2.65;
          liftHeight = 16 + heightFromFloor * 26 + pseudoRandom(seed) * 16;
          liftDriftX = (pseudoRandom(seed + 2.1) - 0.5) * 20;
          duration = 0.94;
        }

        // Punkt startowy lotu = dokładnie pozycja lewitacji w chwili `delay`
        const ltAtDelay = clamp(delay / liftDuration, 0, 1);
        const le = easeOutCubic(ltAtDelay);
        const p0x = restX + liftDriftX * le;
        const p0y = Math.max(minSafeY, restY - liftHeight * le);
        const clampedLift = restY - p0y;

        // Punkt kontrolny krzywej Béziera — matematyczna gwarancja braku przelotu ponad endY/startY
        const minYBound = Math.min(p0y, endY);
        const maxYBound = Math.max(p0y, endY);
        const dx = endX - p0x;
        const dy = endY - p0y;
        let ctrlX = p0x + dx * 0.5 + clamp(dx * (mode === 1 ? 0.12 : 0.07), -26, 26);
        let ctrlY = p0y + dy * (mode === 2 ? 0.38 : 0.46);
        if (mode === 0) {
          ctrlY = Math.max(endY + 14, ctrlY);
        } else if (mode === 1) {
          ctrlX = p0x + dx * 0.52 + (b.u - 0.5) * 18;
          ctrlY = p0y + dy * 0.54;
        } else if (mode === 3) {
          const len = Math.max(24, Math.hypot(dx, dy));
          const perpX = -dy / len;
          ctrlX = p0x + dx * 0.5 + clamp(perpX * 36, -34, 34);
          ctrlY = p0y + dy * 0.42;
        }
        ctrlY = clamp(ctrlY, minYBound, maxYBound);

        const endTime = delay + duration;
        if (endTime > maxEnd) maxEnd = endTime;

        b.inFlight = false;
        b.defrag = {
          restX,
          restY,
          liftHeight: clampedLift,
          liftDriftX,
          liftDuration,
          startX: p0x,
          startY: p0y,
          startZ: b.z,
          endZ: b.targetZ,
          zArc: (b.seed - 0.5) * 155,
          ctrlX,
          ctrlY,
          endX,
          endY,
          startAngle: b.angle,
          targetAngle: b.targetAngle,
          angleDelta: shortestAngleDelta(b.angle, b.targetAngle),
          delay,
          duration,
          snapped: false,
        };
      }

      this._defragLeadIn = leadIn;
      this._defragScanDuration = scanDuration;
      this.defragDuration = maxEnd + defragTailHold;
      this._notifyPhaseChange();
    }

    _updateAtmosphereAndOpticalFields(dt) {
      const blocks = this.blocks;
      const count = blocks.length;
      const { floorY, leftWallX, rightWallX } = this.layout;
      const span = Math.max(1, rightWallX - leftWallX);
      const pileCols = this._pileTopY.length;
      const usePileAO = this.phase === PHASES.FALL || this.phase === PHASES.REST;

      if (usePileAO) {
        this._pileTopY.fill(floorY);
        for (let i = 0; i < count; i++) {
          const b = blocks[i];
          if (this.phase === PHASES.FALL && !b.released) continue;
          let col = (((b.x - leftWallX) / span) * pileCols) | 0;
          if (col < 0) col = 0;
          else if (col >= pileCols) col = pileCols - 1;
          if (b.y < this._pileTopY[col]) {
            this._pileTopY[col] = b.y;
          }
        }
      }

      let activeEnergySum = 0;
      for (let i = 0; i < count; i++) {
        const b = blocks[i];
        let targetAO = 0;
        if (usePileAO && (this.phase === PHASES.REST || b.released)) {
          let col = (((b.x - leftWallX) / span) * pileCols) | 0;
          if (col < 0) col = 0;
          else if (col >= pileCols) col = pileCols - 1;
          const depthPx = Math.max(0, b.y - this._pileTopY[col]);
          targetAO = clamp(depthPx / 92, 0, 1);
        }
        b.depthAO += (targetAO - b.depthAO) * Math.min(1, dt * 8.0);

        const targetSpin = clamp(Math.abs(b.angVel) / 6.5 + (b.inFlight ? 0.55 : 0), 0, 1);
        b.spinEnergy += (targetSpin - b.spinEnergy) * Math.min(1, dt * 9.0);
        if (b.kintsugi > 0) {
          b.kintsugi = Math.max(0, b.kintsugi - dt * 2.4);
        }
        activeEnergySum += b.spinEnergy;
      }

      let targetAtmo = activeEnergySum / Math.max(1, count);
      if (this.phase === PHASES.ORDER) targetAtmo = Math.max(targetAtmo, 0.14);
      else if (this.phase === PHASES.DEFRAG) targetAtmo = Math.max(targetAtmo, 0.55);
      else if (this.phase === PHASES.REST && !this.restDisturbed) targetAtmo = 0.04;
      if (this.resonanceWave >= 0 && this.resonanceWave <= 1.2) {
        targetAtmo = Math.max(targetAtmo, 0.75 * (1 - this.resonanceWave / 1.2));
      }
      this.atmosphereEnergy += (clamp(targetAtmo, 0, 1) - this.atmosphereEnergy) * Math.min(1, dt * 3.5);
    }

    _stepFixed(dt) {
      this.elapsedTime += dt;
      this.phaseTime += dt;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        b.prevX = b.x;
        b.prevY = b.y;
        if (b.snapPulse > 0) {
          b.snapPulse = Math.max(0, b.snapPulse - dt * 4.4);
        }
      }

      this._stepSparks(dt);

      if (this.resonanceWave >= 0) {
        this.resonanceWave += dt * 1.15;
        if (this.resonanceWave > 1.45) {
          this.resonanceWave = -1;
        }
      }

      if (this.shockwave.active) {
        this.shockwave.radius += dt * 1.15;
        this.shockwave.strength = Math.max(0, this.shockwave.strength - dt * 0.92);
        if (this.shockwave.strength <= 0.005 || this.shockwave.radius > 1.55) {
          this.shockwave.active = false;
          this.shockwave.strength = 0;
        }
      }

      if (this.phase === PHASES.ORDER) {
        this.sheenProgress = clamp(this.phaseTime / this.config.orderDuration, 0, 1);
        if (this.completeSweep >= 0) {
          this.completeSweep += dt * 1.45;
          if (this.completeSweep > 1.35) this.completeSweep = -1;
        }
        // Kinetyczna fala oddechu + żywy relief 3D + przechył fasetek pod kursorem
        const hoverR = 148;
        const hoverRSq = hoverR * hoverR;
        const t = this.elapsedTime;
        for (let i = 0; i < this.blocks.length; i++) {
          const b = this.blocks[i];
          let targetTiltX = Math.sin(b.u * 4.2 + b.v * 2.1 - t * 1.35) * 0.14;
          let targetTiltY = Math.cos(b.u * 2.4 - b.v * 3.8 + t * 1.05) * 0.12;
          let targetZ = b.targetZ + Math.sin(b.u * 4.5 + b.v * 2.5 - t * 1.2) * 14;
          if (this.hoverActive) {
            const dx = b.x - this.hoverX;
            const dy = b.y - this.hoverY;
            const dSq = dx * dx + dy * dy;
            if (dSq < hoverRSq) {
              const d = Math.sqrt(dSq);
              const f = 1 - d / hoverR;
              const ff = f * f;
              targetTiltX += (dx / hoverR) * ff * 0.95;
              targetTiltY += (dy / hoverR) * ff * 0.95;
              targetZ -= 28 * ff;
              b.snapPulse = Math.max(b.snapPulse, ff * 0.24);
            }
          }
          b.tiltX += (targetTiltX - b.tiltX) * Math.min(1, dt * 8.5);
          b.tiltY += (targetTiltY - b.tiltY) * Math.min(1, dt * 8.5);
          b.z += (targetZ - b.z) * Math.min(1, dt * 8.0);
        }
        if (this.phaseTime >= this.config.orderDuration) {
          this._beginFall();
        }
        this._updateAtmosphereAndOpticalFields(dt);
        return;
      }

      if (this.phase === PHASES.FALL) {
        let allReleased = true;
        for (let i = 0; i < this.blocks.length; i++) {
          const b = this.blocks[i];
          if (!b.released) {
            const remaining = b.releaseDelay - this.phaseTime;
            if (remaining <= 0) {
              this._releaseBlock(b);
            } else {
              allReleased = false;
              if (remaining < 0.14) {
                b.shudder = clamp(1 - remaining / 0.14, 0, 1);
                b.kintsugi = Math.max(b.kintsugi, b.shudder * 0.9);
              }
            }
          }
        }

        this._stepGranularPhysics(dt);

        for (let i = 0; i < this.blocks.length; i++) {
          const b = this.blocks[i];
          if (b.released) {
            b.tiltX += b.angVel * dt * 0.85;
            b.tiltY = Math.sin(b.angle * 1.3 + b.seed * 6.0) * clamp(Math.abs(b.angVel) / 6.0, 0, 0.75);
            b.z += b.vz * dt;
            b.vz *= 0.96;
            if (b.z > 65) { b.z = 65; b.vz = -Math.abs(b.vz) * 0.4; }
            else if (b.z < -65) { b.z = -65; b.vz = Math.abs(b.vz) * 0.4; }
          }
        }

        if (allReleased) {
          let slowCount = 0;
          const threshold = this.config.settleSpeedThreshold;
          for (let i = 0; i < this.blocks.length; i++) {
            const b = this.blocks[i];
            if (Math.hypot(b.vx, b.vy) < threshold) {
              slowCount++;
            }
          }
          if (slowCount / this.blocks.length >= this.config.settleFraction) {
            this.settleTimer += dt;
            // Aksamitne wygaszenie mikroprędkości przed wejściem w REST
            for (let i = 0; i < this.blocks.length; i++) {
              const b = this.blocks[i];
              b.vx *= 0.88;
              b.vy *= 0.88;
              b.angVel *= 0.85;
            }
          } else {
            this.settleTimer = 0;
          }
        }

        if (
          this.settleTimer >= this.config.fallSettleHold ||
          this.phaseTime >= this.config.fallMaxDuration
        ) {
          this._beginRest();
        }
        this._updateAtmosphereAndOpticalFields(dt);
        return;
      }

      if (this.phase === PHASES.REST) {
        if (!this.restDisturbed) {
          for (let i = 0; i < this.blocks.length; i++) {
            const b = this.blocks[i];
            const delta = Math.max(Math.abs(b.x - b.restX), Math.abs(b.y - b.restY));
            if (delta > this.maxRestDeltaPx) {
              this.maxRestDeltaPx = delta;
            }
          }
          if (this.phaseTime >= this.config.restDuration) {
            this._beginDefrag();
          }
        } else {
          this._stepGranularPhysics(dt);

        for (let i = 0; i < this.blocks.length; i++) {
          const b = this.blocks[i];
          if (b.released) {
            b.tiltX += b.angVel * dt * 0.85;
            b.tiltY = Math.sin(b.angle * 1.3 + b.seed * 6.0) * clamp(Math.abs(b.angVel) / 6.0, 0, 0.75);
            b.z += b.vz * dt;
            b.vz *= 0.96;
            if (b.z > 65) { b.z = 65; b.vz = -Math.abs(b.vz) * 0.4; }
            else if (b.z < -65) { b.z = -65; b.vz = Math.abs(b.vz) * 0.4; }
          }
        }
          for (let i = 0; i < this.blocks.length; i++) {
            const b = this.blocks[i];
            b.vx *= 0.94;
            b.vy *= 0.94;
            b.angVel *= 0.91;
          }
          this.restIdleTimer += dt;
          if (
            this.phaseTime >= this.config.restDuration + this.restExtraDuration &&
            this.restIdleTimer >= 0.9
          ) {
            this._beginDefrag();
          }
        }
        this._updateAtmosphereAndOpticalFields(dt);
        return;
      }

      if (this.phase === PHASES.DEFRAG) {
        let allSnapped = true;
        let snappedCount = 0;
        const count = this.blocks.length;

        // Aktualizacja pozycji i przezroczystości skanera światła (Tryb 2)
        if (this.defragMode === 2) {
          const leadIn = this._defragLeadIn || 0.3;
          const scanDur = this._defragScanDuration || 2.65;
          const scanElapsed = this.phaseTime - leadIn;
          if (scanElapsed >= -0.15 && scanElapsed <= scanDur + 0.55) {
            this.scannerPos = clamp(scanElapsed / (scanDur + 0.18), 0, 1);
            const fadeIn = clamp((scanElapsed + 0.15) / 0.25, 0, 1);
            const fadeOut = clamp((scanDur + 0.55 - scanElapsed) / 0.38, 0, 1);
            this.scannerAlpha = fadeIn * fadeOut;
          } else {
            this.scannerAlpha = 0;
          }
        } else {
          this.scannerAlpha = 0;
        }

        for (let i = 0; i < count; i++) {
          const b = this.blocks[i];
          const d = b.defrag;
          if (!d) continue;

          const local = this.phaseTime - d.delay;
          if (local <= 0) {
            allSnapped = false;
            const lt = clamp(this.phaseTime / d.liftDuration, 0, 1);
            const le = easeOutCubic(lt);
            b.x = d.restX + d.liftDriftX * le;
            b.y = d.restY - d.liftHeight * le;
            // Delikatne prostowanie kąta podczas unoszenia kopca
            b.angle = d.startAngle + d.angleDelta * (le * 0.22);
            b.inFlight = this.phaseTime > 0.05;
            continue;
          }

          if (local < d.duration) {
            allSnapped = false;
            b.inFlight = true;
            const rawT = local / d.duration;
            const t = easeInOutCubic(rawT);
            const mt = 1 - t;
            b.x = mt * mt * d.startX + 2 * mt * t * d.ctrlX + t * t * d.endX;
            b.y = mt * mt * d.startY + 2 * mt * t * d.ctrlY + t * t * d.endY;
            b.z = d.startZ * (1 - t) + d.endZ * t + Math.sin(rawT * Math.PI) * d.zArc;
            const angleT = Math.min(1, t * 1.15);
            b.angle = d.startAngle + d.angleDelta * (0.22 + 0.78 * angleT);
            b.tiltX = Math.sin(rawT * Math.PI) * (0.85 + b.seed * 0.65);
            b.tiltY = Math.sin(rawT * Math.PI * 2.0 + b.seed * 6.28) * 0.35 * (1 - rawT);

            const overshoot = Math.min(d.startY, d.endY) - b.y;
            if (overshoot > this.maxDefragOvershootPx) {
              this.maxDefragOvershootPx = overshoot;
            }
          } else {
            snappedCount++;
            b.inFlight = false;
            b.x = d.endX;
            b.y = d.endY;
            b.z = d.endZ;
            b.angle = d.targetAngle;
            b.tiltX = 0;
            b.tiltY = 0;
            if (!d.snapped) {
              d.snapped = true;
              b.snapPulse = 0.85;
              b.kintsugi = 0.85;
              this._snapSparkCounter++;
              if (this._snapSparkCounter % 6 === 0) {
                this._emitSpark(
                  b.x,
                  b.y,
                  (Math.random() - 0.5) * 28,
                  -22 - Math.random() * 42,
                  0.45 + Math.random() * 0.45,
                  1.8 + Math.random() * 2.0,
                  this._snapSparkCounter % 12 === 0 ? 1 : 0
                );
              }
              if (this.onSnap) {
                this.onSnap(b.u, b.v, b.id, snappedCount / Math.max(1, count));
              }
            }
          }
        }

        if (allSnapped && !this.defragCompleteFired) {
          this.defragCompleteFired = true;
          this.completeSweep = 0;
          this.resonanceWave = 0;
          this.resonanceOrigin = { u: 0.5, v: 0.5, radial: this.defragMode === 3 || this.sculptureForm > 0 };
          this.triggerShockwave(
            this.layout.gridCenterX / Math.max(1, this.width),
            this.layout.gridCenterY / Math.max(1, this.height),
            0.78
          );
          this.scannerAlpha = 0;
          if (this.onDefragComplete) {
            this.onDefragComplete();
          }
        }
        if (this.completeSweep >= 0) {
          this.completeSweep += dt * 1.55;
        }

        if (this.phaseTime >= this.defragDuration) {
          for (let i = 0; i < count; i++) {
            const b = this.blocks[i];
            b.x = b.targetX;
            b.y = b.targetY;
            b.z = b.targetZ;
            b.angle = b.targetAngle;
            b.inFlight = false;
            b.defrag = null;
          }
          this.cycleCount += 1;
          this.phase = PHASES.ORDER;
          this.phaseTime = 0;
          this.sheenProgress = 0;
          this.scannerPos = -1;
          this.scannerAlpha = 0;
          this._notifyPhaseChange();
        }
        this._updateAtmosphereAndOpticalFields(dt);
      }
    }

    update(rawDtSeconds, frameMs) {
      if (this.paused) return;

      if (typeof frameMs === 'number' && Number.isFinite(frameMs) && frameMs > 0) {
        this.lastFrameMs = frameMs;
        if (frameMs > this.maxFrameMs) this.maxFrameMs = frameMs;
        this.fpsSamples.push(1000 / frameMs);
        if (this.fpsSamples.length > 60) this.fpsSamples.shift();
        let sum = 0;
        for (let i = 0; i < this.fpsSamples.length; i++) sum += this.fpsSamples[i];
        this.avgFps = sum / this.fpsSamples.length;
      }

      const clampedDt = clamp(rawDtSeconds, 0, MAX_DT);
      this.accumulator += clampedDt;

      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 4) {
        this._stepFixed(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
      }
    }

    resize(width, height) {
      const nextW = Math.max(Math.round(width), 320);
      const nextH = Math.max(Math.round(height), 320);
      if (nextW === this.width && nextH === this.height) return;
      this.width = nextW;
      this.height = nextH;
      this._initWorld();
    }

    setTheme(themeId) {
      if (root.THEMES && root.THEMES[themeId]) {
        this.themeId = themeId;
      }
    }

    setPaused(paused) {
      this.paused = Boolean(paused);
    }

    togglePause() {
      this.paused = !this.paused;
      return this.paused;
    }

    triggerFractureAt(x, y) {
      if (this.phase !== PHASES.ORDER || this.paused || this.phaseTime <= 0.08) {
        return false;
      }
      this._beginFall({ originX: x, originY: y });
      return true;
    }

    applyPointerBrush(x, y, dx, dy) {
      if (this.paused) return 0;
      if (this.phase !== PHASES.REST && this.phase !== PHASES.FALL) return 0;

      const radius = clamp(this.layout.blockSize * 6.8, 60, 96);
      const radiusSq = radius * radius;
      const moveSpeed = Math.hypot(dx || 0, dy || 0);
      const pushDirScale = 14.5;
      const radialScale = 135 + Math.min(260, moveSpeed * 9.5);
      const blocks = this.blocks;
      let touched = 0;

      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (this.phase === PHASES.FALL && !b.released) continue;
        const bx = b.x - x;
        const by = b.y - y;
        const distSq = bx * bx + by * by;
        if (distSq >= radiusSq) continue;

        const dist = Math.sqrt(distSq);
        const norm = 1 - dist / radius;
        const falloff = norm * norm;
        const invDist = dist > 1 ? 1 / dist : 0;

        b.vx += ((dx || 0) * pushDirScale + bx * invDist * radialScale) * falloff;
        b.vy += ((dy || 0) * pushDirScale * 0.72 + by * invDist * radialScale * 0.65 - 28) * falloff;
        b.angVel += ((dx || 0) * 0.14 + (bx * invDist) * 1.4) * falloff;
        b.snapPulse = Math.max(b.snapPulse, falloff * 0.22);
        touched++;
      }

      if (touched > 0) {
        if (this.phase === PHASES.REST) {
          this.restDisturbed = true;
          this.restIdleTimer = 0;
          const desiredExtra = Math.min(4.8, this.phaseTime + 1.35 - this.config.restDuration);
          if (desiredExtra > this.restExtraDuration) {
            this.restExtraDuration = desiredExtra;
          }
        }
        if (this.onSandBrush) {
          const intensity = clamp((moveSpeed / 26) * 0.7 + Math.min(0.4, touched / 36), 0.08, 1);
          const panX = clamp((x / Math.max(1, this.width)) * 2 - 1, -0.7, 0.7);
          this.onSandBrush(intensity, panX);
        }
        if (Math.random() < 0.65) {
          this._emitSpark(
            x + (Math.random() - 0.5) * 32,
            y + (Math.random() - 0.5) * 18,
            (dx || 0) * 1.8 + (Math.random() - 0.5) * 35,
            -28 - Math.random() * 55,
            0.42 + Math.random() * 0.42,
            1.7 + Math.random() * 2.1,
            Math.random() < 0.4 ? 1 : 0
          );
        }
      }

      return touched;
    }

    setHoverPointer(x, y, active) {
      this.hoverActive = Boolean(active);
      if (this.hoverActive) {
        this.hoverX = x;
        this.hoverY = y;
      }
    }

    setDefragMode(mode) {
      if (mode === null || mode === undefined) {
        this.forcedDefragMode = null;
        return;
      }
      const m = ((mode | 0) % 4 + 4) % 4;
      this.forcedDefragMode = m;
      this.defragMode = m;
    }

    setSculptureForm(formIndex) {
      if (formIndex === null || formIndex === undefined) {
        this.forcedForm = null;
        return this.sculptureForm;
      }
      const f = ((formIndex | 0) % 4 + 4) % 4;
      this.forcedForm = f;
      const snap = this.phase === PHASES.ORDER;
      this._assignSculptureTargets(f, snap);
      if (snap) {
        this.triggerShockwave(
          this.layout.gridCenterX / Math.max(1, this.width),
          this.layout.gridCenterY / Math.max(1, this.height),
          0.62
        );
      }
      return f;
    }

    getState() {
      return {
        phase: this.phase,
        phaseTime: this.phaseTime,
        elapsedTime: this.elapsedTime,
        sheenProgress: this.sheenProgress,
        completeSweep: this.completeSweep,
        resonanceWave: this.resonanceWave,
        resonanceOrigin: this.resonanceOrigin,
        atmosphereEnergy: this.atmosphereEnergy,
        defragMode: this.defragMode,
        sculptureForm: this.sculptureForm,
        formVersion: this.formVersion,
        shockwave: this.shockwave,
        scannerPos: this.scannerPos,
        scannerAlpha: this.scannerAlpha,
        cycleCount: this.cycleCount,
        layout: this.layout,
        blocks: this.blocks,
        themeId: this.themeId,
        width: this.width,
        height: this.height,
        hoverX: this.hoverX,
        hoverY: this.hoverY,
        hoverActive: this.hoverActive,
        sparks: {
          count: this.maxSparks,
          x: this.sparkX,
          y: this.sparkY,
          life: this.sparkLife,
          maxLife: this.sparkMaxLife,
          size: this.sparkSize,
          kind: this.sparkKind,
        },
      };
    }

    getDebugStats() {
      return {
        phase: this.phase,
        fps: Math.round(this.avgFps * 10) / 10,
        lastFrameMs: Math.round(this.lastFrameMs * 10) / 10,
        maxFrameMs: Math.round(this.maxFrameMs * 10) / 10,
        maxRestDeltaPx: Math.round(this.maxRestDeltaPx * 100) / 100,
        maxDefragOvershootPx: Math.round(this.maxDefragOvershootPx * 100) / 100,
        restDisturbed: this.restDisturbed,
        cycleCount: this.cycleCount,
        defragMode: this.defragMode,
        sculptureForm: this.sculptureForm,
        paused: this.paused,
        themeId: this.themeId,
        blockCount: this.blocks.length,
        rendererMode: this.rendererMode,
      };
    }
  }

  root.PHASES = PHASES;
  root.EntropySimulation = EntropySimulation;
})();
