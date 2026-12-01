# Minigames

Kleine Browser-Spiele für zwischendurch. Reines HTML/CSS/JavaScript, kein Build-Schritt,
keine Anmeldung, keine externen Dienste. Gehostet über GitHub Pages:
https://ju574.github.io/Minigames/

## Spiele

| Spiel | Ordner | Stand |
| --- | --- | --- |
| Schiffe versenken | `schiffe-versenken/` | spielbar gegen den Computer (Leicht / Normal / Schwer) |

## Aufbau

- `index.html` – Startseite mit allen Spielen (neue Spiele dort als Karte eintragen)
- `assets/base.css` – gemeinsames Design (dunkel, Anthrazit, Weinrot-Akzent)
- `assets/icon.svg` – Favicon
- Jedes Spiel in einem eigenen Ordner mit `index.html`, `style.css`, `game.js`

## Hinweise für die Weiterarbeit

- Muss auf Android-Handys gut laufen: Touch statt Hover, Felder groß genug, kein horizontales Scrollen.
- Gespeichert wird nur lokal im Browser (`localStorage`, Präfix `minigames.<spiel>.`),
  z. B. Einstellungen und Bilanz.
- Lokal testen: im Projektordner `python -m http.server 8080` und http://localhost:8080 öffnen.

### Schiffe versenken – Regeln im Spiel

- Feld 10×10, Flotte: Schlachtschiff (5), Kreuzer (4), Fregatte (3), Zerstörer (3), U-Boot (2).
- Schiffe dürfen sich nicht berühren, auch nicht über Eck. Rund um ein versenktes Schiff
  wird automatisch Wasser markiert.
- Einstellbar: nach einem Treffer nochmal schießen (Standard: an).
- Computer: *Leicht* zufällig, *Normal* Suchen + gezieltes Nachsetzen,
  *Schwer* Wahrscheinlichkeitskarte über alle möglichen Schiffslagen.

### Schiffe versenken – Grafik

- Wasser: Lichtnetz-Textur wird beim Laden einmal per Canvas berechnet (nahtlos kachelbar)
  und danach nur per CSS-Transform verschoben – keine Bilddateien, schont den Akku.
- Schiffe sind SVG-Modelle (`SHIP_ART` in `game.js`), Effekte (Explosion, Fontäne, Rauch,
  Blasen, Radar) sind reine CSS-Animationen.
- Bei „Bewegung reduzieren“ im System werden die Animationen abgeschaltet.
