# Minigames

Kleine Browser-Spiele für zwischendurch. Reines HTML/CSS/JavaScript, kein Build-Schritt,
keine Anmeldung. Gehostet über GitHub Pages:
https://ju574.github.io/Minigames/

## Spiele

| Spiel | Ordner | Stand |
| --- | --- | --- |
| Schiffe versenken | `schiffe-versenken/` | gegen Computer (Leicht / Normal / Schwer), zu zweit an einem Handy, online; Power-ups |

## Aufbau

- `index.html` – Startseite mit allen Spielen (neue Spiele dort als Karte eintragen)
- `assets/base.css` – gemeinsames Design (dunkel, Anthrazit, Weinrot-Akzent)
- `assets/icon.svg` – Favicon
- Jedes Spiel in einem eigenen Ordner mit eigener `index.html`

## Hinweise für die Weiterarbeit

- Muss auf Android-Handys gut laufen: Touch statt Hover, Felder groß genug, kein horizontales Scrollen.
- Gespeichert wird nur lokal im Browser (`localStorage`, Präfix `minigames.<spiel>.`),
  z. B. Einstellungen und Bilanz.
- Lokal testen: im Projektordner `python -m http.server 8080` und http://localhost:8080 öffnen.
- Nach Änderungen an CSS/JS die Versionsnummer `?v=…` in der `index.html` des Spiels erhöhen,
  sonst laden Handys eventuell noch die alte Datei aus dem Zwischenspeicher.

### Schiffe versenken – Dateien

- `engine.js` – Spielregeln, Power-ups, Kisten, Computergegner (ohne Bildschirmlogik)
- `net.js` – Online-Verbindung (Supabase-Echtzeitkanäle, nur Broadcast + Presence, keine Datenbank)
- `game.js` – Bildschirm, Modi, Spielablauf, 2D-Darstellung und -Animationen
- `view3d.js` – 3D-Darstellung (Three.js r128 vom CDN, mit Integritäts-Prüfung): Meer-Shader,
  Schiffsmodelle aus Grundformen, Feuer/Rauch/Explosionen, Antippen per Raycast.
  Zeichnet nur; Eingaben gehen an dieselben Funktionen wie im 2D-Feld.
- `style.css` – Aussehen

### Schiffe versenken – 3D

- Standard ist 3D; in den Einstellungen abschaltbar. Ohne WebGL oder wenn die Bibliothek nicht lädt
  (z. B. offline), läuft automatisch die 2D-Ansicht.
- Jedes Spielfeld hat eine eigene 3D-Fläche; gezeichnet wird nur, solange sie sichtbar ist.
- Waagerecht wischen dreht die Kamera, senkrecht wischen scrollt die Seite.
- Die Wellenformel steht einmal in `WAVES` und wird für Shader und schaukelnde Schiffe genutzt.

### Schiffe versenken – Regeln

- Feld 10×10, Flotte: Schlachtschiff (5), Kreuzer (4), Fregatte (3), Zerstörer (3), U-Boot (2).
- Schiffe dürfen sich nicht berühren, auch nicht über Eck. Rund um ein versenktes Schiff
  wird automatisch Wasser markiert.
- Einstellbar: nach einem Treffer nochmal schießen (Standard: an).
- Computer: *Leicht* zufällig, *Normal* Suchen + gezieltes Nachsetzen,
  *Schwer* Wahrscheinlichkeitskarte über alle möglichen Schiffslagen. Er nutzt Power-ups auch.

### Power-ups

- In jedem Meer liegen 5 versteckte Kisten (nur auf Wasser, das kein Schiff berührt).
  Wer eine trifft, bekommt ein zufälliges Power-up.
- *Sonar*: zählt unbeschädigte Schiffsteile im 3×3-Gebiet, kostet keinen Zug.
- *Torpedo*: läuft vom näheren Rand eine Reihe/Spalte entlang bis zum ersten unbeschädigten Schiffsteil.
- *Streufeuer*: 5 Felder in Kreuzform.
- *Reparatur*: ein Treffer an einem eigenen, noch schwimmenden Schiff wird rückgängig gemacht.
- Torpedo, Streufeuer und Reparatur ersetzen den Schuss; danach ist der Gegner dran.

### Online-Modus

- Ein Spieler erstellt ein Spiel (5-stelliger Code bzw. Einladungslink `?spiel=CODE`), der andere tritt bei.
- Jeder behält seine Flotte auf dem eigenen Handy und beantwortet Schüsse selbst.
  Vor Spielbeginn wird nur ein Fingerabdruck (SHA-256) der Flotte verschickt, am Ende die Flotte;
  so lässt sich prüfen, ob fair geantwortet wurde.
- Server: Supabase-Projekt, nur Realtime (Broadcast + Presence), keine Tabellen. URL und
  öffentlicher Publishable-Key stehen in `net.js` (`ONLINE.url`, `ONLINE.key`); leer = Online-Modus aus.
- Der Server gibt die Felder einer Nachricht in anderer Reihenfolge weiter – der Flotten-Fingerabdruck
  wird deshalb über einen festen Text berechnet (`fleetText` in `engine.js`).

### Grafik

- Wasser: Lichtnetz-Textur wird beim Laden einmal per Canvas berechnet (nahtlos kachelbar)
  und danach nur per CSS-Transform verschoben – keine Bilddateien, schont den Akku.
- Schiffe sind SVG-Modelle (`SHIP_ART` in `game.js`), Effekte sind reine CSS-Animationen.
- Bei „Bewegung reduzieren“ im System werden die Animationen abgeschaltet.
