# DARTSMIND-Pro

Darts-Scorer für den Browser, der mit der Handykamera selbst erkennt, was geworfen wurde. In der App heißt er „DARTSMIND-Pro".

**Privates Hobbyprojekt. Es gehört nicht zur App DartsMind und enthält keinen Code und keine Inhalte daraus.**

## Benutzen

**Als Handy-App:** Seite über GitHub Pages öffnen (Settings → Pages → Branch `main`, Ordner `/ (root)`), dann

- iPhone: in Safari Teilen → Zum Home-Bildschirm
- Android: in Chrome Menü → App installieren

Danach startet sie im Vollbild und auch ohne Internet. Jeder Push auf `main` ist nach ein bis zwei Minuten in der App.

**Lokal:** Die Kamera braucht HTTPS (oder `localhost`). Es gibt keinen Build-Schritt, ein Webserver für den Ordner reicht:

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Aufstellung: Handy 70–100 cm vom Board, 25–40° seitlich, Board fast bildfüllend, gleichmäßiges Licht.

Außerhalb von claude.ai liegen Spiele und Statistik nur im Browser (localStorage). Abgleich zwischen Geräten und die Live-Anzeige auf einem zweiten Gerät brauchen die Fassung auf claude.ai.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `style.css` | Seite und Aussehen |
| `app.js` | Oberfläche, Spielablauf, Statistik, Ansage, Speicher |
| `games.js` | Regeln aller Spiele, Checkout-Wege, Bot |
| `camera.js` | Videostream, Kalibrierung, Vorschau |
| `voice.js`, `voice/` | Caller-Stimmen (fertige Clips) |
| `sw.js`, `manifest.webmanifest`, `icons/`, `fonts/` | Handy-App: Offline-Betrieb, Symbol, Schriften |
| `tools/voices.py` | erzeugt die Stimmen neu |
| `vision.js` | Bilderkennung (läuft im Web Worker) |
| `test/` | Tests für Regeln und Oberfläche |
| `sim/` | 3D-Simulator für die Erkennung |

## So funktioniert die Erkennung

1. **Board finden:** Rot/Grün-Ringe suchen, Ellipse anpassen, dann Perspektive und Linsenverzerrung an den Drähten ausrichten.
2. **Pfeil finden:** Sobald das Bild ruhig ist, mit dem letzten Zustand vergleichen. Helligkeit und Bildzittern werden ausgeglichen, Schatten abgewertet.
3. **Spitze finden:** Ein 3D-Pfeilmodell in die Änderung einpassen, der Achse bis zur Spitze folgen, Position in ein Feld umrechnen.
4. **Spielerwechsel:** Sieht das Board wieder leer aus, ist der Nächste dran. Verschwindet etwas, das beim Start schon steckte, zählt es nicht als Wurf. Notausgang: der Knopf „Schon gezogen“.

**Strom sparen:** Voll ausgewertet wird nur, wenn sich im Bild etwas ändert, sonst nur alle paar Sekunden. Das senkt die Rechenlast bei ruhigem Board von etwa 83 % auf 6 % eines Kerns, bei gleicher Trefferquote.

## Stand

- Simulation, empfohlene Aufstellung, 144 Würfe: 90 % exakt richtiges Feld, mittlere Abweichung 0,7 mm.
- Simulation, schwierige Szenen, 288 Würfe: etwa 85 %.
- Board-Erkennung zusätzlich auf zwei echten Fotos geprüft.
- Erster Abend am echten Board: Erkennung sehr gut. Der dabei gemeldete Hänger nach dem Ziehen ist behoben und wird mit `sim/hang.js` und `test/flow.js` geprüft.

Schwachstellen: Pfeile direkt am Draht, Spitzen hinter anderen Pfeilen, starke Schatten genau in Verlängerung des Pfeils.

## Tests

```bash
node test/games.test.js
node test/flow.js           # kommt das Spiel aus jeder Lage weiter? (Playwright)
node test/ui.js /tmp        # braucht Playwright, legt Screenshots in /tmp ab
```

Simulator (braucht Playwright und ffmpeg):

```bash
cd sim && npm install
node rec.js 12 2000 '{"A":[25,40],"E":[-12,15],"D":[780,980],"fov":42}' r   # Würfe aufnehmen
node off.js r -v                                                             # Trefferquote messen
node hang.js 2        # hängt sich etwas nach dem Ziehen auf?
node robust.js 0      # 0 normal, 1 verrutscht, 2 Licht, 3 Person im Bild
node mkvid.js && ffmpeg -y -f concat -i vid/l.txt -vf "fps=15,noise=alls=7:allf=t" -pix_fmt yuvj420p -q:v 3 vid/cam.mjpeg
node e2e.js           # komplette App mit simulierter Kamera
```

## Fremde Bestandteile

- Stimmen: englisch mit [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0), deutsch mit [Piper](https://github.com/OHF-Voice/piper1-gpl) und der Stimme [Thorsten](https://github.com/thorstenMueller/Thorsten-Voice) (CC0) erzeugt. Im Repo liegen nur die fertigen Tonclips.
- Schrift: Barlow, SIL Open Font License (`fonts/OFL.txt`)
