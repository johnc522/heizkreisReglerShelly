# Wintergarten-Heizung – Shelly A (Master) + Shelly B (Slave)

## Dateien
| Datei | Gerät | Aufgabe |
|---|---|---|
| `master_A.js` | Shelly A (2PM Gen3 + Plus Add-on) | Fühler, Heizkurve, PI-Regler, Impulse (switch:0), Pumpe (switch:1) |
| `slave_B.js` | Shelly B (2PM Gen3, Cover-Modus) | Impulse dekodieren, Mischer fahren, 30-min-Watchdog |
| `setup_virtual.js` | Shelly A, bei Bedarf | Legt die virtuellen Komponenten und die Gruppe „Wintergarten“ an (vorhandene werden übersprungen, mehrfach ausführbar), danach löschen |
| `kvs_produktiv.js` | Shelly A, bei Bedarf | Löscht `wg_sim`, ergänzt `wg_cfg` um die Werte aus `PROD`, danach löschen |

## Autonomer Betrieb – unabhängig von Controller und Netzwerk
Die Regelung läuft vollständig auf den beiden Shellys. Es gibt **keine Zentrale** (kein Home Assistant, keine SPS, keine Cloud), und A und B sprechen **nicht über das Netzwerk**, sondern über eine direkte 230-V-Leitung (Impulse von O1 an A auf SW1 an B).

**Ziel ist Stabilität:** Die Anlage ist nicht für einen Dauerbetrieb ohne Netzwerk gedacht, sondern soll bei Netzwerkausfall, instabilem WLAN, Router-Neustart, Ausfall eines Servers o. Ä. ungestört weiterheizen. WLAN wird für **Einrichtung, Bedienung und Beobachtung** gebraucht (Scripts laden, Sollwerte/Parameter ändern, Log ansehen), nicht für die Regelung.

Uhrzeit: Die Shellys holen die Uhrzeit per NTP und behalten sie, solange sie Strom haben – ein WLAN-Ausfall allein ändert nichts. Nur wenn **zusätzlich** der Strom ausfällt, ist die Uhrzeit bis zur nächsten NTP-Synchronisation weg. Die Anlage heizt dann trotzdem weiter, nur **ohne Komfort-/Absenkzeiten**: A regelt mit dem Raum-Soll `tr_std` (16 °C) bzw. nach der Betriebsart „Komfort/Absenkung dauernd“. Heizkurve, Sommer, Frostschutz, Watchdog und alle Schutzfunktionen arbeiten ohne Uhrzeit. Sobald das Netzwerk wieder da ist, gelten die Zeiten automatisch wieder.

## Anlage
- **Heizkreis:** Fußbodenheizung im Wintergarten, gemischt über einen Mischer mit **ESBE-Stellmotor** (3-Punkt AUF/ZU, Laufzeit ZU→AUF ca. 120 s = `lauf_s`). Versorgung aus einem Speicher mit Temperaturbegrenzer (max. ca. 40 °C Zulauf), daher `vl_max` 38 °C.
- **Pumpe:** Hocheffizienz-Heizungspumpe **HST EP 25-60**, betrieben mit ca. 11 W, geschaltet von Shelly A (switch:1). Weitere Stufen bis ca. 40 W, aber ab der 29-W-Stufe öffnet das Überströmventil hinter der Pumpe und das Wasser fließt am Boden vorbei direkt in den Rücklauf (siehe [`ANLAGE.md`](ANLAGE.md)).
- **Fühler:**

| Rolle | Typ | Einbauort | Komponente |
|---|---|---|---|
| Vorlauf `vl` | DS18B20 | Anlegefühler am Verbundrohr 28 mm, ca. 60 cm über dem Mischer | temperature:104 |
| Rücklauf `rl` | DS18B20 | Anlegefühler am Kupferrohr, ca. 20 cm vor dem Mischer | temperature:103 |
| Innen `inn` | DS18B20 | im Wintergarten, über lange NYM-Leitung | temperature:101 |
| Außen `aus` | NTC 10 kΩ | außen, über lange NYM-Leitung am Analogeingang | voltmeter:100 |
| Zulauf `zl` | DS18B20 | **wird nicht angeschlossen** (`aktiv: false`, Begründung unten) | temperature:102 |

- **Geräte:** 2× Shelly **2PM Gen3**, A im Modus **Switch** (mit Shelly Plus Add-on), B im Modus **Cover**. Beide sitzen in einer Verteilerdose 180 × 90 mm.
- **Warum zwei Geräte:** Benötigt werden drei Ausgänge (Pumpe, Mischer AUF, Mischer ZU), ein 2PM hat zwei. A und B sind funktional **ein Gerät**, nur auf zwei Shellys verteilt. Sie gehören in dieselbe Dose mit kurzer Verbindung O1 → SW1.

### Hinweise aus dem Betrieb (allgemein)
- **Anlegefühler auf Verbundrohr** (Kunststoff/Alu) messen träge; in dieser Anlage ca. τ 1,5 min am VL. Das Regelintervall `int_s` sollte etwa 2 τ betragen, sonst stellt der Regler nach, bevor die Wirkung sichtbar ist, und pendelt. Besser: Fühler auf Metall (Mischerausgang, Messing-Fitting, Kupferstück) mit Wärmeleitpaste und Dämmung, oder in einer Tauchhülse.
- **Zulauf mit fester Temperatur** (z. B. Speicher mit mechanischer Begrenzung): Ein ZL-Fühler bringt dann wenig; `SENS.zl` mit `aktiv: false` lassen und `zl_ann` auf die Zulauftemperatur setzen.
- **Pumpenstufe:** Bei einer Hocheffizienzpumpe auf kleiner Stufe ist der Volumenstrom gering und die Spreizung groß. Eine höhere Stufe bringt nur dann mehr Wärme in den Boden, wenn das Wasser auch durch den Boden fließt: Hat der Kreis ein **Überströmventil** (Differenzdruck-Begrenzer), kann es auf hoher Stufe öffnen und warmes Wasser direkt in den Rücklauf leiten. Dann sinkt die Spreizung, ohne dass der Boden mehr Wärme bekommt, und der RL-Fühler zeigt nicht mehr die Bodentemperatur. Vor einer Bewertung prüfen, ob das Ventil auf der gewählten Stufe zu bleibt.

Angaben zur konkreten Anlage (Hydraulik, Fühlermontage, Pumpenwechsel, Parameterversuche) stehen in [`ANLAGE.md`](ANLAGE.md).

## Verdrahtung
Alle Schaltausgänge führen **230 V**. Arbeiten an der Netzspannung nur durch eine Elektrofachkraft.

```
  LED Netz ◄──   L ──┬──────────────────────────┬─────────────
                 N ──┼──┬───────────────────────┼──┬──────────
                     │  │                       │  │
              ┌──────┴──┴──────┐         ┌──────┴──┴──────┐
              │ L  N           │         │ L  N           │
              │  Shelly A      │         │  Shelly B      │
              │  2PM Gen3      │         │  2PM Gen3      │
              │  Switch-Modus  │  230 V  │  Cover-Modus   │
              │            O1 ─┼────────►┼─ SW1           │
              │            O2 ─┼──┐      │            O1 ─┼──► ESBE-Motor AUF
              │ [Plus Add-on]  │  │      │            O2 ─┼──► ESBE-Motor ZU
              └───┬───────┬────┘  │      └────────────────┘     (Motor-N an N)
                  │       │       ├──► Pumpe L  (Pumpe N an N)
                  │       │       └──► LED Pumpe (parallel zur Pumpe)
          1-Wire  │       │ ANALOG IN / GND
   DS18B20 VL, RL,│       └──► NTC 10 kΩ Außen (NYM)
   Innen (NYM)    │
```

| Klemme | Verbunden mit | Bedeutung |
|---|---|---|
| A **O1** (switch:0) | B **SW1** (input:0) | Impulse A → B, direkt, 230 V |
| A **O2** (switch:1) | Pumpe L | Pumpe EIN/AUS |
| B **O1** (Cover Open) | ESBE-Motor AUF | Mischer öffnen |
| B **O2** (Cover Close) | ESBE-Motor ZU | Mischer schließen |
| Add-on 1-Wire | DS18B20 VL, RL, Innen | gemeinsamer Bus |
| Add-on ANALOG IN / GND | NTC Außen | über `VREF+R1 OUT` gespeist |
| L / N | Signal-LED 230 V „Netz“ | Anzeige Spannung vorhanden |
| A **O2** / N | Signal-LED 230 V „Pumpe“ | parallel zur Pumpe, Anzeige Pumpe EIN |

### Signal-LEDs (230 V) – was geht und was nicht
In der Verteilerdose sind zwei 230-V-Signal-LEDs eingebaut: eine an **L** (Netz vorhanden) und eine am **Pumpenausgang** (A O2, Pumpe EIN). Beide funktionieren problemlos.

Nicht bewährt haben sich:
- **LED an der Impulsleitung A O1 → B SW1:** Mit angeschlossener LED hat der Eingang SW1 von Shelly B die Impulse nicht mehr erkannt. Ursache (gemessen): Der Eingang SW1 des 2PM Gen3 ist nicht potentialfrei, sondern führt selbst Spannung. Er schaltet bei Verbindung mit **L oder N** gleichermaßen (getestet: Brücke nach L wie nach N löst aus). Die LED zwischen Impulsleitung und N bildet bei **ausgeschaltetem** Ausgang A O1 einen Strompfad SW1 → LED → N. Der Strom durch die LED reicht dem Eingang zum Schalten. An SW1 liegen dabei ca. **40 V**, die LED glimmt schwach. SW1 sieht dann dauerhaft „ein“ und keine Flanken mehr, also auch keine Impulse. Die Impulsleitung deshalb **ohne zusätzliche Last** lassen. Die Impulse sind im Log von A und B sichtbar.
- **LEDs an den Motorausgängen B O1 (AUF) / B O2 (ZU):** Beide LEDs leuchteten bei jeder Fahrrichtung. Der ESBE-Motor verbindet die Anschlüsse AUF und ZU intern über seine Wicklungen (und ggf. den Betriebskondensator); wird eine Richtung angesteuert, liegt auch am anderen Anschluss Spannung an (parasitäre Verbindung). Eine LED zeigt daher nicht die Fahrrichtung an. Fahrrichtung und Position stehen stattdessen im Log und in der Anzeige „Mischer-Position“ (number:203).

### Impulsleitung kurz halten
Der Eingang SW1 reagiert schon auf sehr kleine Ströme nach L oder N (siehe LED-Versuch oben). Eine **lange** Leitung von A O1 zu B SW1, besonders parallel zu anderen 230-V-Adern in einem Kabel, kann über ihre Kapazität eine Spannung einkoppeln, die SW1 dauerhaft „ein“ sehen lässt. A und B deshalb in **dieselbe Dose** setzen und mit kurzer Ader verbinden (so umgesetzt). Getrennt montierte Shellys mit langer Impulsleitung sind nicht vorgesehen und nicht getestet.

### 1-Wire
Hinweis: Der Bus verträgt keine Sternverbindung mit mehreren langen Ästen (siehe „Außenfühler als NTC“). Weitere Fühler möglichst in Linie anschließen, lange Leitungen vermeiden.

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
5. Script anlegen, Inhalt von `upload/slave_B.js` einfügen, speichern, **„Run on startup“** aktivieren, starten.

## Einrichtung Shelly A (Master)
1. Plus Add-on: DS18B20 (Vorlauf, Rücklauf, Innen; Zulauf wird nicht angeschlossen) am gemeinsamen 1-Wire-Bus, Peripherie-Komponenten temperature:100…104 anlegen. Außen-NTC am Analogeingang, Peripherie `voltmeter:100` anlegen (siehe „Verdrahtung“).
2. switch:0 = Signal zu SW1 von B, switch:1 = Pumpe (änderbar über `OUT_IMPULS` / `OUT_PUMPE` in `master_A.js`). Beide Ausgänge **ohne** Auto-Aus/Auto-Ein-Timer, Einschaltzustand nach Stromausfall „aus“.
3. Script anlegen, Inhalt von `upload/master_A.js` einfügen, speichern, **„Run on startup“** aktivieren, starten.

**Upload-Fassung:** Nicht die kommentierte Quelle einfügen, sondern `upload/master_A.js` (bzw. `upload/slave_B.js`). Erzeugen mit `node tools/strip.js master_A.js`; das entfernt Kommentare, Einrückung und Leerzeilen (51 → 31 kB). Grund: Der Shelly kürzt sehr große Scripts beim Speichern (Fehler `Uncaught SyntaxError: Got EOF expected '}'`), und mJS hält den Quelltext im RAM. Nach jeder Änderung an der Quelle neu erzeugen. `upload/` ist nicht im Repository (`.gitignore`), weil eine eingecheckte Kopie unbemerkt veralten könnte.

## Fühler zuordnen (Block `SENS`)
Beim Start loggt A alle gefundenen Fühler: `Gefunden: temperature:101 addr 40:78:18:110:0:0:0:2 = 21.3 C`.
Bei neuen Fühlern: einzeln anwärmen (Hand), Zuordnung notieren und die Adresse in `master_A.js` im Block `SENS` eintragen. Aktuelle Belegung:

| Rolle | Adresse (`addr`) | Komponente | Bemerkung |
|---|---|---|---|
| Vorlauf `vl` | `40:97:238:112:0:0:0:58` | temperature:104 | |
| Rücklauf `rl` | `40:151:178:220:0:0:0:245` | temperature:103 | |
| Innen `inn` | `40:78:18:110:0:0:0:2` | temperature:101 | früher Außenfühler; ersetzt den alten Innenfühler `40:38:72:72:0:0:0:49` |
| Zulauf `zl` | `40:29:225:223:0:0:0:131` | temperature:102 | `aktiv: false` (wird nicht angeschlossen, siehe [`ANLAGE.md`](ANLAGE.md)) |
| Außen `aus` | – | voltmeter:100 | NTC, siehe unten |

Adresse genau wie im Log kopieren (Hex- oder Dezimalform wird erkannt). A sucht den Fühler **per Adresse**; die Komponenten-ID ergibt sich daraus, `cid` ist nur Ersatz, solange die Adresse ein Platzhalter mit `xx` ist. Ist eine Adresse eingetragen, aber am Add-on nicht auffindbar, gilt der Fühler als **ausgefallen** (kein Ausweichen auf `cid`); A sucht dann alle 5 min neu.

Zulauf ist mit `aktiv: false` abgeschaltet: Startposition = `start_std` (20 %), keine AUF-Endlagen-Prüfung, für die Kennlinie gilt `zl_ann`. Das bleibt so, weil der Zulauf aus dem Speicher konstant ca. 40 °C hat (siehe [`ANLAGE.md`](ANLAGE.md)). Der Code unterstützt `aktiv: true` weiterhin.

## Außenfühler als NTC am Analogeingang
Der Außenfühler ist ein NTC 10 kΩ (Nennwert B 3950) am Add-on-Voltmeter (`voltmeter:100`), nicht am 1-Wire-Bus. Kalibrierte Werte (Standard in `DEF`): `ntc_vref` 10 V, `ntc_r1` 8740 Ω, `ntc_b` 3920 (Messpunkte 0 °C = 7,92 V, 18,7 °C = 6,03 V).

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
- „Aus“: Pumpe aus, Mischer zu, Pumpenkick bleibt aktiv. Frostschutz siehe unten.
- IDs und Zuordnung stehen im Block `VK` von `master_A.js`. Falls `setup_virtual.js` Fehler meldet (Firmware-abhängig), Komponenten von Hand in der Web-UI mit genau diesen Typen und IDs anlegen; bei der Betriebsart die Optionen exakt `auto`, `komfort`, `absenkung`, `aus` nennen.

## Tischtest: Fühlerwerte simulieren (KVS `wg_sim`)
Key `wg_sim` überschreibt einzelne Fühler, z. B. `{"aus":25}` (Sommerbetrieb), `{"aus":0,"inn":3}` (Frostschutz), `{"vl":null}` (Vorlauffühler ausgefallen), `{"vl":45}` (zu warm → Mischer fährt ZU). Wird alle 30 s gelesen; Status-Log zeigt `TISCHTEST {...}`. Große Sprünge (> 10 K) werden wie echte Ausreißer erst übernommen, wenn die zweite Messung dazu passt. **Key vor dem Einbau löschen!**

## Verhalten (Kurz)
- Start A: 30 s warten (B muss bereit sein), Pumpe an, RESET (Mischer zu, 155 s) → Position 0 %, Startposition aus RL/ZL schätzen, auffahren, dann PI-Regelung alle 30 s (Totband 1 K, Soll-Rampe 0,5 K/min bei steigendem Kurven-Soll).
- Mischerschritte: 10 s bei großer, 2 s bei kleiner Abweichung. Im Feinbereich `fein_min`…`fein_max` (45–85 %) wirkt der Mischer stark (gemessen an der Anlage: unter 50 % kaum Wirkung, zwischen 50 und 72 % steigt der VL von 21 auf 40 °C, also ~1 K je 1 %); dort nur 2-s-Schritte, 10 s erst ab Stellgröße `g_fein` (15 K). Totzeit-Sperre: Läuft der VL schon um mindestens `trend` (1 K) je Regelintervall auf das Soll zu, kein weiterer Impuls und kein I-Anteil (die Wirkung eines Impulses kommt bei 11 W erst nach 10–20 min voll an).
- Start B: fährt **nicht** selbst zu (`START_REF: false`), wartet auf A. Ein Neustart nur von B verändert die Mischerposition so nicht. Kommt ein RESET, während bereits eine Komplett-Zu-Fahrt läuft, wird er nicht doppelt ausgeführt.
- Positions-Plausibilität (Toleranz `endl_tol`, Standard 3 K): Steht die Schätzung auf 0 %, aber VL liegt mehr als `endl_tol` über RL → Positionsfehler → Re-Referenz (max. 1×/h). Steht sie auf 100 %, aber VL liegt mehr als `endl_tol` unter ZL → alle 10 min AUF 2 s. `endl_tol` deckt Fühlertoleranz und Leckstrom des Mischers ab: im Betrieb Abstand VL/ZL bei ganz offenem Mischer ablesen und ca. 1 K darüber setzen.
- Heizkurve: VL-Soll = Raum-Soll + Steilheit × (Raum-Soll − Außen) + Offset + k_raum × (Raum-Soll − Innen), begrenzt 20…55 °C.
- Komfort/Absenkung nach Uhrzeit bzw. nach Betriebsart (virtuelle Komponenten); ohne Uhrzeit (kein NTP) Raum-Soll `tr_std`.
- Sommer (Außen > `heizgr` 14 °C, Hysterese 1 K): Pumpe aus, Mischer zu, Pumpenkick 60 s nach 168 h.
- Frostschutz wirkt nur, wenn die Pumpe sonst steht (Sommer, Betriebsart „Aus“, Innen zu warm); im Heizbetrieb läuft sie ohnehin.
  - Innen < `frost_i` (5 °C): sofort heizen mit Raum-Soll `tr_frost` (8 °C).
  - Außen < `frost_a` (2 °C): nur **Kontrolle**. Alle `frost_takt` (60 min) läuft die Pumpe `frost_lauf` (300 s) bei geschlossenem Mischer, jeder andere Pumpenlauf (z. B. Bodenmessung im Bodenmodus) zählt mit. Danach ist das Wasser = kälterer Wert von VL/RL. Unter `frost_w` (5 °C) heizt A mit `tr_frost`, bis das Wasser über `frost_w_aus` (8 °C) liegt; sonst Pumpe wieder aus (Log „Frostkontrolle: Wasser … ok“).
  - Ohne VL- und RL-Fühler: heizen, solange Außen zu kalt.
  - Außen- und Innengrenze je mit 1 K Hysterese.
- Fühlerfehler: Ausreißer (Sprung > `sprung`, 10 K) werden verworfen, außer die nächste Messung bestätigt den neuen Wert (echter schneller Anstieg, z. B. Mischer öffnet nach der Bodenmessung; 85,0 °C zählt nie als Bestätigung), spätestens der 5. Sprung in Folge gilt. Ungültige Werte verworfen (ungültig: kein Wert, unter −40 °C, über `max` aus `SENS` – Innen/Außen 50 °C, sonst 120 °C; fängt den DS18B20-Einschaltwert 85 °C ab), letzter gültiger Wert; Defekt-Meldung nach 5 Fehlern in Folge. Ohne Innenfühler keine Raumkorrektur, ohne Außenfühler `ta_ers`, ohne Vorlauffühler keine Mischerregelung (Pumpe an, Heartbeat).
- Re-Referenz alle 24 h (zufahren, zurück auf alte Position); an Endlagen max. 3 Schritte Auf-/Zudrücken.
- Heartbeat an B spätestens alle `hb_s` (5 min); B fährt nach 30 min ohne gültige Sequenz ZU und bleibt dort, bis wieder gültige Impulse kommen.
- Ruhephase (Sommer, Betriebsart Aus, Innen zu warm): Pumpe aus, Mischer per RESET komplett zu.
- Mischer sicher zu: Nach jeder abgeschlossenen Komplett-Zu-Fahrt (RESET, Fail-Safe) pausieren A den Heartbeat und B den Watchdog, bis wieder ein AUF-Befehl kommt – ein geschlossener Mischer braucht keine Überwachung. Geht ein RESET verloren, ist B nicht „sicher zu“ und der Watchdog schließt nach 30 min selbst.
- Innen-Abschaltung: Innen > Raum-Soll + `ti_aus` (2 K) → Ruhephase; Innen < Raum-Soll + `ti_ein` (1 K) → Heizbetrieb. Gilt auch nachts mit dem Absenk-Sollwert. Ohne Innenfühler keine Innen-Abschaltung.

## Kennlinienfahrt (Mischer-Kennlinie messen)
`{"kennlinie":1}` in `wg_cfg` → A fährt den Mischer zu (RESET), öffnet dann in `kenn_n` (10) Stufen bis 100 % und misst je Stufe `kenn_s` (240 s). Jede Minute eine Zeile `KENNLINIE: K;Pos;Sekunden;VL;RL`, am Ende je Stufe `Pos -> VL RL Anteil` und eine Zeile `KENNLINIE-TAB: 0:0,10:0,...`. Anteil = (VL − RL)/(ZL − RL), ZL = `zl_ann` (40 °C), solange kein ZL-Fühler aktiv ist. Dauer ca. 50 min, Pumpe läuft. Danach regelt A normal weiter. **Key `kennlinie` danach aus `wg_cfg` entfernen** (sonst nach jedem Neustart erneut). Abbruch: `kennlinie` auf 0 setzen.

## Bodenmodus (bodengeführt)
`{"boden":1}` in `wg_cfg` (Standard 0 = aus, dann reine VL-Heizkurve). Benötigt den RL-Fühler; fehlt er, gilt automatisch die VL-Kurve. Sinnvoll nur bei **kleiner Pumpenstufe** (große Spreizung): Dann zeigt der Rücklauf die Bodentemperatur. Auf großer Stufe gilt das nicht mehr; in dieser Anlage öffnet dann das Überströmventil hinter der Pumpe, warmes Wasser fließt direkt in den Rücklauf und RL ≈ VL. Liegt die gemessene Pumpenleistung über `p_boden` (20 W), setzt A den Bodenmodus deshalb aus und regelt nach der VL-Heizkurve (Log „Bodenmodus ausgesetzt“).

**Grundidee:** Im Beharrungszustand gleicht der Boden die Raumverluste aus: hA·(Boden − Ti) = UA·(Ti − Ta). Daraus folgt
- **Boden-Soll** = Raum-Soll + `koeff` × (Raum-Soll − Aussen) + `k_raum` × (Raum-Soll − Innen) + I-Anteil
  - `koeff` (0,75) = UA/hA, bezogen auf den RL als Bodenwert.
  - Der I-Anteil (`ki_r` 0,5 K je K·h, max. ±`ri_max` 3 K) gleicht eine dauerhafte Raumabweichung aus. Er läuft nur, solange der Boden nahe an seinem Soll ist (dann stimmt `koeff` nicht); Raum zu warm zählt höchstens mit 0,5 K (Sonne soll ihn nicht leerlaufen lassen).
- **Boden-Ist** = 10-min-Mittel des RL, frühestens `rl_min` (10 min) nach Pumpenstart (vorher steht noch Wasser aus der Leitung am Fühler). `kb` < 0 hebt den Wert um |`kb`| × Spreizung an (RL ist das kalte Schleifenende).
- **VL-Soll** = Boden-Soll + `kv` × (Boden-Soll − Raum-Soll) + `kf` × (Boden-Soll − Boden-Ist), begrenzt auf `vl_min`…`vl_max`. Der `kv`-Teil (1,0) ist die Vorsteuerung: Die nötige Spreizung wächst mit der Last. Liegt Innen über Raum-Soll (Sonne), wird `kv` linear ausgeblendet und ist bei 1 K darüber null; dann hält A nur noch das Boden-Soll und lädt den Boden nicht zusätzlich.

**Boost (Aufheizen):** Fehlen dem Boden mehr als `b_ein` (3 K) und ist Innen unter Raum-Soll, heizt A mit VL-Soll = Boden-Soll + `b_ue` (12 K) ohne Rampe. Ergibt das `zl_ann` (40 °C) oder mehr, fährt A den Mischer ganz auf („Boost voll“). Bei mildem Wetter wird der Boost so von selbst sanfter.
- Ende, wenn das Defizit unter `b_aus` (1,5 K) fällt oder Innen den Raum-Soll erreicht.
- Nach dem Ende per Defizit folgt eine **Bodenmessung**: Mischer zu (RESET), Pumpe läuft `mess_s` (900 s) weiter, danach VL ≈ RL = mittlere Bodentemperatur. Fehlen noch mehr als `b_aus`, geht der Boost mindestens `b_nach` (30 min) weiter. Danach fährt A den Mischer in einem Zug zurück: bei weiterem Boost auf die alte Stellung, sonst auf `fein_min` (unter ~50 % wirkt der Mischer kaum, das PI-Auffahren dauerte sonst ~20 min).
- Lernen: Im Boost liegt der RL über dem Boden. Aus jeder Messung nach dem Boost bestimmt A den Anteil a in RL = Boden + a × (VL − Boden) und rechnet ihn beim nächsten Boost heraus (Log „Boost-Korrektur gelernt“, gilt bis zum Script-Neustart).

**Ruhephase (Innen zu warm):** Pumpe aus, Mischer zu. Alle `mess_min` (60 min) eine Bodenmessung (Pumpe `mess_s` an, Mischer bleibt zu). Ist der Boden mehr als `b_ein` unter Soll und Innen nur noch unter Raum-Soll + `ti_aus`, schaltet A die Heizung vorzeitig wieder ein (Log „Boden … ausgekühlt“).

**Anzeige:** Status-Zeile `Boden x (Soll y, RI z) Mess m vor n min`, Zustand `Heizen … Boost`/`Boost voll`/`Bodenmessung`; Datenzeile mit `Boden_Ist;Boden_Soll` am Ende.

**Parameter:** `koeff` 0,75, `kv` 1,0, `kf` 2, `kb` 0, `ki_r` 0,5, `ri_max` 3, `rl_min` 10, `p_boden` 20, `b_ein` 3, `b_aus` 1,5, `b_ue` 12, `b_nach` 30, `mess_min` 60, `mess_s` 900. Der frühere Parameter `spreiz` entfällt.

**Simulator** (Fußbodenmodell): `node sim/sim.js bk_kurve 32` bzw. `bk_boden 32`, mit Sonne `SONNE=6`, mit anderer Pumpenleistung `PUMPE_W=29`. Ergebnis `bk_boden` gegenüber `bk_kurve` (Ta 1 °C, Komfort 16 °C): 2. Tag 08–22 Uhr Innen min 15,0 statt 13,6 °C, Mittel 15,8 statt 14,7 °C, max 16,1 °C.

## Log und Datensammlung
Status-Zeile alle 5 min, u. a. mit `VL-5min … Spr … (akt …)`:
- `VL-5min`: Vorlauf vor `lauf_min` Minuten (Standard 5) – das Wasser, das jetzt als RL zurückkommt.
- `Spr`: zeitversetzte Spreizung = VL(vor `lauf_min`) − RL(jetzt); `akt`: VL(jetzt) − RL(jetzt).
- Datenzeile `D;Uhrzeit;Uptime;VL;RL;ZL;Aussen;Innen;VL_Soll;Kurve;Raum_Soll;Pos;Pumpe;Zustand;VL_vor;Spr_zv;Spr_akt;P_Pumpe;Boden_Ist;Boden_Soll` alle `dlog_s` Sekunden (Standard 0 = aus; mit UDP-Log z. B. 60). `P_Pumpe` ist die vom Shelly gemessene Leistung am Pumpenausgang in W (zusammen mit `Spr_zv` zur Bewertung der Pumpenstufe). `Boden_Ist`/`Boden_Soll` nur im Bodenmodus, sonst `--`. Ältere Logs haben diese Spalte noch nicht; neue Felder kommen immer ans Ende.
- Dauerhafte Aufzeichnung: `node tools/udp_log.js` auf einem PC starten (Port 4444), in beiden Shellys das UDP-Debug-Log auf `<PC-IP>:4444` stellen; Dateien landen in `logs/udp_JJJJ-MM-TT.txt`.

### UDP-Log-PC einrichten (Windows)
- **Node.js** installieren, z. B. `winget install --id OpenJS.NodeJS.LTS -e`. Start im Repo-Ordner: `node tools\udp_log.js` (bzw. mit vollem Pfad `"C:\Program Files\nodejs\node.exe"`, solange `node` noch nicht im PATH ist).
- **Firewall:** eingehende Regel für UDP 4444, in einer PowerShell als Administrator:
  `netsh advfirewall firewall add rule name="Shelly UDP Log 4444" dir=in action=allow protocol=UDP localport=4444 profile=private`
  Ist das Netz als „Öffentlich“ eingestuft, greift die Regel nicht.
- **Ziel in den Shellys:** `<PC-IP>:4444`. Die Shellys akzeptieren im UDP-Debug-Log **nur eine IP, keinen Hostnamen** (getestet). Dem PC deshalb eine feste IP geben (DHCP-Reservierung im Router); ändert sie sich, beide Shellys umstellen.
- **Durchlauf sichern:** Der Logger schreibt nur, solange der Node-Prozess läuft. PC nicht in den Ruhezustand gehen lassen; bei RDP die Sitzung nur trennen, nicht abmelden (oder den Logger als Autostart/geplante Aufgabe einrichten). Sonst fehlen z. B. die Morgen-Aufheizungen.
- Für Auswertungen `dlog_s` auf 60 setzen, sonst gibt es keine `D;`-Datenzeilen.
- Die Mitschnitte `logs/udp_*.txt` und Auswertungen `logs/analyse_*.md` werden nicht eingecheckt (`.gitignore`). Rechnerspezifische Notizen gehören nach `local/` (ebenfalls ignoriert).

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
`node sim/sim.js <szenario> [stunden]` führt beide Scripts unverändert mit nachgebildeter Shelly-API, virtueller Uhr, Motor- und einfachem Hydraulikmodell aus. Szenarien: `normal`, `sommer`, `a_tot`, `b_reboot`, `b_spaet`, `vl_defekt`, `drift_zu`, `drift_auf`, `kalt`, `endlage`, `tisch`, `stoerung`, `bk_kurve`, `bk_boden` (Fußbodenmodell, siehe Bodenmodus). Am Ende werden Timer-/Call-Limits und Script-Abstürze gemeldet.

Stand: Die Anlage ist in Betrieb. Änderungen am Code vor dem Aufspielen im Simulator prüfen.
