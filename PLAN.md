# Plan projektu: petla-entropii

- **Data utworzenia:** 2026-12-26
- **Status:** Gotowe (Faza 0–7 ukończone, live HTTPS PWA)
- **Cel:** Relaksacyjna aplikacja wyświetlająca hipnotyczną pętlę 4 faz (`ORDER → FALL → REST → DEFRAG`) jako **Kryształowy Piasek / Mikro-defragmentator** (1600 mikrokostek na desktopie / 1512 w pionie na telefonie) renderowany w **WebGL2 Instancing** (z automatycznym fallbackiem na Canvas 2D), własną fizyką granularną Zero-GC i 100% syntezą **Web Audio API**.

## Architektura (3 warstwy, zero zewnętrznych zależności)

1. `src/simulation.js` — stan, maszyna faz, responsywna orientacja siatki (`50×32` desktop / `28×54` telefon), fizyka granularna O(N) Zero-GC (`Int32Array` spatial hash), 3 wzorce pękania `FALL` i 3 rotujące choreografie `DEFRAG` (falujący strumień od lewego górnego rogu, `Surface-Peel` od wierzchu kopca, fazowy skaner światła) z matematyczną blokadą przelotu ponad górną krawędzią mozaiki (`maxDefragOvershootPx === 0`).
2. `src/renderer.js` — silnik **WebGL2 Instancing** (`drawArraysInstanced` — wszystkie mikrokostki w 1 wywołaniu GPU z SDF antyaliasingiem, fazami 2.5D, materiałami `metal`/`ceramic`/`glass`, 16-pasmową łuną na podłodze i miękką wiązką skanera światła) + adaptacyjny bezpiecznik DPR + fallback Canvas 2D.
3. `src/audio.js` — 100% synteza Web Audio API (miękki szum/stukot lawiny ziaren + krystaliczne dźwięki pentatoniczne z syntetycznym pogłosem 2 s i kompresorem przeciw clippingowi, leniwe tworzenie `AudioContext`, fade-in/out).

Dodatkowo:
- `src/themes.js` — 3 motywy (`obsidian`, `ceramic`, `aurora`) wraz z kolorami skanera i skalami pentatonicznymi dla audio.
- `src/main.js`, `index.html`, `styles.css` — pętla `requestAnimationFrame` (`dt <= 0.05 s`, `visibilitychange`, `ResizeObserver`), minimalny kinowy pasek sterowania auto-ukrywany po ~3 s bezruchu, skróty `Spacja`/`M`/`1`/`2`/`3` oraz opcjonalny HUD diagnostyczny `?debug=1`.
- `start.bat` — 1-klikowe uruchomienie na Windows z podglądem adresu LAN dla telefonu.

## Kroki

### Faza 0 — Fundament WebGL2 + Fizyka Zero-GC
- [x] Założyć projekt w `C:\projekty\aktywne\petla-entropii`.
- [x] Zbudować silnik na 1600 mikrokostek (`50×32` desktop) / 1512 (`28×54` telefon), fizykę granularną Zero-GC (`Int32Array`) i WebGL2 Instancing z szeroką niecką kopca.
- [x] Zweryfikować w przeglądarce (`?debug=1`) na desktopie (`1280×720`) i w pionie (`390×844`): 0 błędów, `webgl2`, `60 FPS`, `restΔ 0px`, `over 0px`.

### Faza 1 — Finalny produkt (Choreografia, Audio, UI)
- [x] Dopieścić 3 wzorce `FALL` i 3 rotujące choreografie `DEFRAG` (strumień falowy, `Surface-Peel`, fazowy skaner światła) z blokadą `overshoot === 0`.
- [x] Dodać `src/audio.js` (syntetyczny szum piasku, pentatonika z pogłosem, akord domknięcia, Autoplay Policy).
- [x] Dodać minimalny, auto-ukrywany po 3 s pasek sterowania (**Pauza/Wznów**, **Dźwięk Wł./Wył.**, **3 motywy**).
- [x] Przeprowadzić 2 rundy audytu wizualnego i funkcjonalnego w przeglądarce (desktop `1280×720` przez >3 cykle oraz telefon `390×844`).
- [x] Dodać `start.bat`, zaktualizować `README.md` i zrobić czysty commit w Git.

### Faza 2 — „Pure Visual & Sensory WOW” (Optyka, Interaktywny Ogród Zen, Ambient, PWA)
- [x] Dodać Dynamic Specular (anizotropowy metal `obsidian`, szkliwo raku + złote *kintsugi* `ceramic`, refrakcja dyspersyjna `aurora`), pseudo-AO w głębi kopca, miękkie cienie kontaktowe i jednoprzebiegowy soft bloom w `TILE_FS`.
- [x] Dodać lekki pass mikro-pyłków światła (`DUST_VS`/`DUST_FS`) reagujących na energię sceny oraz dwuwarstwowe, 32-pasmowe odbicie na podłodze z wygaszeniem na brzegach i świetlistą linią horyzontu.
- [x] Dodać interakcję dotykową: pęknięcie od miejsca kliknięcia w `ORDER` oraz miękkie rozgarnianie piasku w `REST`/`FALL` (Zero-GC, wydłużanie `REST` w trakcie gestu, zachowane `restΔ === 0px` bez dotyku).
- [x] Dodać 4. tryb `DEFRAG` — Złotą Spiralę / Falę Harmoniczną (`over === 0px`) oraz falę rezonansu/*kintsugi* przy domknięciu ostatniej kostki.
- [x] Rozbudować `src/audio.js` o ciepły ambient pad oddychający z cyklem faz oraz aksamitny szelest kryształowego piasku.
- [x] Dodać PWA (`manifest.json`, `sw.js`, `icons/icon.svg`, `icon-192.png`, `icon-512.png`) oraz przycisk **Pełny ekran (`F`)**.
- [x] Zweryfikować wizualnie i funkcjonalnie w przeglądarce (`1280×720` + `390×844`): 0 błędów, `60 FPS`, `webgl2`, `restΔ 0px`, `over 0px`, `manifest.json` i `sw.js` 200 OK.

### Faza 3 — „MONOLIT & ALCHEMIA ŚWIATŁA” (Galeria Sztuki, 3D Fasetki, FBO Bloom, ACES)
- [x] Zastąpić tęczowe gradienty 4-narożnikowe dojrzałymi paletami rzeźbiarskimi z generatora wzorów (`goldVeins` — **Obsydian i Płynne Złoto**, `zenWaves` — **Alabaster, Terakota i Kintsugi**, `polarSilk` — **Szafir i Srebrna Zorza**).
- [x] Wdrożyć fasetowane kryształy 3D (`TILE_VS`/`TILE_FS`: 4-ścienny szlif, skrócenie perspektywiczne przy `tiltX`/`tiltY`, dwuświatłowy Blinn-Phong + Fresnel rim, metaliczny połysk żył `accentMask`).
- [x] Zbudować prawdziwy post-processing WebGL2 (`sceneFbo` + quarter-res ping-pong Kawase Bloom + ACES Filmic Tone Mapping + film grain + winieta) w `60 FPS`.
- [x] Dodać addytywne smugi lotu, Zero-GC ring buffer mikro-iskier (`MAX_SPARKS = 180`), wolumetryczne światło galeryjne, kaustykę w bazaltowej podłodze i kinetyczną falę 3D pod kursorem w `ORDER`.
- [x] Zweryfikować i iterować na zrzutach ekranu (`1280×720` + `390×844`): naprawiono odwrócony `smoothstep()` w JS i wyważono Kawase Bloom — `60 FPS`, `webgl2 dpr=1.5`, `restΔ 0px`, `over 0px`, `0` błędów.

### Faza 4 — „ŻYWA RZEŹBA 3D & MORFING FORM”
- [x] Dodać 4 morfujące rzeźby co cykl (`_assignSculptureTargets`: **Monolit**, **Zaćmienie / Pierścień**, **Spirala Fibonacciego**, **Kryształowy Diament**) oraz skrót `G` do ich przełączania.
- [x] Dodać prawdziwą głębię `Z` z projekcją perspektywiczną i paralaksą kamery (`TILE_VS`), żywym reliefem w `ORDER` oraz 3D łukami w `FALL`/`DEFRAG`.
- [x] Dodać ruchomy reflektor galeryjny śledzący kursor, soczewkową falę uderzeniową z mikro-dyspersją w `COMPOSITE_FS`, oddychający nurt w złotych żyłach oraz wielowarstwowe kurtyny zorzy (`polarSilk`).
- [x] Dopasować architektoniczną ramę w `BG_FS` do kształtu rzeźby (prostokąt / okrąg / romb) i przełączyć `sw.js` na strategię *network-first* (zawsze świeży kod online + pełne offline PWA).
- [x] Zweryfikować wszystkie 4 rzeźby, falę uderzeniową i `DEFRAG` 3D na desktopie (`1280×720`) i telefonie (`390×844`): 0 błędów w konsoli, `restΔ 0px`, `over 0px`, `60 FPS`.

### Faza 5 — „BIENNALE / TEAMLAB / REFIK ANADOL MASTERPIECE” (Thin-Film, 6 rzeźb, Curl-Noise, Osobliwość, Eno/Sakamoto)
- [x] `art-director`: opracowano **Manifest Estetyczny** (doktryna ciemni muzealnej, thin-film bez kiczu/neonu, przestrzeń negatywna, curl-noise i harmonika Eno/Sakamoto).
- [x] `shader-alchemist` (`src/renderer.js`, `src/themes.js`): wdrożono aproksymację **Thin-Film Interference** (Airy/cosine), anizotropowe 24k złoto / szkliwo raku + *kintsugi* / dyspersję polarną, **anamorphic horizontal glint**, **near-camera DoF bokeh**, żywe lustro podłogi reagujące na lecące kryształy i iskry, dynamiczną kaustykę oraz 6 ram architektonicznych + halo osobliwości (`uSingularity`).
- [x] `sculpture-choreographer` (`src/simulation.js`, `src/main.js`): rozszerzono kolekcję do **6 monumentalnych rzeźb 3D** (dodano *Węzeł Torusa / Wstęgę Möbiusa 3D* oraz *Świątynny Łuk / Sakralną Mandalę*), dodano płynną choreografię **Curl-Noise w `DEFRAG` (`m4`, `% 5`)** z twardą blokadą `overshoot === 0`, oraz **Grawitacyjną Osobliwość (Long-Press > 240 ms)** w `REST`/`FALL`.
- [x] `sound-architect` (`src/audio.js`): przekształcono syntezę Web Audio API w generatywną instalację **Eno / Sakamoto** (voicing pada powiązany z 6 formami, alikwoty mis tybetańskich / szklanej harfy przy fali 3D w `ORDER`, głęboki rezonans dla osobliwości, pogłos stereo 4.1 s).
- [x] `visual-critic` + `sw.js` (`petla-entropii-v5.0`): przeprowadzono pełny audyt wizualny i techniczny na `1280×720` i `390×844` — werdykt **APPROVED** (`webgl2`, `restΔ 0px`, `over 0px`, 0 błędów w konsoli, `sw.js` i `manifest.json` 200 OK, nienaruszone UI).

### Faza 6 — „MOBILE MAGIC, AUDIO-REACTIVE & LIVE HTTPS PWA”
- [x] Szybkie szlify po audycie Fazy 5: podniesiony górny margines formy `f0` (Monolit) na mobile `390×844` (`src/simulation.js`) oraz zamiana przestarzałego `apple-mobile-web-app-capable` na `mobile-web-app-capable` w `index.html`.
- [x] Mobilna magia: żyroskop `DeviceOrientation` (z kalibracją kąta trzymania, wygładzaniem i zgodą iOS `requestPermission()`), `Screen Wake Lock API` (zwalniany na pauzie / `visibilitychange` i odnawiany po powrocie) oraz pamięć ustawień `localStorage` (motyw + ostatnia forma rzeźby; audio nadal startuje wyciszone).
- [x] Opcjonalny tryb **Audio-Reactive** (`EntropyAudioReactive` w `src/audio.js`, 100% lokalnie przez `AnalyserNode`, bez połączenia z wyjściem audio): wygładzone pasma bas / środek / góra modulują oddech rzeźby 3D, żyły złota/kintsugi/zorzy, kaustykę bazaltu, wolumetryczną poświatę i mikro-pyłki; przycisk mikrofonu `#btn-reactive` w `#control-bar` + skrót `R`.
- [x] Naprawa zapisu `this.sculptureForm` w `_initWorld()` (przygotowanie `nextForm` dla przyszłego `DEFRAG` nie nadpisuje już aktualnie wyświetlanej formy startowej).
- [x] Podbicie cache w `sw.js` do `petla-entropii-v6.0` z poprawnym cachowaniem subpathów dla GitHub Pages (`/petla-entropii/`).
- [x] Weryfikacja w przeglądarce (`1280×720` + `390×844`): `0` błędów, `webgl2`, `restΔ 0px`, `over 0px`, `mic=on`, `wl=on`, poprawny margines `f0` na mobile.
- [x] Publikacja online jako HTTPS PWA na GitHub Pages: `https://wypuchaty.github.io/petla-entropii/`.

### Faza 7 — Pełnoekranowy Monolit (usunięcie pozostałych kształtów)
- [x] Dynamiczny układ siatki wypełniający cały ekran (`~1350` kostek w pionie / `~1550` w poziomie) z ciasnymi marginesami, zmiennoprzecinkowym `blockSize` (bez `Math.floor`), `cellSize = blockSize * 1.05` i `minDist = blockSize * 0.84`.
- [x] Całkowite usunięcie kształtów 1–5 (`Zaćmienie`, `Spirala`, `Diament`, `Möbius/Torus`, `Mandala`) z `src/simulation.js`, `src/renderer.js` (`uFormType`), `src/main.js` (skrót `G`, `localStorage`), `src/audio.js` (`SCULPTURE_VOICINGS[1..5]`) i `README.md`.
- [x] Podbicie cache `sw.js` do `petla-entropii-v7.0`.
- [x] Weryfikacja wizualna w przeglądarce (`390×844` + `1280×720`) oraz publikacja na GitHub Pages.

## Decyzje

- **2026-12-26:** Wybrano **Kierunek 3 — Kryształowy Piasek / Mikro-defragmentator**.
- **2026-12-26:** WebGL2 Instancing (1 draw call dla 1512–1600 kostek) + Zero-GC `Int32Array` spatial hash + adaptacyjny bezpiecznik DPR.
- **2026-12-26:** Wprowadzono 3 rotujące choreografie `DEFRAG` (tryb 0: falujący strumień od lewego górnego rogu, tryb 1: `Surface-Peel` od powierzchni kopca, tryb 2: fazowy skaner światła z wiązką w shaderze tła) oraz twarde ograniczenie `ctrlY` w krzywych Béziera (`overshoot === 0px`).
- **2026-12-26 (Faza 4):** Morfowanie między 4 formami rzeźbiarskimi co cykl (`Monolit`, `Zaćmienie`, `Spirala Fibonacciego`, `Diament`), projekcja perspektywiczna osi `Z` z paralaksą, ruchome światło galeryjne, soczewkowa fala uderzeniowa w `COMPOSITE_FS` oraz `sw.js` w trybie *network-first*.
- **2026-12-26 (Faza 5):** Zespół swarm (`art-director`, `shader-alchemist`, `sculpture-choreographer`, `sound-architect`, `visual-critic`) wdrożył optykę cienkowarstwową, anamorphic glint, DoF bokeh, 6 rzeźb (`% 6`), bezdywergencyjny curl-noise `DEFRAG` (`m4`, `% 5`), grawitacyjną osobliwość (hold) i generatywne audio Eno/Sakamoto (`petla-entropii-v5.0`).
- **2026-12-26 (Faza 6):** Wdrożono żyroskop `DeviceOrientation`, `Screen Wake Lock API`, pamięć ustawień `localStorage` (motyw + forma, dźwięk zawsze startuje wyciszony), 100% lokalny tryb Audio-Reactive (`R` + `#btn-reactive`), szlify mobile (`f0`) i `mobile-web-app-capable`, `sw.js` `petla-entropii-v6.0` z obsługą subpathu oraz publikację HTTPS PWA na GitHub Pages.
