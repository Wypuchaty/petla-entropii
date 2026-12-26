# Pętla Entropii

Relaksacyjna aplikacja z gatunku kinetycznej sztuki generatywnej (`ORDER → FALL → REST → DEFRAG`), zaprojektowana do kontemplacji na laptopie i telefonie. Renderuje **1600 mikrokostek** na desktopie (`50×32`) lub **1512** w pionie na telefonie (`28×54`) w **WebGL2 Instancing** z własną fizyką granularną Zero-GC (`Int32Array`) i syntezą dźwięku **Web Audio API** — zero zewnętrznych zależności, zero bundlera, zero plików audio.

## Funkcje

- **4 hipnotyczne fazy:** `ORDER` (połyskująca mozaika 2D) → `FALL` (3 rotujące wzorce pękania i lawina piasku) → `REST` (absolutny bezruch z kolorową łuną na podłodze) → `DEFRAG` (3 rotujące choreografie układania bez przelotu ponad krawędzią: falujący strumień od lewego górnego rogu, `Surface-Peel` od wierzchu kopca, oraz fazowy skaner światła).
- **3 motywy:** *Obsydian i Ciepły Metal* (`obsidian`), *Japońska Ceramika i Lakier* (`ceramic`), *Mleczne Szkło i Zorza* (`aurora`).
- **Dźwięk Web Audio API:** startuje wyciszony (zgodny z Autoplay Policy); po włączeniu generuje miękki szum lawiny i krystaliczne dźwięki pentatoniczne z syntetycznym pogłosem.
- **Minimalny interfejs:** dyskretny pasek na dole ekranu automatycznie chowa się po ~3 s bezruchu myszy lub dotyku.
- **Wydajność:** Zero-GC, 1 `drawArraysInstanced` dla wszystkich mikrokostek, adaptacyjny bezpiecznik DPR, fallback Canvas 2D, pauza na `visibilitychange`.

## Sterowanie

| Akcja | Przycisk / Klawisz |
| --- | --- |
| Pauza / Wznów | Ikona pauzy lub `Spacja` |
| Dźwięk Wł. / Wył. | Ikona głośnika lub `M` |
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
