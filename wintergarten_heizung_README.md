# Wintergarten-Heizung – Shelly A (Master) + Shelly B (Slave)

## Dateien
| Datei | Gerät | Aufgabe |
|---|---|---|
| `master_A.js` | Shelly A (2PM Gen3 + Plus Add-on) | Fühler, Heizkurve, PI-Regler, Impulse (switch:0), Pumpe (switch:1) |
| `slave_B.js` | Shelly B (2PM Gen3, Cover-Modus) | Impulse dekodieren, Mischer fahren, 30-min-Watchdog |
| `setup_virtual.js` | Shelly A, bei Bedarf | Legt die virtuellen Komponenten und die Gruppe „Wintergarten“ an (vorhandene werden übersprungen, mehrfach ausführbar), danach löschen |
| `kvs_produktiv.js` | Shelly A, bei Bedarf | Löscht `wg_sim`, ergänzt `wg_cfg` um die Werte aus `PROD`, danach löschen |

## Impuls-Protokoll (Basis 1 s)
Kurz = 1 s, lang = 3 s, Pause zwischen Impulsen 1 s, Sequenz-Ende = Pause > 2 s. B wertet breit aus: 0,4–2 s = kurz, 2–4,5 s = lang (unempfindlich gegen Schaltverzögerungen). A misst die Impulsdauer ab dem tatsächlichen Schalten des Relais.

| Sequenz | Bedeutung bei B |
|---|---|
| 1× kurz | AUF 2 s |
| 2× kurz | ZU 2 s |
| 1× lang | Heartbeat (keine Fahrt, setzt Watchdog zurück) |
| 2× lang | AUF 10 s |
| 3× lang | ZU 10 s |
| 4× lang | RESET: komplett ZU (bis maxtime 150 s) |

Ungültige/gemischte Sequenzen werden verworfen und geloggt. A sendet strikt seriell (Warteschlange) und wartet nach jeder Sequenz die Fahrzeit + Reserve ab.

## Einrichtung Shelly B (Slave)
1. Profil **Cover**, Motorlaufzeit/`maxtime` Öffnen und Schließen **150 s**, nicht kalibrieren.
2. Open-Ausgang O1 = Mischer **AUF**, Close-Ausgang O2 = Mischer **ZU** (bei Bedarf „Richtung tauschen“).
3. Cover-Eingangsmodus **detached (getrennt)**; Eingang SW1 (input:0) Typ **Schalter** (nicht Taster).
4. Hinderniserkennung/Überlastschutz durch Leistung aus bzw. großzügig.
5. Script `slave_B.js` anlegen, speichern, **„Run on startup“** aktivieren, starten.

## Einrichtung Shelly A (Master)
1. Plus Add-on, 5× DS18B20 am gemeinsamen 1-Wire-Bus (Bild fig. 1B). Peripherie-Komponenten temperature:100…104 anlegen.
2. switch:0 = Signal zu SW1 von B, switch:1 = Pumpe (änderbar über `OUT_IMPULS` / `OUT_PUMPE` in `master_A.js`). Beide Ausgänge **ohne** Auto-Aus/Auto-Ein-Timer, Einschaltzustand nach Stromausfall „aus“.
3. Script `master_A.js` anlegen, speichern, **„Run on startup“** aktivieren, starten.

## Sensor-IDs eintragen (Platzhalter!)
Beim Start loggt A alle gefundenen Fühler: `Gefunden: temperature:100 addr ... = 21.3 C`.
Fühler einzeln anwärmen (Hand), Zuordnung notieren und in `master_A.js` im Block `SENS` eintragen:

| Rolle | Platzhalter | Ersatz-ID |
|---|---|---|
| Vorlauf `vl` | `28:xx:xx:xx:xx:xx:xx:01` | 100 |
| Rücklauf `rl` | `28:xx:xx:xx:xx:xx:xx:02` | 101 |
| Zulauf `zl` | `28:xx:xx:xx:xx:xx:xx:03` | 102 |
| Außen `aus` | `28:xx:xx:xx:xx:xx:xx:04` | 103 |
| Innen `inn` | `28:xx:xx:xx:xx:xx:xx:05` | 104 |

Adresse genau wie im Log kopieren (Hex- oder Dezimalform wird erkannt). Solange `xx` enthalten ist, gilt die Ersatz-ID `cid`. Ist eine Adresse eingetragen, aber am Add-on nicht auffindbar, gilt der Fühler als **ausgefallen** (kein Ausweichen auf `cid`); A sucht dann alle 5 min neu.

Aktuelle Belegung: 101 = Innen (Fühler 40:78:18:110:0:0:0:2, früher Außen; alter Innenfühler 40:38:72:72:0:0:0:49 ersetzt), 103 = Rücklauf, 104 = Vorlauf (DS18B20); Außen = NTC am Voltmeter (siehe unten). Zulauf (102) ist noch nicht in Betrieb und in `SENS` mit `aktiv: false` abgeschaltet: Startposition = `start_std` (20 %), keine AUF-Endlagen-Prüfung. Zum Einschalten `aktiv: true` setzen.

## Außenfühler als NTC am Analogeingang
Der Außenfühler ist ein NTC 10 kΩ (B 3950) am Add-on-Voltmeter (`voltmeter:100`), nicht am 1-Wire-Bus.

**Warum NTC statt DS18B20:** Ursprünglich war auch der Außenfühler ein DS18B20; zwei lange NYM-Leitungen – eine zum Außenfühler, eine in den Wintergarten zum Innenfühler – waren sternförmig am gemeinsamen 1-Wire-Bus des Add-ons angeschlossen. Diese Sterntopologie mit langen Ästen machte den Bus instabil: Die Fühler liefen nach dem Einschalten nicht an und lieferten dauerhaft den DS18B20-Einschaltwert 85 °C. 1-Wire ist für eine Linientopologie (Daisy-Chain) mit kurzen Stichleitungen ausgelegt; lange Äste erzeugen Reflexionen und zu viel Leitungskapazität für den schwachen Pull-up. Der Außenfühler wurde deshalb vom Bus genommen und durch einen NTC am Analogeingang ersetzt. Der ist unempfindlich gegen Leitungslänge und Topologie, braucht nur zwei Adern und konnte die vorhandene NYM-Leitung weiter nutzen.
Schaltung: `VREF+R1 OUT` → `ANALOG IN`, NTC zwischen `ANALOG IN` und `GND` (zwei Adern der NYM-3).
In `SENS` hat `aus` den Eintrag `ntc: "voltmeter:100"`. Kennwerte per `wg_cfg`: `ntc_vref` (Leerlaufspannung, ca. 10 V), `ntc_r1` (Vorwiderstand im Add-on), `ntc_r25`, `ntc_b`, `ntc_korr` (Offset in K).
Kalibrieren: (1) NTC abklemmen → `voltage` = `ntc_vref`; (2) fester 10-kΩ-Widerstand statt NTC → `ntc_r1 = 10000 × (ntc_vref − U) / U`; (3) mit Thermometer vergleichen → `ntc_korr`.
Unterbrechung oder Kurzschluss der Leitung → ungültig → nach 5 Zyklen „defekt“, Ersatzwert `ta_ers`.

## Parameter ändern (KVS, persistent, offline)
Key `wg_cfg`, Wert = JSON **nur mit Abweichungen** (KVS-Wert max. ca. 250 Zeichen), z. B.:
```
{"vl_max":38,"hb_s":600,"steil":0.6}
```
Setzen per Hilfsscript (`Shelly.call("KVS.Set", …)`) oder im Browser per RPC: anzeigen `http://<IP>/rpc/KVS.GetMany`, löschen `http://<IP>/rpc/KVS.Delete?key="wg_sim"`. Raum-Sollwerte, Zeiten und Betriebsart besser über die virtuellen Komponenten (siehe unten); die Werte in `wg_cfg` gelten dafür nur als Ersatz. A liest den Key alle 5 min neu ein (`start_s` wirkt erst nach Neustart). Alle Parameter mit Standardwerten stehen im Block `DEF` von `master_A.js`.

## Bedienung auf der Web-Seite (virtuelle Komponenten)
`setup_virtual.js` als Script auf A anlegen, starten, Log prüfen (je Komponente „angelegt“ bzw. „schon vorhanden“, dann Gruppe „Wintergarten“ und „Komponenten zugeordnet“), danach Script löschen. Erneut ausführen, wenn neue Komponenten hinzukommen – vorhandene Werte bleiben erhalten. Die Komponenten erscheinen auf der Geräteseite von A und in der Shelly-App.

| Komponente | Bedeutung | Bereich |
|---|---|---|
| number:200 „Raum Komfort“ | Raum-Soll Komfort | 5…30 °C |
| number:201 „Raum Absenkung“ | Raum-Soll Absenkung | 5…30 °C |
| text:200 „Beginn Komfort“ | Uhrzeit `HH:MM` | 00:00…23:59 |
| text:201 „Beginn Absenkung“ | Uhrzeit `HH:MM` | 00:00…23:59 |
| enum:200 „Betriebsart“ | Automatik (Zeiten) / Komfort dauernd / Absenkung dauernd / Aus (nur Frostschutz) | |
| number:202 „Vorlauf-Soll“ | Anzeige, vom Script geschrieben | |
| number:203 „Mischer-Position“ | Anzeige (geschätzt) | % |
| text:202 „Zustand“ | Anzeige, z. B. „Heizen Komfort“, „Sommer“, „Frostschutz“ | |
| number:204 „Aussen“ | Anzeige: gemessene Außentemperatur (NTC) | °C |

- Änderungen wirken nach max. 30 s, ohne Neustart; das Log zeigt „Bedienung: … -> …“.
- Fehlt eine Komponente oder ist der Wert ungültig (z. B. „25:99“), gilt der Wert aus `wg_cfg` bzw. der Standard; Log: „Bedienung …: Wert … ungueltig“. Die Heizung läuft also auch ohne Komponenten.
- Komfort/Absenkung nach Zeit funktionieren nur mit Uhrzeit (WLAN/NTP); ohne Uhrzeit gilt `tr_std` (16 °C) – außer bei „Komfort/Absenkung dauernd“.
- „Aus“: Pumpe aus, Mischer zu, Pumpenkick bleibt aktiv. Frostschutz (Außen < 2 °C oder Innen < 5 °C) heizt dann mit Raum-Soll `tr_frost` (8 °C).
- IDs und Zuordnung stehen im Block `VK` von `master_A.js`. Falls `setup_virtual.js` Fehler meldet (Firmware-abhängig), Komponenten von Hand in der Web-UI mit genau diesen Typen und IDs anlegen; bei der Betriebsart die Optionen exakt `auto`, `komfort`, `absenkung`, `aus` nennen.

## Tischtest: Fühlerwerte simulieren (KVS `wg_sim`)
Key `wg_sim` überschreibt einzelne Fühler, z. B. `{"aus":25}` (Sommerbetrieb), `{"aus":0,"inn":3}` (Frostschutz), `{"vl":null}` (Vorlauffühler ausgefallen), `{"vl":45}` (zu warm → Mischer fährt ZU). Wird alle 30 s gelesen; Status-Log zeigt `TISCHTEST {...}`. Große Sprünge (> 10 K) werden wie echte Ausreißer erst nach 5 Zyklen (~2,5 min) übernommen. **Key vor dem Einbau löschen!**

## Verhalten (Kurz)
- Start A: 30 s warten (B muss bereit sein), Pumpe an, RESET (Mischer zu, 155 s) → Position 0 %, Startposition aus RL/ZL schätzen, auffahren, dann PI-Regelung alle 30 s (Totband 1 K, Soll-Rampe 0,5 K/min bei steigendem Kurven-Soll).
- Start B: fährt **nicht** selbst zu (`START_REF: false`), wartet auf A. Ein Neustart nur von B verändert die Mischerposition so nicht. Kommt ein RESET, während bereits eine Komplett-Zu-Fahrt läuft, wird er nicht doppelt ausgeführt.
- Positions-Plausibilität (Toleranz `endl_tol`, Standard 3 K): Steht die Schätzung auf 0 %, aber VL liegt mehr als `endl_tol` über RL → Positionsfehler → Re-Referenz (max. 1×/h). Steht sie auf 100 %, aber VL liegt mehr als `endl_tol` unter ZL → alle 10 min AUF 2 s. `endl_tol` deckt Fühlertoleranz und Leckstrom des Mischers ab: im Betrieb Abstand VL/ZL bei ganz offenem Mischer ablesen und ca. 1 K darüber setzen.
- Heizkurve: VL-Soll = Raum-Soll + Steilheit × (Raum-Soll − Außen) + Offset + k_raum × (Raum-Soll − Innen), begrenzt 20…55 °C.
- Komfort/Absenkung nach Uhrzeit bzw. nach Betriebsart (virtuelle Komponenten); ohne Uhrzeit (kein NTP) Raum-Soll `tr_std`.
- Sommer (Außen > `heizgr` 14 °C, Hysterese 1 K): Pumpe aus, Mischer zu, Pumpenkick 60 s nach 168 h.
- Frostschutz: Außen < 2 °C oder Innen < 5 °C → Heizbetrieb, Pumpe an; im Sommer bzw. bei Betriebsart „Aus“ mit Raum-Soll `tr_frost` (8 °C).
- Fühlerfehler: Ausreißer/ungültige Werte verworfen (ungültig: kein Wert, unter −40 °C, über `max` aus `SENS` – Innen/Außen 50 °C, sonst 120 °C; fängt den DS18B20-Einschaltwert 85 °C ab), letzter gültiger Wert; Defekt-Meldung nach 5 Fehlern in Folge. Ohne Innenfühler keine Raumkorrektur, ohne Außenfühler `ta_ers`, ohne Vorlauffühler keine Mischerregelung (Pumpe an, Heartbeat).
- Re-Referenz alle 24 h (zufahren, zurück auf alte Position); an Endlagen max. 3 Schritte Auf-/Zudrücken.
- Heartbeat an B spätestens alle `hb_s` (5 min); B fährt nach 30 min ohne gültige Sequenz ZU und bleibt dort, bis wieder gültige Impulse kommen.
- Ruhephase (Sommer, Betriebsart Aus, Innen zu warm): Pumpe aus, Mischer per RESET komplett zu.
- Mischer sicher zu: Nach jeder abgeschlossenen Komplett-Zu-Fahrt (RESET, Fail-Safe) pausieren A den Heartbeat und B den Watchdog, bis wieder ein AUF-Befehl kommt – ein geschlossener Mischer braucht keine Überwachung. Geht ein RESET verloren, ist B nicht „sicher zu“ und der Watchdog schließt nach 30 min selbst.
- Innen-Abschaltung: Innen > Raum-Soll + `ti_aus` (2 K) → Ruhephase; Innen < Raum-Soll + `ti_ein` (1 K) → Heizbetrieb. Gilt auch nachts mit dem Absenk-Sollwert. Ohne Innenfühler keine Innen-Abschaltung.

## Kennlinienfahrt (Mischer-Kennlinie messen)
`{"kennlinie":1}` in `wg_cfg` → A fährt den Mischer zu (RESET), öffnet dann in `kenn_n` (10) Stufen bis 100 % und misst je Stufe `kenn_s` (240 s). Jede Minute eine Zeile `KENNLINIE: K;Pos;Sekunden;VL;RL`, am Ende je Stufe `Pos -> VL RL Anteil` und eine Zeile `KENNLINIE-TAB: 0:0,10:0,...`. Anteil = (VL − RL)/(ZL − RL), ZL = `zl_ann` (40 °C), solange kein ZL-Fühler aktiv ist. Dauer ca. 50 min, Pumpe läuft. Danach regelt A normal weiter. **Key `kennlinie` danach aus `wg_cfg` entfernen** (sonst nach jedem Neustart erneut). Abbruch: `kennlinie` auf 0 setzen.

## Bodenmodus (Kaskade über Bodentemperatur)
`{"boden":1}` in `wg_cfg` (Standard 0 = aus, dann reine VL-Heizkurve). Benötigt den RL-Fühler; fehlt er, gilt automatisch die VL-Kurve.
- Boden-Soll = Heizkurve − `spreiz`, Boden-Ist = RL − `kb` × Spreizung (`kb` 0 → Boden = RL).
- VL-Soll = Heizkurve + `kf` × (Boden-Soll − Boden-Ist), begrenzt auf `vl_min`…`vl_max`: Boden kalt → bis `vl_max` (Mischer voll auf), nahe Soll → gleitend auf die Kurve, Boden zu warm → bis `vl_min`.
- Status-Zeile zeigt dann `Boden x (Soll y)`. Startwerte: `spreiz` 4 (aus „Spr“ im Log anpassen), `kf` 3.
- Simulator (Fußbodenmodell, `node sim/sim.js bk_kurve 32` bzw. `bk_boden 32`): morgens nach der Absenkung ca. 1–1,5 h schneller warm, kein Überschwingen.

## Log und Datensammlung
Status-Zeile alle 5 min, u. a. mit `VL-5min … Spr … (akt …)`:
- `VL-5min`: Vorlauf vor `lauf_min` Minuten (Standard 5) – das Wasser, das jetzt als RL zurückkommt.
- `Spr`: zeitversetzte Spreizung = VL(vor `lauf_min`) − RL(jetzt); `akt`: VL(jetzt) − RL(jetzt).
- Datenzeile `D;Uhrzeit;Uptime;VL;RL;ZL;Aussen;Innen;VL_Soll;Kurve;Raum_Soll;Pos;Pumpe;Zustand;VL_vor;Spr_zv;Spr_akt` alle `dlog_s` Sekunden (Standard 0 = aus; mit UDP-Log z. B. 60).
- Dauerhafte Aufzeichnung: `node tools/udp_log.js` auf einem PC starten (Port 4444), in beiden Shellys das UDP-Debug-Log auf `<PC-IP>:4444` stellen; Dateien landen in `logs/udp_JJJJ-MM-TT.txt`.

## Testablauf
1. **B allein:** Script starten → Log „Warte auf Impulse von A“. switch:0 von A manuell kurz (≈1 s) ein/aus → B loggt „Sequenz 'K' erkannt: AUF 2 s“ und fährt 2 s auf. Ein manueller Impuls von deutlich mehr oder weniger als 1 s → „ausserhalb Toleranz“ (korrekt). Für den Watchdog-Test am Tisch `WD_S` in `slave_B.js` vorübergehend z. B. auf 300 setzen.
2. **Fühler:** A starten, Log „Gefunden: …“ prüfen, Adressen eintragen, neu starten → „Fühler Vorlauf -> temperature:10x (per Adresse)“.
3. **Referenz/Start:** Pumpe EIN, „Sende RESET“, nach ca. 3 min „Referenz fertig“, „Startmessung …“, AUF-Sequenzen; B loggt jede Sequenz.
4. **Regelung:** Status-Log alle 5 min (VL/Soll/Position). Bei Bedarf `steil`/`offs` per KVS anpassen.
5. **Watchdog:** Script A stoppen → nach 30 min loggt B „WATCHDOG … Fail-Safe“ und fährt zu; A wieder starten → „Fail-Safe beendet“.
6. **Fühlerausfall:** Vorlauffühler abklemmen → nach 5 Zyklen „defekt“, Mischerregelung pausiert, Pumpe bleibt an.

7. **Endlagen am Motor:** Mischer per RESET zu, danach am Shelly B in der Web-UI „Schließen“ drücken: Läuft der Motor noch an? (Das Zudrücken an der Endlage setzt voraus, dass B auch im Zustand „closed“ noch fährt.)
8. **Speicher:** In der Web-UI unter Scripts bzw. per `Script.GetStatus` `mem_free` beider Scripts prüfen (Faustwert > 10 kB).

## Simulator (PC, ohne Hardware)
`node sim/sim.js <szenario> [stunden]` führt beide Scripts unverändert mit nachgebildeter Shelly-API, virtueller Uhr, Motor- und einfachem Hydraulikmodell aus. Szenarien: `normal`, `sommer`, `a_tot`, `b_reboot`, `b_spaet`, `vl_defekt`, `drift_zu`, `drift_auf`, `kalt`, `endlage`, `tisch`, `stoerung`. Am Ende werden Timer-/Call-Limits und Script-Abstürze gemeldet.

Hinweis: Code ist im Simulator getestet, nicht auf Hardware. Annahmen über das Shelly-Verhalten (Input-Ereignisse, Cover mit `duration`, Cover.Close in Endlage) müssen am Tisch bestätigt werden.
