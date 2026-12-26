(function () {
  const root = (window.EntropyLoop = window.EntropyLoop || {});
  const canvas = document.getElementById('stage');

  if (!canvas || !root.EntropySimulation || !root.EntropyRenderer) {
    console.error('Pętla Entropii: brak wymaganych modułów.');
    return;
  }

  const initialWidth = window.innerWidth || 1280;
  const initialHeight = window.innerHeight || 720;
  const AUTO_HIDE_MS = 3000;

  const renderer = new root.EntropyRenderer(canvas);
  renderer.resize(initialWidth, initialHeight);

  const audio = root.EntropyAudio ? new root.EntropyAudio({ themeId: 'obsidian' }) : null;

  const simulation = new root.EntropySimulation({
    width: initialWidth,
    height: initialHeight,
    themeId: 'obsidian',
    onImpact: audio ? (energy) => audio.triggerImpact(energy) : null,
    onSnap: audio ? (u, v, id, progress) => audio.triggerSnap(u, v, id, progress) : null,
    onDefragComplete: audio ? () => audio.triggerCompleteChord() : null,
    onSandBrush: audio ? (intensity, panX) => audio.triggerSandBrush(intensity, panX) : null,
    onHoverRipple: audio
      ? (intensity, panX, u, v) => {
          if (typeof audio.triggerHoverChime === 'function') {
            audio.triggerHoverChime(intensity, panX, u, v);
          }
        }
      : null,
    onSingularityUpdate: audio
      ? (active, strength, panX) => {
          if (typeof audio.updateSingularity === 'function') {
            audio.updateSingularity(active, strength, panX);
          }
        }
      : null,
  });
  simulation.rendererMode = renderer.mode;

  // Elementy minimalnego paska sterowania
  const controlBar = document.getElementById('control-bar');
  const btnPause = document.getElementById('btn-pause');
  const btnAudio = document.getElementById('btn-audio');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const themeButtons = Array.from(document.querySelectorAll('.theme-btn[data-theme]'));

  function syncPauseUi() {
    if (!btnPause) return;
    const paused = simulation.paused;
    btnPause.setAttribute('aria-pressed', paused ? 'true' : 'false');
    btnPause.setAttribute('aria-label', paused ? 'Wznów (Spacja)' : 'Pauza (Spacja)');
    const label = btnPause.querySelector('.ctrl-label');
    if (label) label.textContent = paused ? 'Wznów' : 'Pauza';
  }

  function syncAudioUi() {
    if (!btnAudio) return;
    const on = Boolean(audio && audio.enabled);
    btnAudio.setAttribute('aria-pressed', on ? 'true' : 'false');
    btnAudio.setAttribute('aria-label', on ? 'Dźwięk włączony (M)' : 'Dźwięk wyłączony (M)');
  }

  const fullscreenSupported = Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);

  function syncFullscreenUi() {
    if (!btnFullscreen) return;
    if (!fullscreenSupported) {
      btnFullscreen.hidden = true;
      return;
    }
    const isFs = Boolean(document.fullscreenElement);
    btnFullscreen.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    btnFullscreen.setAttribute('aria-label', isFs ? 'Wyjdź z pełnego ekranu (F)' : 'Pełny ekran (F)');
    const label = btnFullscreen.querySelector('.ctrl-label');
    if (label) label.textContent = isFs ? 'Zamknij' : 'Pełny ekran';
  }

  function toggleFullscreen() {
    if (!fullscreenSupported) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function syncThemeUi() {
    const activeId = simulation.themeId;
    for (let i = 0; i < themeButtons.length; i++) {
      const btn = themeButtons[i];
      const isActive = btn.dataset.theme === activeId;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
    const theme = root.THEMES && root.THEMES[activeId];
    if (theme) {
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', theme.bgOuter);
    }
  }

  function applyTheme(themeId) {
    simulation.setTheme(themeId);
    if (audio) audio.setTheme(simulation.themeId);
    syncThemeUi();
    renderer.render(simulation.getState());
  }

  function applyPaused(nextPaused) {
    simulation.setPaused(nextPaused);
    if (audio) audio.setPaused(simulation.paused);
    syncPauseUi();
    updateDebugHud();
  }

  function toggleAudio() {
    if (!audio) return;
    audio.toggle();
    syncAudioUi();
    updateDebugHud();
  }

  // Auto-ukrywanie paska po 3 s bezruchu
  let hideTimer = null;
  let hoveringBar = false;

  function scheduleHide() {
    if (!controlBar) return;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      const hasFocus = controlBar.contains(document.activeElement);
      if (!hoveringBar && !hasFocus) {
        controlBar.classList.add('is-hidden');
      }
    }, AUTO_HIDE_MS);
  }

  function revealBar() {
    if (!controlBar) return;
    controlBar.classList.remove('is-hidden');
    scheduleHide();
  }

  if (controlBar) {
    controlBar.addEventListener('pointerenter', () => {
      hoveringBar = true;
      window.clearTimeout(hideTimer);
      controlBar.classList.remove('is-hidden');
    });
    controlBar.addEventListener('pointerleave', () => {
      hoveringBar = false;
      scheduleHide();
    });
    controlBar.addEventListener('focusin', () => {
      window.clearTimeout(hideTimer);
      controlBar.classList.remove('is-hidden');
    });
    controlBar.addEventListener('focusout', () => {
      scheduleHide();
    });
  }

  if (btnPause) {
    btnPause.addEventListener('click', () => {
      applyPaused(!simulation.paused);
      revealBar();
    });
  }

  if (btnAudio) {
    btnAudio.addEventListener('click', () => {
      toggleAudio();
      revealBar();
    });
  }

  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', () => {
      toggleFullscreen();
      revealBar();
    });
  }

  document.addEventListener('fullscreenchange', syncFullscreenUi);

  for (let i = 0; i < themeButtons.length; i++) {
    themeButtons[i].addEventListener('click', () => {
      applyTheme(themeButtons[i].dataset.theme);
      revealBar();
    });
  }

  window.addEventListener('pointermove', revealBar, { passive: true });
  window.addEventListener('pointerdown', revealBar, { passive: true });
  window.addEventListener('touchstart', revealBar, { passive: true });

  function applySculptureForm(formIndex) {
    simulation.setSculptureForm(formIndex);
    if (audio && typeof audio.setSculptureForm === 'function') {
      audio.setSculptureForm(simulation.sculptureForm);
    }
    renderer.render(simulation.getState());
    updateDebugHud();
  }

  // Interaktywny ogród zen: kliknięcie w ORDER -> pęknięcie od punktu dotyku,
  // przesunięcie w REST/FALL -> miękkie rozgarnianie kryształowego piasku,
  // długie przytrzymanie (> 240ms) w REST/FALL -> grawitacyjna osobliwość (orbita 3D)
  const SINGULARITY_HOLD_MS = 240;
  let activePointerId = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let downPointerX = 0;
  let downPointerY = 0;
  let singularityHoldTimer = null;

  function cancelSingularityTimer() {
    if (singularityHoldTimer !== null) {
      window.clearTimeout(singularityHoldTimer);
      singularityHoldTimer = null;
    }
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (controlBar && controlBar.contains(event.target)) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    activePointerId = event.pointerId;
    lastPointerX = x;
    lastPointerY = y;
    downPointerX = x;
    downPointerY = y;
    cancelSingularityTimer();

    if (simulation.phase === root.PHASES.ORDER) {
      simulation.triggerFractureAt(x, y);
    } else if (simulation.phase === root.PHASES.REST || simulation.phase === root.PHASES.FALL) {
      simulation.applyPointerBrush(x, y, 0, 0);
      singularityHoldTimer = window.setTimeout(() => {
        singularityHoldTimer = null;
        if (
          activePointerId !== null &&
          (simulation.phase === root.PHASES.REST || simulation.phase === root.PHASES.FALL)
        ) {
          simulation.setSingularityHold(lastPointerX, lastPointerY, true);
        }
      }, SINGULARITY_HOLD_MS);
    }
    revealBar();
  });

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Kinetyczna fala 3D fasetek pod kursorem w fazie ORDER
    simulation.setHoverPointer(x, y, true);

    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    if (event.buttons === 0 && event.pointerType === 'mouse' && activePointerId === null) return;
    const dx = x - lastPointerX;
    const dy = y - lastPointerY;
    lastPointerX = x;
    lastPointerY = y;

    if (simulation.singularity && simulation.singularity.active) {
      simulation.setSingularityHold(x, y, true);
      return;
    }

    if (singularityHoldTimer !== null && Math.hypot(x - downPointerX, y - downPointerY) > 14) {
      cancelSingularityTimer();
    }

    if (simulation.phase === root.PHASES.REST || simulation.phase === root.PHASES.FALL) {
      simulation.applyPointerBrush(x, y, dx, dy);
    }
  });

  function clearPointer(event) {
    if (activePointerId === event.pointerId) {
      cancelSingularityTimer();
      if (simulation.singularity && simulation.singularity.active) {
        simulation.setSingularityHold(lastPointerX, lastPointerY, false);
      }
      activePointerId = null;
    }
    if (event.type === 'pointerleave') {
      simulation.setHoverPointer(0, 0, false);
    }
  }
  canvas.addEventListener('pointerup', clearPointer);
  canvas.addEventListener('pointercancel', clearPointer);
  canvas.addEventListener('pointerleave', clearPointer);

  // Opcjonalny HUD diagnostyczny aktywowany wyłącznie przez ?debug=1
  const params = new URLSearchParams(window.location.search);
  const debugEnabled = params.get('debug') === '1';
  let debugEl = null;
  if (debugEnabled) {
    debugEl = document.createElement('div');
    debugEl.id = 'debug-hud';
    debugEl.style.cssText = [
      'position:fixed',
      'top:10px',
      'left:10px',
      'z-index:10',
      'max-width:calc(100vw - 20px)',
      'padding:4px 8px',
      'border-radius:6px',
      'background:rgba(10,12,18,0.72)',
      'color:#e6edf7',
      'font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace',
      'pointer-events:none',
      'letter-spacing:0.01em',
    ].join(';');
    document.body.appendChild(debugEl);
  }

  function updateDebugHud() {
    if (!debugEl) return;
    const s = simulation.getDebugStats();
    const audioState = audio ? audio.getStateLabel() : 'n/a';
    debugEl.textContent = `${s.phase}${s.paused ? '(P)' : ''} | ${s.fps} FPS | maxFrame ${s.maxFrameMs}ms | restΔ ${s.maxRestDeltaPx}px | over ${s.maxDefragOvershootPx}px | c${s.cycleCount}/m${s.defragMode}/f${s.sculptureForm} | ${s.themeId} | ${s.blockCount} | ${renderer.mode} dpr=${renderer.dpr} | audio=${audioState}`;
  }

  function handleResize() {
    const w = window.innerWidth || document.documentElement.clientWidth || 1280;
    const h = window.innerHeight || document.documentElement.clientHeight || 720;
    renderer.resize(w, h);
    simulation.resize(w, h);
    renderer.render(simulation.getState());
  }

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(handleResize);
    observer.observe(document.documentElement);
  } else {
    window.addEventListener('resize', handleResize);
  }

  let lastTimestamp = null;
  let lastBreathMs = 0;

  function loop(timestamp) {
    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
    }
    const frameMs = timestamp - lastTimestamp;
    lastTimestamp = timestamp;

    if (!document.hidden) {
      const dtSeconds = Math.min(frameMs / 1000, 0.05);
      simulation.update(dtSeconds, frameMs);
      if (audio && timestamp - lastBreathMs > 100) {
        lastBreathMs = timestamp;
        audio.updatePhaseBreath(simulation.phase, simulation.atmosphereEnergy, simulation.sculptureForm);
      }
      renderer.checkAdaptiveDpr(simulation.avgFps, dtSeconds);
      renderer.render(simulation.getState());
      updateDebugHud();
    }

    window.requestAnimationFrame(loop);
  }

  document.addEventListener('visibilitychange', () => {
    lastTimestamp = null;
    if (audio) audio.setPageHidden(document.hidden);
  });

  // Skróty klawiaturowe: Spacja (pauza), M (dźwięk), 1/2/3 (motywy)
  window.addEventListener('keydown', (event) => {
    if (event.key === '1') {
      applyTheme('obsidian');
      revealBar();
    } else if (event.key === '2') {
      applyTheme('ceramic');
      revealBar();
    } else if (event.key === '3') {
      applyTheme('aurora');
      revealBar();
    } else if (event.key === 'm' || event.key === 'M') {
      toggleAudio();
      revealBar();
    } else if (event.key === 'f' || event.key === 'F') {
      toggleFullscreen();
      revealBar();
    } else if (event.key === 'g' || event.key === 'G') {
      const nextForm = (simulation.sculptureForm + 1) % 6;
      applySculptureForm(nextForm);
      revealBar();
    } else if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      applyPaused(!simulation.paused);
      revealBar();
    }
  });

  window.__entropyDebug = () => ({
    ...simulation.getDebugStats(),
    audio: audio ? audio.getStateLabel() : 'n/a',
    barHidden: controlBar ? controlBar.classList.contains('is-hidden') : null,
  });
  window.__entropySetTheme = (themeId) => applyTheme(themeId);
  window.__entropySetPaused = (paused) => applyPaused(paused);
  window.__entropyToggleAudio = () => toggleAudio();
  window.__entropyToggleFullscreen = () => toggleFullscreen();
  window.__entropySetDefragMode = (mode) => simulation.setDefragMode(mode);
  window.__entropySetForm = (form) => applySculptureForm(form);
  window.__entropyTriggerFracture = (x, y) => simulation.triggerFractureAt(x, y);
  window.__entropyBrush = (x, y, dx, dy) => simulation.applyPointerBrush(x, y, dx, dy);
  window.__entropyHoldSingularity = (x, y, active) => simulation.setSingularityHold(x, y, active);

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Pętla Entropii: rejestracja Service Workera nie powiodła się:', err);
    });
  }

  syncPauseUi();
  syncAudioUi();
  syncFullscreenUi();
  syncThemeUi();
  scheduleHide();
  renderer.render(simulation.getState());
  updateDebugHud();
  window.requestAnimationFrame(loop);
})();
