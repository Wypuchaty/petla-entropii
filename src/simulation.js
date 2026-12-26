(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const FIXED_DT = 1 / 60;
  const MAX_DT = 0.05;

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
            x: targetX,
            y: targetY,
            vx: 0,
            vy: 0,
            angle: 0,
            angVel: 0,
            restX: targetX,
            restY: targetY,
            restAngle: 0,
            released: false,
            releaseDelay: 0,
            shudder: 0,
            snapPulse: 0,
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

      this.phase = PHASES.ORDER;
      this.phaseTime = 0;
      this.settleTimer = 0;
      this.defragMode = this.cycleCount % 3;
      this.scannerPos = -1;
      this.scannerAlpha = 0;
      this.defragCompleteFired = false;
      this.sheenProgress = 0;
      this.completeSweep = -1;
      this.maxDefragOvershootPx = 0;
    }

    _notifyPhaseChange() {
      if (this.onPhaseChange) {
        this.onPhaseChange(this.phase, this.cycleCount, this.defragMode);
      }
    }

    _beginFall() {
      this.phase = PHASES.FALL;
      this.phaseTime = 0;
      this.settleTimer = 0;
      this.completeSweep = -1;
      this.scannerPos = -1;
      this.scannerAlpha = 0;

      const { cols, rows } = this.layout;
      const { fallReleaseSpan } = this.config;
      const pattern = this.cycleCount % 3;
      const centerCol = (cols - 1) * 0.5;
      const centerRow = (rows - 1) * 0.5;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        let metric = 0;

        if (pattern === 0) {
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

        const noise = pseudoRandom(i * 11.7 + this.cycleCount * 41.3) * 0.085;
        b.released = false;
        b.releaseDelay = clamp((metric + noise) * fallReleaseSpan, 0, fallReleaseSpan + 0.08);
        b.shudder = 0;
        b.snapPulse = 0;
        b.inFlight = false;
        b.defrag = null;
        b.x = b.targetX;
        b.y = b.targetY;
        b.vx = 0;
        b.vy = 0;
        b.angle = 0;
        b.angVel = 0;
      }

      this._notifyPhaseChange();
    }

    _releaseBlock(b) {
      b.released = true;
      b.shudder = 0;
      const pattern = this.cycleCount % 3;
      const seed = b.id * 23.1 + this.cycleCount * 67.3 + 5.7;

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
      b.angVel = (pseudoRandom(seed + 2.9) - 0.5) * 8.0;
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
      this.scannerPos = -1;
      this.scannerAlpha = 0;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        b.vx = 0;
        b.vy = 0;
        b.angVel = 0;
        b.shudder = 0;
        b.restX = b.x;
        b.restY = b.y;
        b.restAngle = b.angle;
      }

      this._notifyPhaseChange();
    }

    _beginDefrag() {
      this.phase = PHASES.DEFRAG;
      this.phaseTime = 0;
      this.completeSweep = -1;
      this.defragCompleteFired = false;
      this.defragMode = this.cycleCount % 3;
      this.scannerPos = -1;
      this.scannerAlpha = 0;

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

      const leadIn = mode === 0 ? 0.34 : mode === 1 ? 0.24 : 0.3;
      const scanDuration = 2.65;
      const m0Stagger = defragStagger * 0.62;
      let maxEnd = 0;

      // Tryb 0: delikatne przesunięcie fazowe dla efektu falującego strumienia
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
        } else {
          // Tryb 2: Fazowy skaner światła — w poziomie (desktop) lub w pionie (telefon)
          const sliceCoord = isPortrait ? b.v : b.u;
          const smallWave = Math.sin((isPortrait ? b.u : b.v) * Math.PI) * 0.08;
          const jitter = (pseudoRandom(seed + 7.1) - 0.5) * 0.06;
          delay = leadIn + clamp(sliceCoord * scanDuration + smallWave + jitter, 0, scanDuration + 0.18);
          liftHeight = 14 + heightFromFloor * 26 + pseudoRandom(seed) * 16;
          liftDriftX = (pseudoRandom(seed + 2.1) - 0.5) * 22;
          duration = 0.88;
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
        let ctrlX = p0x + dx * 0.5 + clamp(dx * (mode === 1 ? 0.12 : 0.07), -26, 26);
        let ctrlY = p0y + (endY - p0y) * (mode === 2 ? 0.38 : 0.46);
        if (mode === 0) {
          ctrlY = Math.max(endY + 14, ctrlY);
        } else if (mode === 1) {
          ctrlX = p0x + dx * 0.52 + (b.u - 0.5) * 18;
          ctrlY = p0y + (endY - p0y) * 0.54;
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
          ctrlX,
          ctrlY,
          endX,
          endY,
          startAngle: b.angle,
          angleDelta: shortestAngleDelta(b.angle, 0),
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

    _stepFixed(dt) {
      this.phaseTime += dt;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        if (b.snapPulse > 0) {
          b.snapPulse = Math.max(0, b.snapPulse - dt * 4.4);
        }
      }

      if (this.phase === PHASES.ORDER) {
        this.sheenProgress = clamp(this.phaseTime / this.config.orderDuration, 0, 1);
        if (this.completeSweep >= 0) {
          this.completeSweep += dt * 1.45;
          if (this.completeSweep > 1.35) this.completeSweep = -1;
        }
        if (this.phaseTime >= this.config.orderDuration) {
          this._beginFall();
        }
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
              }
            }
          }
        }

        this._stepGranularPhysics(dt);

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
        return;
      }

      if (this.phase === PHASES.REST) {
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
            const angleT = Math.min(1, t * 1.15);
            b.angle = d.startAngle + d.angleDelta * (0.22 + 0.78 * angleT);

            const overshoot = Math.min(d.startY, d.endY) - b.y;
            if (overshoot > this.maxDefragOvershootPx) {
              this.maxDefragOvershootPx = overshoot;
            }
          } else {
            snappedCount++;
            b.inFlight = false;
            b.x = d.endX;
            b.y = d.endY;
            b.angle = 0;
            if (!d.snapped) {
              d.snapped = true;
              b.snapPulse = 0.85;
              if (this.onSnap) {
                this.onSnap(b.u, b.v, b.id, snappedCount / Math.max(1, count));
              }
            }
          }
        }

        if (allSnapped && !this.defragCompleteFired) {
          this.defragCompleteFired = true;
          this.completeSweep = 0;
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
            b.angle = 0;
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

    getState() {
      return {
        phase: this.phase,
        phaseTime: this.phaseTime,
        sheenProgress: this.sheenProgress,
        completeSweep: this.completeSweep,
        defragMode: this.defragMode,
        scannerPos: this.scannerPos,
        scannerAlpha: this.scannerAlpha,
        cycleCount: this.cycleCount,
        layout: this.layout,
        blocks: this.blocks,
        themeId: this.themeId,
        width: this.width,
        height: this.height,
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
        cycleCount: this.cycleCount,
        defragMode: this.defragMode,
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
