# Diese Anlage: Hydraulik und Betriebserfahrungen

Angaben zur konkreten Anlage, für die der Regler gebaut wurde (Wintergarten mit Fußbodenheizung). Sie helfen bei der Auswertung der Logs und bei Parameteränderungen. Die allgemeine Doku steht in [`wintergarten_heizung_README.md`](wintergarten_heizung_README.md).

Stand: 12/2026.

## Hydraulik

- **Versorgung:** großer Speicher mit **mechanischer 40-°C-Begrenzung**. Der Zulauf ist damit praktisch immer ca. 40 °C, sobald der Mischer öffnet und die Zulaufleitung gefüllt ist.
- **Zulaufleitung:** ca. **5 m Kupfer 22 mm** (ca. 1,6 l). Nach einer längeren Pause kühlt sie ab und braucht kurz zum Aufwärmen, das dauert aber Sekunden, nicht Minuten.
- **Zulauf-Fühler:** wird **nicht angeschlossen**, er bringt wegen des konstanten Zulaufs keinen Nutzen. `SENS.zl` bleibt `aktiv: false`, A rechnet mit `zl_ann` (40 °C). Auswertungen und Empfehlungen, die einen ZL-Fühler voraussetzen (z. B. `endl_tol` aus VL/ZL), entfallen.
- **Weg Mischer → VL-Fühler:** ca. 1 m. Die Transportzeit ist vernachlässigbar.

## Fühlermontage

- **VL-Fühler:** Anlegefühler auf **Verbundrohr** 28 mm (Kunststoff/Alu), leitet die Wärme schlecht. Aus den Logs vom 08./09.12.2026 geschätzte Zeitkonstante **τ ≈ 1,5 min**. Das ist der Hauptbeitrag zur Verzögerung bei Stellbefehlen in gleicher Richtung.
- Nach einem **Richtungswechsel** des Mischers blieb der VL dagegen 5–6 min flach. Das erklärt der Fühler nicht; vermutet wird Umkehrspiel im Mischerantrieb oder eine flache Zone der Kennlinie (noch nicht durch einen Test bestätigt).
- **RL-Fühler:** Anlegefühler auf **Kupfer**, ca. 20 cm vor dem Mischer. Er rauscht deutlich (ca. ±1 K); die Ursache ist nicht die Montage.
- Mögliche Verbesserung am VL-Fühler: Wärmeleitpaste, festes Spannband, Dämmung über dem Fühler; besser auf einem Metallteil (Mischerausgang, Messing-Fitting) oder in einer Tauchhülse. Dann ist ein kürzeres `int_s` möglich.

## Pumpe

- Früher eine Pumpe mit ca. **70 W**. Ersetzt durch die Hocheffizienzpumpe **HST EP 25-60**, aktuell **11 W**, einstellbar bis ca. **30 W**.
- Seit dem Wechsel ist der Volumenstrom kleiner: größere Spreizung (tags 8–11 K beobachtet) und weniger Wärmeleistung. Reicht die Leistung nicht, zuerst die Pumpenstufe erhöhen (Ziel: Spreizung tags ca. 5–7 K).

## Parameter und Versuche

- **`steil`:** im Betrieb per `wg_cfg` auf **1,0** gesetzt (Code-Standard in `DEF` ist 0,5). Anfang 12/2026 probeweise auf 0,9 gesenkt, inzwischen wieder 1,0. Die Logs vom 08./09.12.2026 liefen noch mit 0,9.
- **Raumtemperatur:** Dass der Raum Anfang 12/2026 die 16 °C nicht erreicht hat, lag an `steil` 0,9 und der kleinen Pumpenleistung (11 W), nicht an fehlender Leistung des Speichers.
- Laut Auswertung der Logs vom 08./09.12.2026: `int_s` 60 ist für den trägen VL-Fühler zu kurz (Pendeln), empfohlen ca. 180 s; nach besserer Fühlermontage ca. 120 s.
