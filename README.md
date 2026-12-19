# heizkreisReglerShelly

Witterungs- und raumtemperaturgeführter Heizkreisregler (Mischerkreis, Fußbodenheizung) für einen Wintergarten, gebaut auf **zwei Shelly 2PM Gen3** mit Shelly-Scripts (mJS).

## Autonom und robust

- **Kein Controller:** keine Zentrale, kein Home Assistant, keine SPS, keine Cloud. Die Regelung läuft vollständig auf den beiden Shellys.
- **Regelung ohne Netzwerk:** Die Shellys verständigen sich über eine direkte 230-V-Leitung (Ausgang O1 von A → Eingang SW1 von B), nicht über WLAN.
- **Ziel ist Stabilität:** Netzwerkausfall, instabiles WLAN oder ein Router-Neustart beeinflussen die Heizung nicht. WLAN wird für Einrichtung, Bedienung und Beobachtung gebraucht (Scripts aufspielen, Sollwerte ändern, Log ansehen), nicht für die Regelung.
- **Uhrzeit:** bleibt bei WLAN-Ausfall erhalten. Fällt zusätzlich der Strom aus, ist sie bis zur nächsten NTP-Synchronisation weg. Die Anlage heizt dann mit festem Raum-Sollwert weiter, nur ohne Komfort-/Absenkzeiten.

## Aufbau

```
Fühler (DS18B20, NTC)
        │
        ▼
+------------------------+   Impulse    +------------------------+
| Shelly A (Master)      |  switch:0 -> | Shelly B (Slave)       |
| 2PM Gen3 + Plus Add-on | ------------>| 2PM Gen3, Cover-Modus  |
| master_A.js            |     SW1      | slave_B.js             |
| Heizkurve, PI-Regler   |              | Mischer AUF / ZU       |
| switch:1 -> Pumpe      |              | 30-min-Watchdog        |
+------------------------+              +------------------------+
```

- **Shelly A** misst Vorlauf, Rücklauf, Innen (DS18B20 am 1-Wire-Bus) und Außen (NTC 10 kΩ am Analogeingang), berechnet das Vorlauf-Soll aus der Heizkurve und regelt per PI-Regler. Außerdem schaltet A die Pumpe.
  Außen hängt ein NTC statt eines DS18B20, weil zwei lange NYM-Äste in Sternverbindung den 1-Wire-Bus instabil machten (Details in der [ausführlichen Doku](wintergarten_heizung_README.md#außenfühler-als-ntc-am-analogeingang)).
- **Shelly B** steuert den Mischermotor (ESBE, 3-Punkt AUF/ZU). A gibt die Befehle über ein einfaches Impulsprotokoll an den Eingang SW1 von B weiter (kurz/lang, z. B. „AUF 2 s“, „ZU 10 s“, „RESET“, Heartbeat). Bleibt der Heartbeat 30 min aus, fährt B den Mischer zu (Fail-Safe).

**Warum zwei Shellys?** Gebraucht werden drei Ausgänge: Pumpe sowie AUF und ZU für den Mischermotor. Ein 2PM hat nur zwei. A und B bilden daher zusammen **ein Gerät** (gemeinsame Dose, kurze Verbindung) und sind nur aufgeteilt, weil es keinen passenden Shelly mit drei Ausgängen gibt.

Hardware: 2× Shelly 2PM Gen3 (A im Switch-Modus mit Shelly Plus Add-on, B im Cover-Modus) in einer Verteilerdose 180 × 90 mm, Pumpe HST EP 25-60 (betrieben mit ca. 11 W; ab der 29-W-Stufe öffnet das Überströmventil hinter der Pumpe), ESBE-Mischermotor. Versorgung aus einem großen Speicher mit mechanischer 40-°C-Begrenzung; ein Zulauf-Fühler wird deshalb nicht verwendet. Verdrahtung, Fühler-Einbauorte und Schaltskizze stehen in der [ausführlichen Doku](wintergarten_heizung_README.md#verdrahtung), die Einrichtung des Log-PCs unter [UDP-Log-PC einrichten](wintergarten_heizung_README.md#udp-log-pc-einrichten-windows). Hydraulik, Fühlermontage und Betriebserfahrungen dieser konkreten Anlage stehen in [`ANLAGE.md`](ANLAGE.md).

## Funktionen

- Heizkurve mit Raumkorrektur, Komfort-/Absenkzeiten, Betriebsarten Automatik / Komfort / Absenkung / Aus
- Sommerabschaltung, Frostschutz, Pumpenkick
- Innen-Abschaltung bei zu warmem Raum
- Optionaler bodengeführter Modus (Boden-Soll aus Raumbilanz, Boost beim Aufheizen, Bodenmessung bei geschlossenem Mischer)
- Täglicher Referenzlauf des Mischers, Plausibilitätsprüfung der Mischerposition über VL/RL/ZL
- Fehlertoleranz bei Fühlern (Ausreißer, Ausfall, DS18B20-Einschaltwert 85 °C)
- Bedienung über virtuelle Komponenten auf der Geräteseite bzw. in der Shelly-App
- Parameter persistent im KVS (`wg_cfg`), Tischtest per `wg_sim`
- Kennlinienfahrt zum Ausmessen des Mischers
- Datenlog per UDP-Debug-Log auf einen PC

## Dateien

| Datei | Zweck |
|---|---|
| `master_A.js` | Script für Shelly A (Regler) |
| `slave_B.js` | Script für Shelly B (Mischerantrieb) |
| `setup_virtual.js` | Einmalig auf A: legt die virtuellen Bedienkomponenten an |
| `kvs_produktiv.js` | Einmalig auf A: stellt die KVS-Werte für den Produktivbetrieb ein |
| `sim/sim.js` | Simulator: führt beide Scripts auf dem PC aus (Node.js) |
| `tools/udp_log.js` | Empfängt das UDP-Debug-Log beider Shellys und schreibt Tagesdateien |
| `logs/` | Mitschnitte aus dem Betrieb (UDP-Logs und Auswertungen werden nicht eingecheckt) |
| [`ANLAGE.md`](ANLAGE.md) | Diese konkrete Anlage: Hydraulik, Fühlermontage, Pumpe, Parameterversuche |
| [`wintergarten_heizung_README.md`](wintergarten_heizung_README.md) | **Ausführliche Doku**: Einrichtung, Verdrahtung, Fühler, Parameter, Bedienung, Testablauf |

## Schnellstart

### Script hochladen

Auf den Shelly kommt **nicht** die kommentierte Quelle, sondern eine Fassung ohne Kommentare. Das vollständige `master_A.js` (~51 kB) schneidet der Shelly beim Speichern ab (`Uncaught SyntaxError: Got EOF expected '}'`), außerdem hält mJS den Quelltext im RAM. Die Upload-Fassung liegt nicht im Repository, sie wird lokal erzeugt (Node.js nötig):

```
node tools/strip.js master_A.js
node tools/strip.js slave_B.js
```

Das schreibt `upload/master_A.js` (~31 kB) und `upload/slave_B.js`. Deren Inhalt in der Web-UI des Shelly ins Script einfügen und speichern. Eigene Anpassungen (z. B. Fühleradressen im Block `SENS`) immer in der Quelle machen und danach neu erzeugen. Speicher prüfen: `http://<IP>/rpc/Script.GetStatus?id=<n>` (die Nummer liefert `/rpc/Script.List`). Nach einigen Stunden Betrieb sollten noch mindestens ~4 kB Abstand zwischen `mem_peak` und `mem_used + mem_free` liegen.

### Einrichtung

1. **Shelly B**: Profil Cover, Laufzeit 150 s, Eingang „detached“ / Schalter. Script anlegen, Inhalt von `upload/slave_B.js` einfügen, „Run on startup“ aktivieren, starten.
2. **Shelly A**: Plus Add-on mit Fühlern anschließen. Script anlegen, Inhalt von `upload/master_A.js` einfügen, „Run on startup“ aktivieren, starten.
3. Im Log von A die Fühleradressen ablesen (`Gefunden: temperature:10x addr ...`), im Block `SENS` von `master_A.js` eintragen, Upload-Fassung neu erzeugen und erneut einfügen.
4. Optional `setup_virtual.js` auf A einmal ausführen (Bedienung über die Geräteseite), danach löschen.

Die Details stehen in der [ausführlichen Doku](wintergarten_heizung_README.md).

## Simulator

Voraussetzung ist Node.js.

```
node sim/sim.js <szenario> [stunden]
```

Szenarien: `normal`, `sommer`, `a_tot`, `b_reboot`, `b_spaet`, `vl_defekt`, `drift_zu`, `drift_auf`, `kalt`, `endlage`, `tisch`, `stoerung`, `bk_kurve`, `bk_boden`.

## Lizenz und Hinweis

[MIT-Lizenz](LICENSE). Privates Bastelprojekt, Nutzung auf eigene Gefahr. Arbeiten an der Netzspannung (230 V) nur durch eine Elektrofachkraft.
