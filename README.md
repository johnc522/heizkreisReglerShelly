# heizkreisReglerShelly

Witterungs- und raumtemperaturgeführter Heizkreisregler (Mischerkreis) für einen Wintergarten, gebaut auf **zwei Shelly 2PM Gen3** mit Shelly-Scripts (mJS). Eine Zentrale (SPS, Home Assistant o. Ä.) ist nicht nötig: Die Regelung läuft komplett auf den Geräten und funktioniert auch ohne Internet.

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

- **Shelly A** misst Vorlauf, Rücklauf, (Zulauf), Innen (DS18B20 am 1-Wire-Bus) und Außen (NTC 10 kΩ am Analogeingang), berechnet das Vorlauf-Soll aus der Heizkurve und regelt per PI-Regler. Außerdem schaltet A die Pumpe.
  Außen hängt ein NTC statt eines DS18B20, weil zwei lange NYM-Äste in Sternverbindung den 1-Wire-Bus instabil machten (Details in der [ausführlichen Doku](wintergarten_heizung_README.md#außenfühler-als-ntc-am-analogeingang)).
- **Shelly B** steuert den Mischermotor. A gibt die Befehle über ein einfaches Impulsprotokoll an den Eingang SW1 von B weiter (kurz/lang, z. B. „AUF 2 s“, „ZU 10 s“, „RESET“, Heartbeat). Bleibt der Heartbeat 30 min aus, fährt B den Mischer zu (Fail-Safe).

## Funktionen

- Heizkurve mit Raumkorrektur, Komfort-/Absenkzeiten, Betriebsarten Automatik / Komfort / Absenkung / Aus
- Sommerabschaltung, Frostschutz, Pumpenkick
- Innen-Abschaltung bei zu warmem Raum
- Optionaler Bodenmodus (Kaskade über die Rücklauf-/Bodentemperatur)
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
| `logs/` | Mitschnitte aus dem Betrieb |
| [`wintergarten_heizung_README.md`](wintergarten_heizung_README.md) | **Ausführliche Doku**: Einrichtung, Verdrahtung, Fühler, Parameter, Bedienung, Testablauf |

## Schnellstart

1. **Shelly B**: Profil Cover, Laufzeit 150 s, Eingang „detached“ / Schalter. `slave_B.js` als Script anlegen, „Run on startup“ aktivieren, starten.
2. **Shelly A**: Plus Add-on mit Fühlern anschließen. `master_A.js` als Script anlegen, „Run on startup“ aktivieren, starten.
3. Im Log von A die Fühleradressen ablesen (`Gefunden: temperature:10x addr ...`) und im Block `SENS` von `master_A.js` eintragen.
4. Optional `setup_virtual.js` auf A einmal ausführen (Bedienung über die Geräteseite), danach löschen.

Die Details stehen in der [ausführlichen Doku](wintergarten_heizung_README.md).

## Simulator

Voraussetzung ist Node.js.

```
node sim/sim.js <szenario> [stunden]
```

Szenarien: `normal`, `sommer`, `a_tot`, `b_reboot`, `b_spaet`, `vl_defekt`, `drift_zu`, `drift_auf`, `kalt`, `endlage`, `tisch`, `stoerung`, `bk_kurve`, `bk_boden`.

## Hinweis

Privates Bastelprojekt, Nutzung auf eigene Gefahr. Arbeiten an der Netzspannung (230 V) nur durch eine Elektrofachkraft.
