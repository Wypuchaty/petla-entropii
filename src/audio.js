(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const MASTER_LEVEL = 0.22;
  const IMPACT_COOLDOWN_MS = 45;
  const SNAP_COOLDOWN_MS = 68;
  const BRUSH_COOLDOWN_MS = 52;
  const HOVER_CHIME_COOLDOWN_MS = 140;

  // 6 subtelnych, otwartych układów harmonicznych (Eno / Sakamoto: kwinty, nony, lidyjskie/doryckie)
  const SCULPTURE_VOICINGS = [
    // 0: Monolit — otwarta kwinta + oktawa, architektoniczna cisza
    { ratioA: 1.0, ratioB: 1.4983, ratioC: 2.0, levelC: 0.14, filterBias: -25, reverbBias: 0.0, lfoHz: 0.055 },
    // 1: Zaćmienie — zawieszona nona, ciemniejsze ciepło i głębszy ogon
    { ratioA: 1.0, ratioB: 1.4983, ratioC: 2.2449, levelC: 0.17, filterBias: -55, reverbBias: 0.08, lfoHz: 0.042 },
    // 2: Spirala Fibonacciego — dorycka seksta + nona, organiczne światło
    { ratioA: 1.0, ratioB: 1.6818, ratioC: 2.2449, levelC: 0.16, filterBias: 20, reverbBias: 0.04, lfoHz: 0.075 },
    // 3: Kryształowy Diament — lidyjska #11 w górnym rejestrze
    { ratioA: 1.0, ratioB: 1.4983, ratioC: 2.8284, levelC: 0.12, filterBias: 60, reverbBias: 0.06, lfoHz: 0.085 },
    // 4: Wstęga Möbiusa / Węzeł Torusa — kwartalno-septymowa przestrzeń
    { ratioA: 1.0, ratioB: 1.3348, ratioC: 1.8877, levelC: 0.16, filterBias: 10, reverbBias: 0.11, lfoHz: 0.05 },
    // 5: Świątynny Łuk / Sakralna Mandala — otwarta kwinta + wielka decyma
    { ratioA: 1.0, ratioB: 1.4983, ratioC: 2.5198, levelC: 0.15, filterBias: -15, reverbBias: 0.14, lfoHz: 0.038 },
  ];

  function normalizeFormIndex(formIndex) {
    const n = Math.floor(Number(formIndex));
    if (!Number.isFinite(n)) return 0;
    return ((n % SCULPTURE_VOICINGS.length) + SCULPTURE_VOICINGS.length) % SCULPTURE_VOICINGS.length;
  }

  class EntropyAudio {
    constructor(options = {}) {
      this.themeId = options.themeId || 'obsidian';
      this.sculptureForm = normalizeFormIndex(options.sculptureForm || 0);
      this.enabled = false;
      this.paused = false;
      this.pageHidden = false;

      this.ctx = null;
      this.masterGain = null;
      this.dryGain = null;
      this.reverbGain = null;
      this.compressor = null;
      this.noiseBuffer = null;

      this.padGain = null;
      this.padFilter = null;
      this.padOscA = null;
      this.padOscB = null;
      this.padOscC = null;
      this.padGainC = null;
      this.padLfo = null;

      this.singGain = null;
      this.singFilter = null;
      this.singPanner = null;
      this.singOscA = null;
      this.singOscB = null;
      this.singOscFifth = null;
      this.singPanLfo = null;

      this._lastImpactMs = 0;
      this._lastSnapMs = 0;
      this._lastBrushMs = 0;
      this._lastHoverChimeMs = 0;
      this._noteStep = 0;
      this._baseReverbLevel = 0.5;
      this._supported = typeof (window.AudioContext || window.webkitAudioContext) === 'function';
    }

    _getTheme() {
      return (root.THEMES && root.THEMES[this.themeId]) || root.THEMES.obsidian;
    }

    _ensureContext() {
      if (!this._supported) return false;
      if (this.ctx) {
        if (this.ctx.state === 'suspended' && this.enabled && !this.paused && !this.pageHidden) {
          this.ctx.resume().catch(() => {});
        }
        return true;
      }

      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();

        // Łagodny bezpiecznik przed clippingiem — zachowuje oddech dynamiki
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 30;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.015;
        compressor.release.value = 0.38;

        const masterGain = ctx.createGain();
        masterGain.gain.value = 0;

        const dryGain = ctx.createGain();
        dryGain.gain.value = 0.66;

        const reverbGain = ctx.createGain();
        reverbGain.gain.value = this._baseReverbLevel;

        const convolver = ctx.createConvolver();
        convolver.buffer = this._createReverbImpulse(ctx, 4.1, 2.35);

        dryGain.connect(masterGain);
        reverbGain.connect(convolver);
        convolver.connect(masterGain);
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);

        this.ctx = ctx;
        this.compressor = compressor;
        this.masterGain = masterGain;
        this.dryGain = dryGain;
        this.reverbGain = reverbGain;
        this.noiseBuffer = this._createNoiseBuffer(ctx, 2.0);
        this._initAmbientPad(ctx);
        this._initSingularityVoice(ctx);
        this._applyVoicing(0.05);
        return true;
      } catch (err) {
        console.warn('Pętla Entropii: nie udało się zainicjalizować Web Audio API:', err);
        this._supported = false;
        return false;
      }
    }

    _createNoiseBuffer(ctx, durationSeconds) {
      const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      // Miękki szum z delikatnym wygładzeniem wysokich tonów
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        prev = prev * 0.35 + white * 0.65;
        data[i] = prev;
      }
      return buffer;
    }

    _createReverbImpulse(ctx, durationSeconds, decay) {
      const sr = ctx.sampleRate;
      const length = Math.max(1, Math.floor(sr * durationSeconds));
      const impulse = ctx.createBuffer(2, length, sr);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        let hp = 0;
        let prev = 0;
        const smooth = ch === 0 ? 0.62 : 0.66;
        const attackSamples = Math.floor(sr * 0.032);
        for (let i = 0; i < length; i++) {
          const t = i / length;
          // Miękkie narastanie na początku ogona (brak twardego kliku / slapbacku)
          const onset = i < attackSamples ? i / attackSamples : 1;
          const env = Math.pow(1 - t, decay) * onset;
          // Ciemnienie wysokich tonów w miarę zanikania pogłosu (powietrze sali muzealnej)
          const white = Math.random() * 2 - 1;
          const damp = smooth + t * 0.24;
          lp = lp * damp + white * (1 - damp);
          // Bardzo subtelny filtr górnoprzepustowy przeciwko dudnieniu
          hp = lp - prev + 0.992 * hp;
          prev = lp;
          data[i] = hp * env * 0.56;
        }
        // Dyskretne wczesne odbicia architektoniczne (galeria / beton & szkło)
        const earlyOffsets = ch === 0 ? [0.023, 0.047, 0.079] : [0.029, 0.053, 0.089];
        const earlyGains = [0.22, 0.14, 0.09];
        for (let e = 0; e < earlyOffsets.length; e++) {
          const idx = Math.floor(earlyOffsets[e] * sr);
          if (idx < length) {
            data[idx] += earlyGains[e] * (ch === 0 ? 1 : -1);
          }
        }
      }
      return impulse;
    }

    _initAmbientPad(ctx) {
      const theme = this._getTheme();
      const padHz = theme.audioPadHz || [146.83, 220.0];
      const baseHz = padHz[0];
      const voicing = SCULPTURE_VOICINGS[this.sculptureForm];

      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 300;
      padFilter.Q.value = 0.65;

      const padGain = ctx.createGain();
      padGain.gain.value = 0.0;

      const oscA = ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.value = baseHz * voicing.ratioA - 0.35;

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = baseHz * voicing.ratioB + 0.45;

      const oscBGain = ctx.createGain();
      oscBGain.gain.value = 0.28;

      const oscC = ctx.createOscillator();
      oscC.type = 'sine';
      oscC.frequency.value = baseHz * voicing.ratioC - 0.2;

      const oscCGain = ctx.createGain();
      oscCGain.gain.value = voicing.levelC;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = voicing.lfoHz;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 48;

      oscA.connect(padFilter);
      oscB.connect(oscBGain);
      oscBGain.connect(padFilter);
      oscC.connect(oscCGain);
      oscCGain.connect(padFilter);
      lfo.connect(lfoGain);
      lfoGain.connect(padFilter.frequency);

      padFilter.connect(padGain);
      padGain.connect(this.dryGain);
      padGain.connect(this.reverbGain);

      oscA.start();
      oscB.start();
      oscC.start();
      lfo.start();

      this.padFilter = padFilter;
      this.padGain = padGain;
      this.padOscA = oscA;
      this.padOscB = oscB;
      this.padOscC = oscC;
      this.padGainC = oscCGain;
      this.padLfo = lfo;
    }

    _initSingularityVoice(ctx) {
      const theme = this._getTheme();
      const padHz = theme.audioPadHz || [146.83, 220.0];
      const baseHz = padHz[0];

      const singFilter = ctx.createBiquadFilter();
      singFilter.type = 'lowpass';
      singFilter.frequency.value = 120;
      singFilter.Q.value = 1.6;

      const singGain = ctx.createGain();
      singGain.gain.value = 0.0;

      // Dwa ciepłe sub-oscylatory z bardzo wolnym dudnieniem (0.35 Hz beating)
      const oscA = ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.value = baseHz * 0.5;

      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.value = baseHz * 0.5 + 0.35;

      const oscBGain = ctx.createGain();
      oscBGain.gain.value = 0.72;

      const oscFifth = ctx.createOscillator();
      oscFifth.type = 'triangle';
      oscFifth.frequency.value = baseHz * 0.998;

      const oscFifthGain = ctx.createGain();
      oscFifthGain.gain.value = 0.22;

      oscA.connect(singFilter);
      oscB.connect(oscBGain);
      oscBGain.connect(singFilter);
      oscFifth.connect(oscFifthGain);
      oscFifthGain.connect(singFilter);

      singFilter.connect(singGain);

      let panner = null;
      let panLfo = null;
      if (typeof ctx.createStereoPanner === 'function') {
        panner = ctx.createStereoPanner();
        panner.pan.value = 0;

        panLfo = ctx.createOscillator();
        panLfo.type = 'sine';
        panLfo.frequency.value = 0.13;
        const panLfoGain = ctx.createGain();
        panLfoGain.gain.value = 0.14;
        panLfo.connect(panLfoGain);
        panLfoGain.connect(panner.pan);
        panLfo.start();

        singGain.connect(panner);
        panner.connect(this.dryGain);
        panner.connect(this.reverbGain);
      } else {
        singGain.connect(this.dryGain);
        singGain.connect(this.reverbGain);
      }

      oscA.start();
      oscB.start();
      oscFifth.start();

      this.singFilter = singFilter;
      this.singGain = singGain;
      this.singPanner = panner;
      this.singOscA = oscA;
      this.singOscB = oscB;
      this.singOscFifth = oscFifth;
      this.singPanLfo = panLfo;
    }

    _applyVoicing(timeConstant) {
      if (!this.ctx || !this.padOscA || !this.padOscB) return;
      const now = this.ctx.currentTime;
      const tc = Math.max(0.05, timeConstant || 1.1);
      const padHz = this._getTheme().audioPadHz || [146.83, 220.0];
      const baseHz = padHz[0];
      const voicing = SCULPTURE_VOICINGS[this.sculptureForm] || SCULPTURE_VOICINGS[0];

      this.padOscA.frequency.setTargetAtTime(baseHz * voicing.ratioA - 0.35, now, tc);
      this.padOscB.frequency.setTargetAtTime(baseHz * voicing.ratioB + 0.45, now, tc);
      if (this.padOscC) {
        this.padOscC.frequency.setTargetAtTime(baseHz * voicing.ratioC - 0.2, now, tc);
      }
      if (this.padGainC) {
        this.padGainC.gain.setTargetAtTime(voicing.levelC, now, tc * 0.9);
      }
      if (this.padLfo) {
        this.padLfo.frequency.setTargetAtTime(voicing.lfoHz, now, tc);
      }
      if (this.reverbGain) {
        const targetReverb = Math.max(0.36, Math.min(0.72, this._baseReverbLevel + voicing.reverbBias));
        this.reverbGain.gain.setTargetAtTime(targetReverb, now, tc);
      }
      if (this.singOscA && this.singOscB && this.singOscFifth) {
        this.singOscA.frequency.setTargetAtTime(baseHz * 0.5, now, tc * 0.7);
        this.singOscB.frequency.setTargetAtTime(baseHz * 0.5 + 0.35, now, tc * 0.7);
        this.singOscFifth.frequency.setTargetAtTime(baseHz * 0.998, now, tc * 0.7);
      }
    }

    _applyMasterGain(fadeSeconds) {
      if (!this.ctx || !this.masterGain) return;
      const shouldPlay = this.enabled && !this.paused && !this.pageHidden;
      const target = shouldPlay ? MASTER_LEVEL : 0;
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(target, now + fadeSeconds);
    }

    _routePanned(node, panValue) {
      if (typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = Math.max(-0.65, Math.min(0.65, panValue));
        node.connect(panner);
        panner.connect(this.dryGain);
        panner.connect(this.reverbGain);
        return panner;
      }
      node.connect(this.dryGain);
      node.connect(this.reverbGain);
      return node;
    }

    setEnabled(nextEnabled) {
      const want = Boolean(nextEnabled);
      if (want) {
        if (!this._ensureContext()) {
          this.enabled = false;
          return false;
        }
        this.enabled = true;
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this._applyMasterGain(0.25);
      } else {
        this.enabled = false;
        this._applyMasterGain(0.15);
      }
      return this.enabled;
    }

    toggle() {
      return this.setEnabled(!this.enabled);
    }

    setTheme(themeId) {
      if (root.THEMES && root.THEMES[themeId]) {
        this.themeId = themeId;
        this._applyVoicing(0.75);
      }
    }

    setSculptureForm(formIndex) {
      const next = normalizeFormIndex(formIndex);
      if (next === this.sculptureForm) return;
      this.sculptureForm = next;
      this._applyVoicing(1.15);
    }

    updatePhaseBreath(phase, atmosphereEnergy, sculptureForm) {
      if (typeof sculptureForm === 'number' && Number.isFinite(sculptureForm)) {
        const nextForm = normalizeFormIndex(sculptureForm);
        if (nextForm !== this.sculptureForm) {
          this.sculptureForm = nextForm;
          this._applyVoicing(1.15);
        }
      }

      if (!this.ctx || !this.padGain || !this.padFilter) return;
      if (!this.enabled || this.paused || this.pageHidden || this.ctx.state !== 'running') {
        this.padGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35);
        if (this.singGain) {
          this.singGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
        }
        return;
      }

      const energy = Math.max(0, Math.min(1, atmosphereEnergy || 0));
      const voicing = SCULPTURE_VOICINGS[this.sculptureForm] || SCULPTURE_VOICINGS[0];
      let targetGain = 0.038;
      let targetCutoff = 360;

      if (phase === 'FALL') {
        targetGain = 0.03 + energy * 0.011;
        targetCutoff = 300 + energy * 90;
      } else if (phase === 'REST') {
        targetGain = 0.012;
        targetCutoff = 195;
      } else if (phase === 'DEFRAG') {
        targetGain = 0.052;
        targetCutoff = 490 + energy * 65;
      }

      targetCutoff = Math.max(150, Math.min(900, targetCutoff + voicing.filterBias));

      const now = this.ctx.currentTime;
      this.padGain.gain.setTargetAtTime(targetGain, now, 0.95);
      this.padFilter.frequency.setTargetAtTime(targetCutoff, now, 0.95);
    }

    // Aksamitne alikwoty mis tybetańskich / szklanej harfy przy fali 3D pod kursorem w ORDER
    triggerHoverChime(intensity, panX, u, v) {
      if (!this.enabled || this.paused || this.pageHidden || !this.ctx) return;
      if (this.ctx.state !== 'running') return;

      const nowMs = performance.now();
      if (nowMs - this._lastHoverChimeMs < HOVER_CHIME_COOLDOWN_MS) return;
      this._lastHoverChimeMs = nowMs;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const amt = Math.max(0.08, Math.min(1, Number.isFinite(intensity) ? intensity : 0.35));
      const theme = this._getTheme();
      const scale = theme.audioScale || [293.66, 329.63, 369.99, 440, 493.88, 587.33];

      const uClamped = Math.max(0, Math.min(1, Number.isFinite(u) ? u : 0.5));
      const vClamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5));
      const idxFloat = (uClamped * 0.6 + (1 - vClamped) * 0.4) * (scale.length - 1);
      const baseFreq = scale[Math.max(0, Math.min(scale.length - 1, Math.round(idxFloat)))];

      const pan = Number.isFinite(panX) ? panX : (uClamped - 0.5) * 1.1;

      // Nieharmoniczne składowe misy / szklanej harfy z subtelnym beating ±0.2 Hz
      const partials = [
        { mult: 1.0, amp: 0.018 * (0.55 + amt * 0.65), attack: 0.055, decay: 2.8, beat: 0.2 },
        { mult: 2.71, amp: 0.0085 * (0.5 + amt * 0.65), attack: 0.038, decay: 1.9, beat: 0.2 },
        { mult: 5.18, amp: 0.0032 * amt, attack: 0.028, decay: 1.25, beat: 0.0 },
      ];

      for (let i = 0; i < partials.length; i++) {
        const p = partials[i];
        const f = baseFreq * p.mult;
        if (f > 7200) continue;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(p.amp, now + p.attack);
        env.gain.exponentialRampToValueAtTime(0.0001, now + p.attack + p.decay);
        this._routePanned(env, pan + (i - 1) * 0.08);

        if (p.beat > 0) {
          const oscL = ctx.createOscillator();
          const oscR = ctx.createOscillator();
          oscL.type = 'sine';
          oscR.type = 'sine';
          oscL.frequency.setValueAtTime(f - p.beat, now);
          oscR.frequency.setValueAtTime(f + p.beat, now);

          const pairGain = ctx.createGain();
          pairGain.gain.value = 0.55;
          oscL.connect(pairGain);
          oscR.connect(pairGain);
          pairGain.connect(env);

          const stopAt = now + p.attack + p.decay + 0.08;
          oscL.start(now);
          oscR.start(now);
          oscL.stop(stopAt);
          oscR.stop(stopAt);
        } else {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now);
          osc.connect(env);
          osc.start(now);
          osc.stop(now + p.attack + p.decay + 0.08);
        }
      }
    }

    // Głęboki, hipnotyczny rezonans grawitacyjnej osobliwości (hold)
    updateSingularity(active, strength, panX) {
      if (!this.ctx || !this.singGain || !this.singFilter) return;
      const now = this.ctx.currentTime;
      const canPlay = this.enabled && !this.paused && !this.pageHidden && this.ctx.state === 'running';
      const s = canPlay && active ? Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0.6)) : 0;

      const targetGain = s * 0.095;
      const targetCutoff = 110 + s * 190;
      const tc = active && canPlay ? 0.28 : 0.62;

      this.singGain.gain.setTargetAtTime(targetGain, now, tc);
      this.singFilter.frequency.setTargetAtTime(targetCutoff, now, tc);

      if (this.singPanner && Number.isFinite(panX)) {
        const clampedPan = Math.max(-0.62, Math.min(0.62, panX));
        this.singPanner.pan.setTargetAtTime(clampedPan, now, 0.25);
      }
    }

    triggerSandBrush(intensity, panX) {
      if (!this.enabled || this.paused || this.pageHidden || !this.ctx || !this.noiseBuffer) return;
      if (this.ctx.state !== 'running') return;

      const nowMs = performance.now();
      if (nowMs - this._lastBrushMs < BRUSH_COOLDOWN_MS) return;
      this._lastBrushMs = nowMs;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const amt = Math.max(0.08, Math.min(1, intensity || 0.25));
      const theme = this._getTheme();
      const centerHz =
        theme.material === 'glass' ? 2250 : theme.material === 'ceramic' ? 1480 : 1850;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const maxOffset = Math.max(0, this.noiseBuffer.duration - 0.16);
      const offset = Math.random() * maxOffset;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = centerHz * (0.85 + Math.random() * 0.32);
      filter.Q.value = 2.4;

      const gain = ctx.createGain();
      const peak = 0.018 + amt * 0.04;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11 + amt * 0.06);

      src.connect(filter);
      filter.connect(gain);
      this._routePanned(gain, panX || 0);
      src.start(now, offset, 0.18);

      // Bardzo cichy krystaliczny alikwot piasku
      const scale = theme.audioScale || [293.66, 329.63, 369.99, 440, 493.88];
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = scale[(Math.random() * scale.length) | 0] * 2;
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.0001, now);
      tGain.gain.linearRampToValueAtTime(0.004 + amt * 0.006, now + 0.008);
      tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.connect(tGain);
      this._routePanned(tGain, panX || 0);
      osc.start(now);
      osc.stop(now + 0.068);
    }

    setPaused(paused) {
      this.paused = Boolean(paused);
      this._applyMasterGain(this.paused ? 0.14 : 0.22);
    }

    setPageHidden(hidden) {
      this.pageHidden = Boolean(hidden);
      this._applyMasterGain(this.pageHidden ? 0.08 : 0.22);
    }

    triggerImpact(energy) {
      if (!this.enabled || this.paused || this.pageHidden || !this.ctx || !this.noiseBuffer) return;
      if (this.ctx.state !== 'running') return;

      const nowMs = performance.now();
      if (nowMs - this._lastImpactMs < IMPACT_COOLDOWN_MS) return;
      this._lastImpactMs = nowMs;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const e = Math.max(0.08, Math.min(1, energy || 0.2));
      const theme = this._getTheme();
      const baseHz = theme.audioFilterHz || 1100;

      // 1. Miękki, filtrowany szum przesypujących się kryształków
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const maxOffset = Math.max(0, this.noiseBuffer.duration - 0.18);
      const offset = Math.random() * maxOffset;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = baseHz * (0.68 + Math.random() * 0.72);
      filter.Q.value = 1.8 + Math.random() * 1.4;

      const gain = ctx.createGain();
      const amp = 0.05 + e * 0.11;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09 + e * 0.08);

      src.connect(filter);
      filter.connect(gain);
      this._routePanned(gain, (Math.random() - 0.5) * 0.9);

      src.start(now, offset, 0.2);

      // 2. Delikatny szklano-ceramiczny stukot ziarna
      if (Math.random() < 0.72) {
        const osc = ctx.createOscillator();
        const toneGain = ctx.createGain();
        osc.type = theme.material === 'ceramic' ? 'sine' : 'triangle';
        const freq = 320 + Math.random() * 480 + (theme.material === 'glass' ? 280 : 0);
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.032);

        const tAmp = (0.014 + e * 0.026) * (theme.material === 'glass' ? 0.85 : 1);
        toneGain.gain.setValueAtTime(0.0001, now);
        toneGain.gain.linearRampToValueAtTime(tAmp, now + 0.004);
        toneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

        osc.connect(toneGain);
        this._routePanned(toneGain, (Math.random() - 0.5) * 0.85);
        osc.start(now);
        osc.stop(now + 0.045);
      }
    }

    triggerSnap(u, v, id, progress) {
      if (!this.enabled || this.paused || this.pageHidden || !this.ctx) return;
      if (this.ctx.state !== 'running') return;

      const nowMs = performance.now();
      if (nowMs - this._lastSnapMs < SNAP_COOLDOWN_MS) return;
      this._lastSnapMs = nowMs;

      const ctx = this.ctx;
      const now = ctx.currentTime;
      const theme = this._getTheme();
      const scale = theme.audioScale || [293.66, 329.63, 369.99, 440, 493.88, 587.33];

      // Delikatna melodia pentatoniczna rosnąca wraz z postępem układania
      const p = Math.max(0, Math.min(1, typeof progress === 'number' ? progress : u || 0));
      const baseIndex = Math.floor(p * (scale.length - 3));
      const offsetIdx = (this._noteStep + (id || 0)) % 3;
      this._noteStep = (this._noteStep + 1) % 12;
      const freq = scale[Math.min(scale.length - 1, baseIndex + offsetIdx)];

      const osc = ctx.createOscillator();
      osc.type = theme.material === 'metal' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const env = ctx.createGain();
      const peak = 0.042 + (1 - (v || 0.5)) * 0.018;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

      osc.connect(env);
      this._routePanned(env, ((u || 0.5) - 0.5) * 0.9);
      osc.start(now);
      osc.stop(now + 0.48);
    }

    triggerCompleteChord() {
      if (!this.enabled || this.paused || this.pageHidden || !this.ctx) return;
      if (this.ctx.state !== 'running') return;

      const ctx = this.ctx;
      const theme = this._getTheme();
      const scale = theme.audioScale || [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25];
      // 4-dźwiękowy, kojący akord pentatoniczny
      const indices = [0, 2, 4, Math.min(scale.length - 1, 5)];
      const pans = [-0.45, -0.15, 0.15, 0.45];

      for (let i = 0; i < indices.length; i++) {
        const start = ctx.currentTime + i * 0.045;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(scale[indices[i]], start);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.055, start + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 2.3);

        osc.connect(env);
        this._routePanned(env, pans[i]);
        osc.start(start);
        osc.stop(start + 2.4);
      }
    }

    getStateLabel() {
      if (!this._supported) return 'n/a';
      return this.enabled ? 'on' : 'off';
    }
  }

  class EntropyAudioReactive {
    constructor() {
      this.active = false;
      this.status = 'off'; // 'off' | 'on' | 'denied' | 'unavailable'
      this.ctx = null;
      this.stream = null;
      this.source = null;
      this.analyser = null;
      this._freqData = new Uint8Array(128);
      this.bands = { bass: 0, mid: 0, treble: 0, energy: 0 };
      this._supported = Boolean(
        navigator.mediaDevices &&
          typeof navigator.mediaDevices.getUserMedia === 'function' &&
          typeof (window.AudioContext || window.webkitAudioContext) === 'function'
      );
      if (!this._supported) {
        this.status = 'unavailable';
      }
    }

    async enable() {
      if (this.active) return { ok: true, status: this.status };
      if (!this._supported) {
        this.status = 'unavailable';
        return { ok: false, reason: 'unavailable' };
      }

      let stream = null;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: true,
            },
          });
        } catch (err) {
          if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
            throw err;
          }
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.82;

        // Nigdy nie łączymy z ctx.destination — zero sprzężenia zwrotnego i 100% lokalnie
        source.connect(analyser);

        this.stream = stream;
        this.ctx = ctx;
        this.source = source;
        this.analyser = analyser;
        if (this._freqData.length !== analyser.frequencyBinCount) {
          this._freqData = new Uint8Array(analyser.frequencyBinCount);
        }
        this.active = true;
        this.status = 'on';
        return { ok: true, status: this.status };
      } catch (err) {
        if (stream) {
          const tracks = stream.getTracks();
          for (let i = 0; i < tracks.length; i++) tracks[i].stop();
        }
        this.active = false;
        const isDenied =
          err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
        this.status = isDenied ? 'denied' : 'unavailable';
        return { ok: false, reason: this.status };
      }
    }

    disable() {
      this.active = false;
      if (this.source) {
        try {
          this.source.disconnect();
        } catch (_) {}
        this.source = null;
      }
      this.analyser = null;
      if (this.stream) {
        const tracks = this.stream.getTracks();
        for (let i = 0; i < tracks.length; i++) {
          try {
            tracks[i].stop();
          } catch (_) {}
        }
        this.stream = null;
      }
      if (this.ctx) {
        const ctx = this.ctx;
        this.ctx = null;
        if (typeof ctx.close === 'function' && ctx.state !== 'closed') {
          ctx.close().catch(() => {});
        }
      }
      if (this._supported) {
        this.status = 'off';
      }
    }

    async toggle() {
      if (this.active) {
        this.disable();
        return { active: false, status: this.status };
      }
      const res = await this.enable();
      return { active: Boolean(res.ok && this.active), status: this.status };
    }

    _smoothBand(current, target, dt) {
      const rate = target > current ? 5.2 : 2.2;
      const k = dt >= 1 ? 1 : Math.min(1, dt * rate);
      const next = current + (target - current) * k;
      return next < 0.001 ? 0 : next;
    }

    sample(dt) {
      const stepDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60));
      const b = this.bands;

      if (!this.active || !this.analyser || !this.ctx || this.ctx.state !== 'running') {
        b.bass = this._smoothBand(b.bass, 0, stepDt);
        b.mid = this._smoothBand(b.mid, 0, stepDt);
        b.treble = this._smoothBand(b.treble, 0, stepDt);
        b.energy = this._smoothBand(b.energy, 0, stepDt);
        return b;
      }

      const data = this._freqData;
      this.analyser.getByteFrequencyData(data);

      // Bas: bin 0 (0.5x waga) + bins 1..4
      let bassSum = data[0] * 0.5;
      for (let i = 1; i <= 4; i++) bassSum += data[i];
      const rawBass = bassSum / (4.5 * 255);

      // Środek: bins 5..18
      let midSum = 0;
      for (let i = 5; i <= 18; i++) midSum += data[i];
      const rawMid = midSum / (14 * 255);

      // Góra: bins 19..56
      let trebleSum = 0;
      for (let i = 19; i <= 56; i++) trebleSum += data[i];
      const rawTreble = trebleSum / (38 * 255);

      // Próg szumu (noise gate) + delikatna kompresja zakresu dla szlachetnej reakcji
      const gate = 0.08;
      const scaleBand = (v, mult) => {
        if (v <= gate) return 0;
        const norm = (v - gate) / (1 - gate);
        const out = Math.pow(norm, 0.85) * mult;
        return out > 1 ? 1 : out;
      };

      const targetBass = scaleBand(rawBass, 1.35);
      const targetMid = scaleBand(rawMid, 1.45);
      const targetTreble = scaleBand(rawTreble, 1.65);
      const targetEnergy = Math.min(1, targetBass * 0.48 + targetMid * 0.34 + targetTreble * 0.18);

      b.bass = this._smoothBand(b.bass, targetBass, stepDt);
      b.mid = this._smoothBand(b.mid, targetMid, stepDt);
      b.treble = this._smoothBand(b.treble, targetTreble, stepDt);
      b.energy = this._smoothBand(b.energy, targetEnergy, stepDt);
      return b;
    }

    getStateLabel() {
      if (!this._supported) return 'n/a';
      return this.status;
    }
  }

  root.EntropyAudio = EntropyAudio;
  root.EntropyAudioReactive = EntropyAudioReactive;
})();
