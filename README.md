# Pętla Entropii

Relaksacyjna aplikacja z gatunku kinetycznej sztuki generatywnej (`ORDER → FALL → REST → DEFRAG`), zaprojektowana do kontemplacji na laptopie i telefonie. Renderuje **1600 mikrokostek** na desktopie (`50×32`) lub **1512** w pionie na telefonie (`28×54`) w **WebGL2 Instancing** z własną fizyką granularną Zero-GC (`Int32Array`) i syntezą dźwięku **Web Audio API** — zero zewnętrznych zależności, zero bundlera, zero plików audio.

## Funkcje

- **4 hipnotyczne fazy:** `ORDER` (połyskująca mozaika 2D) → `FALL` (3 rotujące wzorce pękania + pęknięcie od miejsca kliknięcia) → `REST` (absolutny bezruch z 32-pasmowym odbiciem na podłodze i opcjonalnym rozgarnianiem piasku) → `DEFRAG` (4 rotujące choreografie bez przelotu ponad krawędzią: strumień falowy, `Surface-Peel`, fazowy skaner światła oraz Złota Spirala / Fala Harmoniczna).
- **4 morfujące rzeźby co cykl:** *Monolit* (`f0`), *Zaćmienie / Pierścień* (`f1`), *Spirala Fibonacciego* (`f2`) oraz *Kryształowy Diament* (`f3`) — przełączane automatycznie przy każdym `DEFRAG` lub ręcznie klawiszem `G`.
- **3 galeryjne motywy (wzory proceduralne):** *Obsydian i Płynne Złoto* (`obsidian` — żywy nurt złota na czarnym obsydianie), *Alabaster, Terakota i Kintsugi* (`ceramic` — fale zen przecięte złotymi szwami), *Szafir i Srebrna Zorza* (`aurora` — wielowarstwowe kurtyny polarne z platynowymi włóknami).
- **Kinowa optyka WebGL2 (60 FPS):** projekcja perspektywiczna osi `Z` z paralaksą, fasetowane kryształy 3D (dwuświatłowy Blinn-Phong + ruchomy reflektor pod kursorem), **FBO Quarter-Res Kawase Bloom**, **ACES Filmic Tone Mapping**, soczewkowa **fala uderzeniowa** z mikro-dyspersją, wolumetryczne światło, kaustyka w bazaltowej podłodze, smugi lotu i Zero-GC mikro-iskry.
- **Interaktywny ogród zen:** ruch myszą nad `ORDER` wywołuje kinetyczną falę 3D fasetek; kliknięcie w `ORDER` rozbija taflę z wybuchającymi iskrami od punktu dotyku; przeciągnięcie myszą/palcem po kopcu w `REST`/`FALL` miękko rozgarnia kryształki (bez naruszania bezruchu `restΔ === 0px`, gdy nikt nie dotyka ekranu).
- **Dźwięk Web Audio API:** startuje wyciszony (zgodny z Autoplay Policy); po włączeniu generuje ciepły ambient pad oddychający z cyklem faz, szelest rozgarnianego piasku, szum lawiny i krystaliczne dźwięki pentatoniczne z syntetycznym pogłosem.
- **Minimalny interfejs i PWA:** dyskretny pasek na dole chowa się po ~3 s bezruchu; aplikacja działa offline i można ją zainstalować na telefonie („Dodaj do ekranu głównego”).
- **Wydajność:** Zero-GC, 1 `drawArraysInstanced` dla wszystkich mikrokostek, lekki pass pyłków, adaptacyjny bezpiecznik DPR, fallback Canvas 2D, pauza na `visibilitychange`.

## Sterowanie

| Akcja | Przycisk / Klawisz |
| --- | --- |
| Pęknięcie z punktu dotyku | Kliknięcie / stuknięcie w `ORDER` |
| Rozgarnianie piasku | Przeciągnięcie myszą / palcem w `REST` lub `FALL` |
| Pauza / Wznów | Ikona pauzy lub `Spacja` |
| Dźwięk Wł. / Wył. | Ikona głośnika lub `M` |
| Pełny ekran | Ikona pełnego ekranu lub `F` |
| Zmiana rzeźby (Monolit / Zaćmienie / Spirala / Diament) | `G` (lub automatycznie co cykl) |
| Zmiana motywu | Kropki kolorów lub `1`, `2`, `3` |
| HUD diagnostyczny | Dopisz `?debug=1` do adresu URL |

## Uruchomienie (1 kliknięciem)

1. Na Windows uruchom dwukrotnie [start.bat](./start.bat).
2. Przeglądarka otworzy się automatycznie pod adresem: `http://localhost:8765`
3. Aby otworzyć aplikację na **telefonie w tej samej sieci Wi-Fi**, wpisz w przeglądarce telefonu adres `http://<LOCAL_IP>:8765` wyświetlony w oknie `start.bat` (np. `http://192.168.x.x:8765`).

Alternatywnie z terminala:

```powershell
py -m http.server 8765 --bind 0.0.0.0
```
