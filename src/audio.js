(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});

  const MASTER_LEVEL = 0.24;
  const IMPACT_COOLDOWN_MS = 45;
  const SNAP_COOLDOWN_MS = 68;
  const BRUSH_COOLDOWN_MS = 52;

  class EntropyAudio {
    constructor(options = {}) {
      this.themeId = options.themeId || 'obsidian';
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
      this.padLfo = null;

      this._lastImpactMs = 0;
      this._lastSnapMs = 0;
      this._lastBrushMs = 0;
      this._noteStep = 0;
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

        // Bezpiecznik przed clippingiem
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 24;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.008;
        compressor.release.value = 0.22;

        const masterGain = ctx.createGain();
        masterGain.gain.value = 0;

        const dryGain = ctx.createGain();
        dryGain.gain.value = 0.72;

        const reverbGain = ctx.createGain();
        reverbGain.gain.value = 0.42;

        const convolver = ctx.createConvolver();
        convolver.buffer = this._createReverbImpulse(ctx, 2.0, 2.6);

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
      const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
      const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          const env = Math.pow(1 - t, decay);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.55 + white * 0.45;
          data[i] = lp * env * 0.65;
        }
      }
      return impulse;
    }

    _initAmbientPad(ctx) {
      const theme = this._getTheme();
      const padHz = theme.audioPadHz || [146.83, 220.0];

      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 320;
      padFilter.Q.value = 0.7;

      const padGain = ctx.createGain();
      padGain.gain.value = 0.0;

      const oscA = ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.value = padHz[0] - 0.8;

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = padHz[1] + 1.1;

      const oscBGain = ctx.createGain();
      oscBGain.gain.value = 0.34;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.11;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 55;

      oscA.connect(padFilter);
      oscB.connect(oscBGain);
      oscBGain.connect(padFilter);
      lfo.connect(lfoGain);
      lfoGain.connect(padFilter.frequency);

      padFilter.connect(padGain);
      padGain.connect(this.dryGain);
      padGain.connect(this.reverbGain);

      oscA.start();
      oscB.start();
      lfo.start();

      this.padFilter = padFilter;
      this.padGain = padGain;
      this.padOscA = oscA;
      this.padOscB = oscB;
      this.padLfo = lfo;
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
        if (this.ctx && this.padOscA && this.padOscB) {
          const padHz = this._getTheme().audioPadHz || [146.83, 220.0];
          const now = this.ctx.currentTime;
          this.padOscA.frequency.setTargetAtTime(padHz[0] - 0.8, now, 0.55);
          this.padOscB.frequency.setTargetAtTime(padHz[1] + 1.1, now, 0.55);
        }
      }
    }

    updatePhaseBreath(phase, atmosphereEnergy) {
      if (!this.ctx || !this.padGain || !this.padFilter) return;
      if (!this.enabled || this.paused || this.pageHidden || this.ctx.state !== 'running') {
        this.padGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35);
        return;
      }

      const energy = Math.max(0, Math.min(1, atmosphereEnergy || 0));
      let targetGain = 0.04;
      let targetCutoff = 380;

      if (phase === 'FALL') {
        targetGain = 0.032 + energy * 0.01;
        targetCutoff = 310 + energy * 90;
      } else if (phase === 'REST') {
        targetGain = 0.013;
        targetCutoff = 210;
      } else if (phase === 'DEFRAG') {
        targetGain = 0.058;
        targetCutoff = 520 + energy * 60;
      }

      const now = this.ctx.currentTime;
      this.padGain.gain.setTargetAtTime(targetGain, now, 0.85);
      this.padFilter.frequency.setTargetAtTime(targetCutoff, now, 0.85);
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

  root.EntropyAudio = EntropyAudio;
})();
