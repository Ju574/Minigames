# Minigames

Kleine Browser-Spiele für zwischendurch. Reines HTML/CSS/JavaScript, kein Build-Schritt,
keine Anmeldung. Gehostet über GitHub Pages:
https://ju574.github.io/Minigames/

## Spiele

| Spiel | Ordner | Stand |
| --- | --- | --- |
| Schiffe versenken | `schiffe-versenken/` | gegen Computer (Leicht / Normal / Schwer), zu zweit an einem Handy, online; Power-ups |
| Fünf in einer Reihe | `fuenf-in-einer-reihe/` | 15×15, gegen Computer (Leicht/Normal/Schwer), an einem Handy, online |
| Ultimate Tic-Tac-Toe | `ultimate-tic-tac-toe/` | gegen Computer (Monte-Carlo-Suche, 3 Stufen), an einem Handy, online |
| Sternhalma | `sternhalma/` | 2, 3, 4 oder 6 Spieler; gegen Computer, an einem Handy (Plätze wahlweise Computer), online (freie Plätze spielt der Computer) |
| Schwimmen (31) | `schwimmen/` | 2–6 Spieler, gegen Computer (3 Stufen) oder online; nicht an einem Handy (verdeckte Karten) |
| Handelsherren | `handelsherren/` | Würfel- und Handelsspiel im Mittelalter, 2–6 Spieler; gegen Computer, an einem Handy, online; Dauer 15/30 Runden oder bis zur Pleite |

## Aufbau

- `index.html` – Startseite mit allen Spielen (neue Spiele dort als Karte eintragen)
- `assets/base.css` – gemeinsames Design (dunkel, Anthrazit, Weinrot-Akzent)
- `assets/icon.svg` – Favicon
- Jedes Spiel in einem eigenen Ordner mit eigener `index.html`

## Gemeinsames Gerüst für neue Spiele (`assets/`)

- `shell.js` / `shell.css` – Menü (Computer / an einem Handy / online), Spieleranzahl, Computerstärke,
  Namen, Online-Lobby mit Code und Link, Zugleiste, Statuszeile, Spielende, „Nochmal“/Revanche.
  Ein Spiel liefert nur `engine` (init, valid, apply, result, ai, optional mask) und `view` (mount, render).
  Optional: `describe`, `hint`, `waitText` (Statuszeile), `playerInfo` (Zusatz in der Zugleiste),
  `settings` (zusätzliche Auswahl im Menü, z. B. Spieldauer – landet als `opts[id]` in `engine.init(n, opts)`).
  Mit `fillAi: true` darf online mit weniger Leuten gestartet werden (freie Plätze spielt der Computer des
  Gastgebers) und an einem Handy kann jeder Platz auf „Computer“ gestellt werden.
- `online.js` – Online-Raum: Der Gastgeber führt das Spiel, Gäste schicken Züge, der Gastgeber verteilt
  den Stand (alle 4 s wiederholt, verlorene Nachrichten heilen so). Verlässt bei 3+ Spielern jemand
  das Spiel, übernimmt der Computer den Platz. Kanalname `mg-<spiel>-<code>`.
- Verdeckte Infos (`engine.mask`, z. B. Handkarten): Alle Nachrichten erreichen jeden im Kanal. Deshalb erzeugt jeder
  Browser ein Schlüsselpaar (ECDH P-256, WebCrypto); die Verbindungs-ID ist der Fingerabdruck des öffentlichen Schlüssels.
  Der Gastgeber schickt jedem Platz seinen Stand AES-GCM-verschlüsselt, Gäste schicken ihre Züge ebenso verschlüsselt
  (beweist, von welchem Platz der Zug kommt). Runde/Nummer/Platz sind mitgeprüft, alte Nachrichten lassen sich nicht
  wieder einspielen. Grenze: Der Gastgeber führt das Spiel und kennt technisch alle Karten.
- Schiffe versenken nutzt dieses Gerüst (noch) nicht, sondern seinen eigenen Code.

### Schwimmen – Regeln im Spiel

- 32 Karten (7 bis Ass), Ass 11, Bilder/10 je 10. Wert = beste Summe einer Farbe, Drilling 30½, drei Asse = Feuer (33).
- Zug: eine Karte tauschen, alle drei tauschen, schieben (schieben alle hintereinander → neue Tischkarten) oder klopfen
  (danach hat jeder andere noch einen Zug). 31 oder Feuer beenden die Runde sofort; bei Feuer verlieren alle anderen.
- Niedrigster Wert verliert ein Leben (Gleichstand: alle). 3 Leben, dann „schwimmt“ man, danach raus. Neuer Geber teilt aus.
- Computer sieht nur eigene Karten und den Tisch. *Leicht* tauscht zufällig, *Normal* klopft ab 28, *Schwer* ab 24.
  Viel Glück im Spiel – Schwer gewinnt gegen Normal nur knapp öfter.
- Gegen den Computer: Wer ausscheidet, sieht direkt das Ergebnis („Ausgeschieden“).

### Handelsherren – Regeln im Spiel

- Eigenes Spiel (eigener Name, eigenes Brett, eigene Orte und Botenbriefe) mit dem bekannten Prinzip: würfeln, kaufen, Miete, bauen.
- Rundkurs mit 32 Feldern (9×9-Raster, Start oben links, im Uhrzeigersinn): 18 Städte in 7 Farbgruppen (2 oder 3 Städte),
  4 Handelswege, 2 Betriebe, 3 Botenbriefe, Zehnt, 4 Ecken (Stadttor, Kerker, Jahrmarkt, Stadtwache).
- Start 1.200 T, am Stadttor 150 T. Miete einzeln 8 % des Preises, ganze Gruppe ×2, 1–3 Häuser ×5/×14/×30, Burg ×45.
  Handelswege 25/50/100/200 T, Betriebe Augen ×4 bzw. ×10. Bauen nur mit ganzer Gruppe, gleichmäßig, nichts verpfändet.
- Verpfänden bringt den halben Preis, Einlösen kostet 10 % mehr. Fehlt Geld, wird automatisch flüssig gemacht
  (erst lose Felder verpfänden, dann Gebäude verkaufen, dann den Rest); reicht es nicht → pleite, alles an den Gläubiger.
- Handeln: Felder + Taler anbieten, der andere ist kurz „am Zug“ und nimmt an oder lehnt ab (max. 3 Angebote pro Zug).
- Dauer im Menü: 15 oder 30 Runden (dann gewinnt das größte Vermögen) oder bis zur Pleite.
- Computer: kauft mit Rücklage, baut gleichmäßig, bewertet Handel nach „ganze Gruppen zählen viel“ und rechnet den Vorteil
  des anderen dagegen. *Schwer* verpfändet auch, um eine Gruppe zu vervollständigen, und hält mehr Rücklage gegen hohe Mieten.

### Sternhalma – Regeln im Spiel

- Sternbrett mit 121 Löchern (axiale Sechseck-Koordinaten), je Spieler 10 Figuren.
- Startspitzen: 2 Spieler gegenüber, 3 Spieler jede zweite Spitze, 4 Spieler zwei Paare, 6 alle.
- Gegen Blockieren: Ziel zählt als voll, wenn alle 10 Löcher besetzt sind und mindestens 7 eigene Figuren darin stehen.
- Notbremse nach 160 Zügen pro Spieler: Es gewinnt, wer die meisten Figuren im Ziel hat.
- Online steht die eigene Startspitze immer unten (Brett wird gedreht).
- Computer: bewertet Fortschritt Richtung Ziel, bestraft Nachzügler; *Schwer* denkt den eigenen Folgezug mit.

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

### Bedienung

- Zugleiste über den Feldern: alle Spieler in Zugreihenfolge, wer dran ist, ist hervorgehoben;
  zusätzlich „am Zug“-Schild und farbiger Rahmen am Feld.
- Namen: online beim Erstellen/Beitreten (Pflicht, wird im Browser gemerkt), zu zweit am Handy beim Aufstellen.
- „Verdecken“ am eigenen Feld (gegen Mitlesen des Sitznachbarn): Dann zeigt das Feld nur, was die Gegner
  auch wissen – Treffer, Wasser, Wracks, Effekte, gegnerische Sonar-Scans –, unentdeckte Schiffe sind versteckt.
  Gedrückt halten = kurz alles ansehen. Beim Aufstellen und solange ein Power-up gewählt ist, ist das Feld offen.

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
- *Doppelschuss*: wirkt sofort – in diesem Zug ein Schuss extra, auch nach Wasser (verfällt am Zugende).
- Torpedo und Streufeuer ersetzen den Schuss; Sonar und Doppelschuss kosten keinen Zug.

### 3 Spieler (jeder gegen jeden)

- Gibt es gegen 2 Computer und online mit 3 Handys (nicht zu zweit an einem Handy).
- Reihum ist jeder dran. Alle drei Felder sind gleichzeitig zu sehen: Handy – das Ziel groß oben,
  zweiter Gegner und eigene Flotte klein darunter; PC/Tablet – alle drei nebeneinander.
  Antippen des kleinen Gegnerfelds macht es zum Ziel. Alle Schüsse sind für alle sichtbar.
- Wer keine Schiffe mehr hat, scheidet aus und schaut zu; die letzte Flotte gewinnt.
- Computer: bleibt an einem Gegner dran, solange dort angeschossene Schiffe liegen, sonst Zufall.

### Online-Modus

- Ein Spieler erstellt ein Spiel für 2 oder 3 (5-stelliger Code bzw. Einladungslink `?spiel=CODE`),
  die anderen treten bei. Plätze: Ersteller = 0, dann in Beitrittsreihenfolge.
- Zug-Protokoll (Version 2): Jeder Zug hat eine laufende Nummer und wird auf allen Handys in gleicher
  Reihenfolge abgespielt. Der Angreifer schickt `act`, nur der Beschossene wertet mit seiner geheimen
  Flotte aus und verteilt das Ergebnis als `rec`. Fehlt jemandem ein Zug, fordert er ihn mit `need` an;
  `tick` meldet regelmäßig den eigenen Stand. Verlorene Nachrichten werden so nachgeholt.
- Verlässt bei 3 Spielern jemand das Spiel, verteilt der Ersteller das als Zug („leave“) – die anderen
  spielen weiter. Bei 2 Spielern oder wenn der Ersteller geht, endet das Spiel.
- Jeder behält seine Flotte auf dem eigenen Handy und beantwortet Schüsse selbst.
  Vor Spielbeginn wird nur ein Fingerabdruck (SHA-256) der Flotte verschickt (der Ersteller schickt alle
  Fingerabdrücke zusätzlich mit dem Startsignal), am Ende die Flotte; so lässt sich prüfen, ob fair
  geantwortet wurde.
- Server: Supabase-Projekt, nur Realtime (Broadcast + Presence), keine Tabellen. URL und
  öffentlicher Publishable-Key stehen in `net.js` (`ONLINE.url`, `ONLINE.key`); leer = Online-Modus aus.
- Der Server gibt die Felder einer Nachricht in anderer Reihenfolge weiter – der Flotten-Fingerabdruck
  wird deshalb über einen festen Text berechnet (`fleetText` in `engine.js`).

### Grafik

- Wasser: Lichtnetz-Textur wird beim Laden einmal per Canvas berechnet (nahtlos kachelbar)
  und danach nur per CSS-Transform verschoben – keine Bilddateien, schont den Akku.
- Schiffe sind SVG-Modelle (`SHIP_ART` in `game.js`), Effekte sind reine CSS-Animationen.
- Bei „Bewegung reduzieren“ im System werden die Animationen abgeschaltet.
