# Pętla Entropii

Relaksacyjna aplikacja z gatunku kinetycznej sztuki generatywnej (`ORDER → FALL → REST → DEFRAG`), zaprojektowana do kontemplacji na laptopie i telefonie. Renderuje **1600 mikrokostek** na desktopie (`50×32`) lub **1512** w pionie na telefonie (`28×54`) w **WebGL2 Instancing** z własną fizyką granularną Zero-GC (`Int32Array`) i syntezą dźwięku **Web Audio API** — zero zewnętrznych zależności, zero bundlera, zero plików audio.

## Funkcje

- **4 hipnotyczne fazy:** `ORDER` (połyskująca mozaika 3D) → `FALL` (3 rotujące wzorce pękania + pęknięcie od miejsca kliknięcia) → `REST` (absolutny bezruch z żywym 32-pasmowym lustrem na podłodze, rozgarnianiem piasku i grawitacyjną osobliwością na przytrzymanie) → `DEFRAG` (5 rotujących choreografii bez przelotu ponad krawędzią: strumień falowy, `Surface-Peel`, fazowy skaner światła, Złota Spirala oraz fluidalny **Curl-Noise**).
- **6 morfujących rzeźb co cykl:** *Monolit* (`f0`), *Zaćmienie / Pierścień* (`f1`), *Spirala Fibonacciego* (`f2`), *Kryształowy Diament* (`f3`), *Węzeł Torusa / Wstęga Möbiusa 3D* (`f4`) oraz *Świątynny Łuk / Sakralna Mandala* (`f5`) — przełączane automatycznie przy każdym `DEFRAG` lub ręcznie klawiszem `G`.
- **3 galeryjne motywy (ciemnia muzealna + wzory proceduralne):** *Obsydian i Płynne Złoto* (`obsidian`), *Alabaster, Terakota i Kintsugi* (`ceramic`), *Szafir i Srebrna Zorza* (`aurora`).
- **Kinowa optyka WebGL2 (60 FPS):** **Thin-Film Interference** (mikro-irydescencja krawędzi i anizotropowe złoto), **Depth-of-Field (soft bokeh)** dla bliskich kryształów w osi `Z`, **FBO Quarter-Res Kawase Bloom**, **anamorphic horizontal glint**, **ACES Filmic Tone Mapping**, żywe lustro podłogi reagujące na lecące kryształy i iskry, soczewkowa **fala uderzeniowa** z mikro-dyspersją oraz ulepszone wolumetryczne światło galeryjne.
- **Interaktywny ogród zen:** ruch myszą nad `ORDER` wywołuje kinetyczną falę 3D fasetek z alikwotami mis tybetańskich; kliknięcie w `ORDER` rozbija taflę z wybuchającymi iskrami; przeciągnięcie w `REST`/`FALL` miękko rozgarnia kryształki; **przytrzymanie (hold > 240 ms)** w `REST`/`FALL` tworzy **grawitacyjną osobliwość**, wokół której wirują kryształy.
- **Generatywne audio Web Audio API (Brian Eno / Ryuichi Sakamoto):** startuje wyciszony; po włączeniu ewoluuje harmonię pada dla każdej z 6 rzeźb, gra aksamitne alikwoty mis tybetańskich / szklanej harfy pod kursorem w `ORDER`, głęboki rezonans dla osobliwości, szelest piasku i pogłos stereo `4.1 s`.
- **Mobilna magia i pamięć ustawień:** żyroskop (`DeviceOrientation`) steruje paralaksą kamery i reflektorem galeryjnym na telefonie (z obsługą zgody iOS), `Screen Wake Lock API` utrzymuje wybudzony ekran podczas kontemplacji, a `localStorage` zapamiętuje ostatni motyw i formę rzeźby (z pełnym poszanowaniem Autoplay Policy — dźwięk nadal startuje wyciszony).
- **Opcjonalny tryb Audio-Reactive (100% lokalnie):** przycisk mikrofonu lub skrót `R` aktywuje analizator `AnalyserNode` (`getUserMedia`, zero danych w sieć); wygładzone pasma bas / środek / góra subtelnie modulują oddech rzeźby 3D, żyły złota/kintsugi/zorzy, kaustykę bazaltu i mikro-pyłki.
- **Minimalny interfejs i PWA:** dyskretny pasek na dole chowa się po ~3 s bezruchu; aplikacja działa offline i można ją zainstalować na telefonie („Dodaj do ekranu głównego”).
- **Wydajność:** Zero-GC, 1 `drawArraysInstanced` dla wszystkich mikrokostek, lekki pass pyłków, adaptacyjny bezpiecznik DPR, fallback Canvas 2D, pauza na `visibilitychange`.

## Sterowanie

| Akcja | Przycisk / Klawisz |
| --- | --- |
| Pęknięcie z punktu dotyku | Kliknięcie / stuknięcie w `ORDER` |
| Rozgarnianie piasku | Przeciągnięcie myszą / palcem w `REST` lub `FALL` |
| Grawitacyjna osobliwość | Przytrzymanie (`> 240 ms`) w `REST` lub `FALL` |
| Pauza / Wznów | Ikona pauzy lub `Spacja` |
| Dźwięk Wł. / Wył. | Ikona głośnika lub `M` |
| Tryb Audio-Reactive (mikrofon) | Ikona mikrofonu lub `R` |
| Pełny ekran | Ikona pełnego ekranu lub `F` |
| Zmiana rzeźby (6 form 3D) | `G` (lub automatycznie co cykl) |
| Zmiana motywu | Kropki kolorów lub `1`, `2`, `3` |
| HUD diagnostyczny | Dopisz `?debug=1` do adresu URL |

## Wersja online (HTTPS PWA)

Gotowa instalacja PWA do otwarcia na telefonie lub komputerze:
`https://wypuchaty.github.io/petla-entropii/`

## Uruchomienie lokalne (1 kliknięciem)

1. Na Windows uruchom dwukrotnie [start.bat](./start.bat).
2. Przeglądarka otworzy się automatycznie pod adresem: `http://localhost:8765`
3. Aby otworzyć aplikację na **telefonie w tej samej sieci Wi-Fi**, wpisz w przeglądarce telefonu adres `http://<LOCAL_IP>:8765` wyświetlony w oknie `start.bat` (np. `http://192.168.x.x:8765`).

Alternatywnie z terminala:

```powershell
py -m http.server 8765 --bind 0.0.0.0
```
