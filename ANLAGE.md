# Diese Anlage: Hydraulik und Betriebserfahrungen

Angaben zur konkreten Anlage, für die der Regler gebaut wurde (Wintergarten mit Fußbodenheizung). Sie helfen bei der Auswertung der Logs und bei Parameteränderungen. Die allgemeine Doku steht in [`wintergarten_heizung_README.md`](wintergarten_heizung_README.md).

Stand: 12/2026.

## Hydraulik

- **Versorgung:** großer Schichtspeicher (oben immer ≥ 60 °C, im Winter unten ca. 25–30 °C = Rücklauf Haus-FBH und Wintergarten). Abgang zum Heizkreis auf ca. 55 % der Höhe, danach ein **thermostatisches Mischventil** als Begrenzer, das Wasser von ganz unten beimischt. Es stand bis 12.12.2026 auf **47 °C** (VL bis 47 °C im Log), seitdem auf **42 °C**. Bei kleinem Volumenstrom (11 W) regelt es träge: kurz nach weitem Öffnen des Mischers kamen am 14.12.2026 noch 46 °C durch.
- **Zulaufleitung:** ca. **5 m Kupfer 22 mm** (ca. 1,6 l). Nach einer längeren Pause kühlt sie ab und braucht kurz zum Aufwärmen, das dauert aber Sekunden, nicht Minuten.
- **Zulauf-Fühler:** wird **nicht angeschlossen**, er bringt wegen des konstanten Zulaufs keinen Nutzen. `SENS.zl` bleibt `aktiv: false`, A rechnet mit `zl_ann` (40 °C). Auswertungen und Empfehlungen, die einen ZL-Fühler voraussetzen (z. B. `endl_tol` aus VL/ZL), entfallen.
- **Weg Mischer → VL-Fühler:** ca. 1 m. Die Transportzeit ist vernachlässigbar.
- **Mischer-Kennlinie bei 11 W** (Logs 11.12.2026, Positionsschätzung): unter ca. 50 % kaum Wirkung, zwischen ca. 50 und 72 % steigt der VL von ca. 21 auf 40 °C (ca. 1 K je 1 %). Die volle Wirkung einer Verstellung kommt erst nach 10–20 min. Daher Feinbereich `fein_min`…`fein_max` und Totzeit-Sperre im Code.
- **Umbau 17.12.2026 ca. 22:00:** Vorlauf und Rücklauf am Heizkreis waren bis dahin **vertauscht** angeschlossen und sind jetzt richtig. Siehe „Fühlermontage“ und den Abschnitt „Umbau 17.12.2026“.

## Fühlermontage

- **VL-Fühler:** seit 17.12.2026 Anlegefühler auf einem **Kupferrohrstück** im Vorlauf. Vorher auf **Verbundrohr** 28 mm (Kunststoff/Alu), das die Wärme schlecht leitet; daraus geschätzte Zeitkonstante **τ ≈ 1,5 min** (Logs 08./09.12.2026), der Hauptbeitrag zur Verzögerung bei Stellbefehlen in gleicher Richtung. Die neue Zeitkonstante ist noch nicht gemessen.
- Nach einem **Richtungswechsel** des Mischers blieb der VL dagegen 5–6 min flach. Das erklärt der Fühler nicht; vermutet wird Umkehrspiel im Mischerantrieb oder eine flache Zone der Kennlinie (noch nicht durch einen Test bestätigt).
- **RL-Fühler:** Anlegefühler auf **Kupfer**, ca. 30 cm vor dem Mischer. Messrauschen ca. 0,15 K (10-min-Mittel glatt), der Wert ist verlässlich.
- Weitere Verbesserung am VL-Fühler möglich: Wärmeleitpaste, festes Spannband, Dämmung über dem Fühler, oder eine Tauchhülse. Mit schnellerem Fühler ist ein kürzeres `int_s` möglich (erst nach Auswertung).
- **Zuordnung** (per 1-Wire-Adresse in `SENS`, nach dem Umbau unverändert): VL `…:58` = temperature:104, RL `…:245` = temperature:103, Innen `…:2` = temperature:101, Außen NTC an voltmeter:100. Momentaufnahme 18.12.2026 18:34 (Pumpe 10,8 W, Heizbetrieb): VL 22,6 °C, RL 21,8 °C, Innen 16,3 °C – VL > RL, plausibel.

## Pumpe

- Früher eine Pumpe mit ca. **70 W**. Ersetzt durch die Hocheffizienzpumpe **HST EP 25-60**, feste Stufen **11 W**, ca. 12 W, **29 W** und ca. **40 W** (nichts dazwischen).
- Seit dem Wechsel ist der Volumenstrom kleiner: größere Spreizung (tags 8–11 K beobachtet) und weniger Wärmeleistung.
- **Überströmventil:** Direkt hinter der Pumpe sitzt ein mechanischer Differenzdruck-Begrenzer (Überströmventil). Bei **29 W öffnet er**, und warmes Wasser fließt direkt in den Rücklauf, am Boden vorbei.
- Messung 10.12.2026 mit 29 W: Spreizung nur 1,4–1,9 K, scheinbar 4–5-facher Volumenstrom und ca. 25 % mehr Wärme. **Diese Messung ist ungültig** (vom Betreiber nachträglich festgestellt): Die kleine Spreizung kam vom Kurzschluss über das Überströmventil, nicht von mehr Durchfluss durch den Boden. Der RL-Fühler zeigt bei offenem Überströmventil nicht die Bodentemperatur. Ob eine höhere Stufe mehr Wärme in den Boden bringt, ist damit offen; dafür müsste der Öffnungsdruck des Ventils höher eingestellt werden (falls einstellbar).
- 11 W: Spreizung 5–9 K (seit dem Umbau 17.12. ca. 12 K), der RL zeigt die Bodentemperatur (am Schleifenende) und reagiert auf einen VL-Sprung erst nach ca. 12–15 min, danach ca. 1,2 K/h.
- Für den **Bodenmodus** (`boden` 1) die Pumpe auf **11 W** lassen; bei über `p_boden` (20 W) regelt A automatisch nach der VL-Heizkurve. Bei 11 W ist das Überströmventil zu: Der RL stimmte am 19.12. mit der Bodenmessung überein (22,8 / 22,9 °C).

## Boden

- **Belag:** Feinsteinzeug-Fliesen, keine Oberflächengrenze relevant; 40 °C VL unkritisch.
- **Unterseite:** Estrich nach unten gedämmt, darunter Garage (im Winter über 10 °C) und beheizte Einliegerwohnung → kein Wärmeverlust nach unten.
- Bodenmittel messbar: Mischer zu, Pumpe ca. 15 min an → VL ≈ RL (z. B. 10.12.2026 02:00–02:42: VL 17,4–17,7, RL 17,2–17,5).

## Parameter und Versuche

- **`steil`:** im Betrieb per `wg_cfg` auf **1,0** gesetzt (Code-Standard in `DEF` ist 0,5). Anfang 12/2026 probeweise auf 0,9 gesenkt, inzwischen wieder 1,0. Die Logs vom 08./09.12.2026 liefen noch mit 0,9.
- **Raumtemperatur:** Dass der Raum Anfang 12/2026 die 16 °C nicht erreicht hat, lag an `steil` 0,9 und der kleinen Pumpenleistung (11 W), nicht an fehlender Leistung des Speichers.
- Laut Auswertung der Logs vom 08./09.12.2026: `int_s` 60 ist für den trägen VL-Fühler zu kurz (Pendeln), empfohlen ca. 180 s; nach besserer Fühlermontage ca. 120 s.

## Umbau 17.12.2026

- Ca. 22:00: Vorlauf und Rücklauf des Heizkreises richtig angeschlossen (vorher vertauscht), VL-Anlegefühler auf ein Kupferrohrstück im Vorlauf gesetzt. Shelly A dabei neu gestartet (Uptime am 18.12. 18:34 ca. 20,4 h), Script `9e37c62` läuft (Code auf dem Gerät identisch mit `upload/master_A.js`).
- **Noch keine Messwerte vorher/nachher:** Der UDP-Logger lief vom 15.12.2026 ca. 11:00 bis mindestens 18.12. nicht (letzte Datei `udp_2026-12-15.txt`). Offen: neue Zeitkonstante des VL-Fühlers, Totzeit nach Stellbefehlen, Spreizung bei 11 W, ab welcher Mischerstellung der VL reagiert, ob der RL weiter als Bodenwert taugt.
- Script-Speicher 18.12.2026 18:34: `mem_used` 17388, `mem_free` 7812, **`mem_peak` 25200 = gesamter Speicher** (Spitze hat den Speicher schon einmal voll ausgeschöpft).
