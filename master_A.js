// =====================================================================
// Wintergarten-Heizung  -  Shelly A (2PM Gen3 + Plus Add-on)  -  MASTER
// ---------------------------------------------------------------------
// Ausgaenge siehe OUT_PUMPE / OUT_IMPULS unten (Standard: switch:1 = Pumpe,
// switch:0 = Impulsausgang -> Eingang SW1 (input:0) von Shelly B)
// 5x DS18B20 am Add-on: Vorlauf, Ruecklauf, Zulauf, Aussen, Innen
// Laeuft komplett offline (kein WLAN/NTP noetig). "Run on startup" aktivieren!
// Nur mJS-sichere Konstrukte (var, function, for, Timer.set, Shelly.call).
// =====================================================================

// ---------------------------------------------------------------------
// 1) FUEHLER-ADRESSEN  >>> HIER EINTRAGEN <<<
//    addr: 1-Wire-Adresse genau so, wie sie im Log beim Start erscheint
//          ("Gefunden: temperature:10x addr ...") bzw. in der Shelly-App.
//          Solange "xx" enthalten ist, wird die Adresse ignoriert und
//          die feste Komponenten-ID "cid" (100..104) verwendet.
//    cid:  Ersatz-Zuordnung zur Add-on-Komponente temperature:<cid>
//    max:  hoechster plausibler Wert [C], darueber gilt die Messung als Fehler
//    aktiv: false = Fuehler noch nicht in Betrieb -> wird ignoriert (Wert "--"),
//           keine Fehlermeldungen. Ohne RL/ZL: Startposition = start_std,
//           keine Endlagen-Plausibilitaet.
//    ntc:  Komponente des Add-on-Voltmeters (z.B. "voltmeter:100") -> Fuehler ist
//          ein NTC am Analogeingang statt DS18B20 (addr/cid werden ignoriert).
//          Kennwerte ntc_* im Block DEF. Zurueck auf DS18B20: ntc-Eintrag entfernen.
// ---------------------------------------------------------------------
var SENS = {
  vl:  { aktiv: true,  addr: "40:97:238:112:0:0:0:58",   cid: 104, name: "Vorlauf",   max: 120 },
  rl:  { aktiv: true,  addr: "40:151:178:220:0:0:0:245", cid: 103, name: "Ruecklauf", max: 120 },
  zl:  { aktiv: false, addr: "40:29:225:223:0:0:0:131",  cid: 102, name: "Zulauf",    max: 120 },
  aus: { aktiv: true,  ntc: "voltmeter:100", addr: "28:xx:xx:xx:xx:xx:xx:04", cid: -1, name: "Aussen", max: 50 },
  inn: { aktiv: true,  addr: "40:78:18:110:0:0:0:2",     cid: 101, name: "Innen",     max: 50 }
};

// Ausgaenge von Shelly A (Nummer wie in der Web-UI: switch:0 / switch:1)
var OUT_IMPULS = 0;   // Impulse -> Eingang SW1 von Shelly B
var OUT_PUMPE = 1;    // Umwaelzpumpe

// Virtuelle Komponenten = Bedienung/Anzeige auf der Web-Seite des Shelly.
// Anlegen: einmalig Script "setup_virtual.js" auf A ausfuehren (siehe README).
// Fehlt eine Komponente oder ist ihr Wert ungueltig, gilt der Wert aus
// KVS "wg_cfg" bzw. der Standardwert aus DEF -> Heizung laeuft trotzdem.
var VK = {
  tr_komf: "number:200",  // Raum-Soll Komfort [C]
  tr_abs:  "number:201",  // Raum-Soll Absenkung [C]
  t_komf:  "text:200",    // Beginn Komfort "HH:MM"
  t_abs:   "text:201",    // Beginn Absenkung "HH:MM"
  betrieb: "enum:200",    // Betriebsart: auto | komfort | absenkung | aus
  a_vl:    "number:202",  // Anzeige: Vorlauf-Soll [C]
  a_pos:   "number:203",  // Anzeige: Mischerposition [%]
  a_txt:   "text:202",    // Anzeige: Zustand
  a_aus:   "number:204"   // Anzeige: Aussentemperatur (z.B. aus NTC berechnet) [C]
};

// ---------------------------------------------------------------------
// 2) PARAMETER (Standardwerte). Abweichungen per KVS-Key "wg_cfg" als
//    JSON setzen, nur geaenderte Werte, z.B. {"steil":0.6,"tr_komf":21}
//    (KVS-Werte sind auf ca. 250 Zeichen begrenzt -> nur Abweichungen!)
// ---------------------------------------------------------------------
var DEF = {
  steil: 0.5,       // Heizkurven-Steilheit
  offs: 0,          // Parallelverschiebung Heizkurve [K]
  vl_min: 20,       // Vorlauf-Soll Minimum [C]
  vl_max: 38,       // Vorlauf-Soll Maximum [C] (Speicher-Begrenzer liefert max. ca. 40 C)
  k_raum: 1.0,      // Raumkorrektur-Faktor [K Vorlauf je K Raumabweichung]
  tr_komf: 16,      // Raum-Soll Komfort [C]
  tr_abs: 13,       // Raum-Soll Absenkung [C]
  tr_std: 16,       // Raum-Soll ohne gueltige Uhrzeit [C] (= Tag)
  t_komf: "06:00",  // Beginn Komfort (HH:MM)
  t_abs: "22:00",   // Beginn Absenkung (HH:MM)
  ta_ers: 5,        // Ersatz-Aussentemperatur bei Fuehlerausfall [C]
  heizgr: 14,       // Heizgrenze: Aussen darueber -> Sommerbetrieb [C]
  heizgr_hy: 1,     // Hysterese Heizgrenze [K]
  frost_a: 2,       // Frostschutz: Aussen darunter -> Kontrolllaeufe, wenn die Pumpe sonst steht [C]
  frost_i: 5,       // Frostschutz: Wintergarten darunter -> sofort heizen [C]
  frost_takt: 60,   // Kontrolllauf alle ... min (jeder Pumpenlauf, z.B. Bodenmessung, zaehlt mit)
  frost_lauf: 300,  // Kontrolllauf-Dauer [s]: danach steht Wasser aus dem Boden an VL/RL
  frost_w: 5,       // Wasser (kaelterer von VL/RL) darunter -> Frostschutz heizt [C]
  frost_w_aus: 8,   // ... bis das Wasser wieder darueber liegt [C]
  tr_frost: 8,      // Raum-Soll bei Frostschutz (Sommer, Aus, Innen zu warm) [C]
  tr_max: 22,       // hoechster zulaessiger Raum-Soll (Bedienung/wg_cfg), darueber ignoriert [C]
  ti_aus: 2,        // Innen-Abschaltung: Innen ueber Raum-Soll + ti_aus -> Heizung aus [K] (klein: Fussboden ist traege)
  ti_ein: 1,        // ... wieder ein, wenn Innen unter Raum-Soll + ti_ein [K]
  kp: 1.0,          // P-Anteil [s Motorlaufzeit je K]
  ki: 0.1,          // I-Anteil [s je K*min] (klein: VL-Fuehler auf Verbundrohr reagiert traege)
  i_max: 20,        // Begrenzung Integrator [K*min]
  tb: 1.0,          // Totband [K]
  fein_min: 45,     // Feinbereich Mischer [%]: hier wirkt der Mischer stark (1 K VL je 1 %) ...
  fein_max: 85,     // ... dort nur 2-s-Schritte, ausser die Abweichung ist groesser als g_fein
  g_fein: 15,       // 10-s-Schritt im Feinbereich erst ab dieser Stellgroesse [K]
  trend: 1.0,       // VL laeuft schon um >= trend K je Intervall aufs Soll zu -> kein Impuls (Totzeit) [K]
  rampe: 0.5,       // max. Anstieg Vorlauf-Soll [K/min]
  int_s: 60,        // Regelintervall [s] (60: Fuehler braucht Zeit, die Mischerbewegung zu sehen)
  hb_s: 600,        // Heartbeat an B spaetestens alle ... [s] (deutlich unter Watchdog 30 min)
  lauf_s: 120,      // Motorlaufzeit ZU->AUF [s]
  ref_s: 155,       // Dauer Referenzfahrt (> maxtime von B) [s]
  reref_h: 24,      // Re-Referenzierung alle ... Stunden (0 = aus)
  kick: true,       // Pumpenkick im Sommer
  kick_h: 168,      // Pumpenkick nach ... Stunden Stillstand
  kick_s: 60,       // Dauer Pumpenkick [s]
  start_max: 60,    // max. geschaetzte Startposition [%]
  start_std: 20,    // Startposition ohne Mischdaten [%]
  sprung: 10,       // max. Sprung zwischen zwei Messungen [K]
  start_s: 30,      // Wartezeit nach Start, bis Script B sicher laeuft [s]
  endl_tol: 3,      // Endlagen-Toleranz: VL-RL bzw. ZL-VL darueber -> Mischer nicht in Endlage [K]
                    // (Fuehlertoleranz, Leckstrom Mischer; Wert = Abstand VL/ZL bei offenem Mischer + 1 K)
  vk: true,         // virtuelle Komponenten lesen/schreiben (false = aus, nur wg_cfg/DEF)
  ntc_vref: 10,     // NTC: Spannung an VREF+R1 OUT ohne Last [V] (gemessen: 10,0)
  ntc_r1: 8740,     // NTC: Vorwiderstand R1 im Add-on [Ohm] (kalibriert: 0 C = 7,92 V, 18,7 C = 6,03 V)
  ntc_r25: 10000,   // NTC: Nennwiderstand bei 25 C [Ohm]
  ntc_b: 3920,      // NTC: B-Wert [K] (kalibriert; Haendlerangabe "3590" ist Zahlendreher von 3950)
  ntc_korr: 0,      // NTC: Korrektur (wird addiert) [K]
  dlog_s: 0,        // Datenzeile "D;..." fuer Auswertung alle ... s (0 = aus, z.B. 60 mit UDP-Log)
  lauf_min: 5,      // Laufzeit des Wassers VL -> Boden -> RL [min] fuer zeitversetzte Spreizung (1..10)
  // Bodenmodus (bodengefuehrt): Boden-Soll aus Raumbilanz, Boden-Ist aus RL
  // (nur sinnvoll bei kleiner Pumpenstufe mit grosser Spreizung, benoetigt RL-Fuehler)
  boden: 0,         // 0 = aus (VL-Heizkurve), 1 = an
  koeff: 0.75,      // Boden-Soll = Raum-Soll + koeff * (Raum-Soll - Aussen) + Raumkorrektur
  kv: 1.0,          // VL-Vorsteuerung = Boden-Soll + kv * (Boden-Soll - Raum-Soll)
  kf: 2,            // VL-Soll += kf * (Boden-Soll - Boden-Ist) [K/K]
  kb: 0,            // Boden-Ist = RL - kb * Spreizung (0 = Boden gleich RL; negativ = RL + |kb| * Spr)
  ki_r: 0.5,        // Raumkorrektur I-Anteil [K Boden je K Raum und Stunde] (nur bei Boden nahe Soll)
  ri_max: 3,        // Begrenzung Raumkorrektur I-Anteil [K]
  rl_min: 10,       // RL gilt erst ... min nach Pumpenstart als Bodenwert (stehendes Wasser)
  p_boden: 20,      // Pumpenleistung darueber -> Bodenmodus aus, VL-Heizkurve [W] (grosse Stufe: Ueberstroemventil offen, RL ~ VL)
  b_ein: 3,         // Boost ein: Boden-Soll - Boden-Ist ueber ... [K] (und Innen unter Raum-Soll)
  b_aus: 1.5,       // Boost aus: Boden-Soll - Boden-Ist unter ... [K] -> Bodenmessung
  b_ue: 12,         // Boost-VL = Boden-Soll + b_ue; ab zl_ann -> Mischer ganz auf [K]
  b_nach: 30,       // nach Bodenmessung mit Rest-Defizit: Boost mind. ... min weiter
  mess_min: 60,     // Ruhephase (Innen zu warm): Bodenmessung alle ... min
  mess_s: 900,      // Dauer Bodenmessung: Mischer zu, Pumpe an, danach VL ~ RL = Bodenmittel [s]
  // Kennlinienfahrt (Messung der Mischer-Kennlinie), Start mit {"kennlinie":1} in wg_cfg
  kennlinie: 0,     // 1 = Kennlinienfahrt starten (danach Key wieder entfernen!)
  kenn_n: 10,       // Anzahl Stufen von 0 bis 100 %
  kenn_s: 240,      // Messzeit je Stufe [s]
  zl_ann: 40        // angenommene Zulauftemperatur, solange kein ZL-Fuehler aktiv ist [C]
};
var KVS_KEY = "wg_cfg";
// Tischtest: KVS-Key "wg_sim" ueberschreibt Fuehlerwerte, z.B. {"aus":22,"vl":null}
// (Zahl = simulierter Wert, null = Fuehler ausgefallen). Vor dem Einbau LOESCHEN!
var SIM_KEY = "wg_sim";

// ---------------------------------------------------------------------
// 3) IMPULS-PROTOKOLL (muss zu slave_B.js passen)
// ---------------------------------------------------------------------
var P_K = 1;        // kurzer Impuls [s]
var P_L = 3;        // langer Impuls [s]
var P_GAP = 1;      // Pause zwischen Impulsen [s]
var P_END = 2;      // Sequenz-Ende-Erkennung bei B (C.END_MS) [s]
var P_RESERVE = 4;  // Reserve nach Ausfuehrung bei B: 0,5 Nachlauf + 1 Pause + 1 Richtungswechsel + 1,5 Puffer [s]
var CODES = {
  AUF_K: { p: [P_K],               dir: 1,  mv: 2,  txt: "AUF 2 s" },
  ZU_K:  { p: [P_K, P_K],          dir: -1, mv: 2,  txt: "ZU 2 s" },
  HB:    { p: [P_L],               dir: 0,  mv: 0,  txt: "Heartbeat" },
  AUF_G: { p: [P_L, P_L],          dir: 1,  mv: 10, txt: "AUF 10 s" },
  ZU_G:  { p: [P_L, P_L, P_L],     dir: -1, mv: 10, txt: "ZU 10 s" },
  RESET: { p: [P_L, P_L, P_L, P_L], dir: -1, mv: 0, reset: true, txt: "RESET (komplett zu)" }
};
var Q_MAX = 20;

// ---------------------------------------------------------------------
// Laufzeit-Variablen
// ---------------------------------------------------------------------
var CFG = {};
var F = {};               // Filterzustand je Fuehler
var Q = [];               // Sende-Warteschlange (Code-Namen)
var txBusy = false;
var lastTx = 0;
var modus = "INIT";       // INIT | REF | RUN
var refFertig = false;
var restorePos = null;
var pos = 0;              // geschaetzte Mischerposition 0..100 %
var integ = 0;
var uebCnt = 0;           // Zaehler Ueberfahren an Endlage
var vlSoll = null;        // gerampter Vorlauf-Soll
var vlZiel = null;        // Vorlauf-Soll aus Heizkurve
var sommer = false;
var heizen = true;
var zuGefahren = false;
var pumpOn = null;
var lastPumpRun = 0;
var kickBis = 0;
var lastCtrl = 0;
var lastRef = 0;
var lastCfgLoad = 0;
var lastStatus = 0;
var vlWarn = false;
var raumTxt = "";
var M = {};               // letzte Messwerte fuer Status
var SIM = null;           // Tischtest-Werte aus KVS "wg_sim" (null = aus)
var lastEndl = 0;         // letzte Endlagen-Plausibilitaetsaktion
var endlTxt = "";
var V = {};               // wirksame Bedienwerte (virtuelle Komponente oder wg_cfg)
var vkWarn = {};          // bereits gemeldete ungueltige Bedienwerte
var ANZ = {};             // zuletzt geschriebene Anzeigewerte
var frostAktiv = false;    // Frostschutz heizt (Pumpe an, Raum-Soll tr_frost)
var kaltAktiv = false, innenFrost = false, frostKontr = 0;
var trAkt = null;         // aktueller Raum-Soll (fuer Status)
var kurveVL = null;       // VL aus der Heizkurve (vor Bodenkorrektur)
var bodenIst = null, bodenSoll = null;   // Bodenmodus (nur wenn aktiv)
var boost = false, boostVoll = false, boostMin = 0;   // Boost (Aufheizen), voll = Mischer ganz auf
var boostA = 0;           // gelernt: RL = Boden + boostA * (VL - Boden) im Boost (aus Bodenmessung)
var boostEnd = null;      // [RL-Mittel, VL] bei Boost-Ende fuer das Lernen von boostA
var mess = null;          // laufende Bodenmessung { grund, zu, ab }
var bodenMess = null, bodenMessT = 0;   // letztes gemessenes Bodenmittel
var bodenRI = 0;          // Raumkorrektur I-Anteil [K]
var bodenAus = false;     // Bodenmodus wegen grosser Pumpenstufe ausgesetzt
var pumpAn = 0;           // Zeitpunkt Pumpe EIN
var RLH = [];             // RL-Werte [t, RL] fuer gleitendes Mittel (max. 12)
var kenn = null;          // Zustand der Kennlinienfahrt
var kennGemacht = false;  // Kennlinienfahrt in diesem Script-Lauf schon erledigt
var innenWarm = false;     // Innen-Abschaltung aktiv
var zuSicher = false;      // Mischer per RESET sicher zu, seitdem kein AUF -> keine Heartbeats noetig

function log(s) { print("[WG-A] " + s); }
function now() { return Shelly.getUptimeMs() / 1000; }
function r1(x) { if (x === null || x === undefined) return "--"; return "" + (Math.round(x * 10) / 10); }
function clamp(x, a, b) { if (x < a) return a; if (x > b) return b; return x; }
// Shelly-JS kennt kein Array.shift() -> neues Array ohne erstes Element
function ohneErstes(a) { var r = [], i; for (i = 1; i < a.length; i++) r.push(a[i]); return r; }
// NaN-Test ohne isNaN() (NaN ist als einziger Wert ungleich sich selbst)
function keineZahl(v) { return v !== v; }

// ---------------------------------------------------------------------
// Konfiguration aus KVS laden und mit Standardwerten zusammenfuehren
// ---------------------------------------------------------------------
// KVS-Wert tolerant in ein Objekt wandeln. Je nach Eingabeweg (Browser-URL,
// Script) kommt der Wert als Objekt, als JSON-Text, doppelt verpackt
// ("{\"a\":1}") oder mit stehengebliebenen Backslashes an.
function ohneBackslash(t) {
  var p = t.split("\\"), r = "", i;
  for (i = 0; i < p.length; i++) r = r + p[i];
  return r;
}
function jsonWert(v) {
  var i, t;
  for (i = 0; i < 3; i++) {
    if (v !== null && typeof v === "object") return v;
    if (typeof v !== "string") return null;
    t = v;
    try { v = JSON.parse(t); }
    catch (e) {
      try { v = JSON.parse(ohneBackslash(t)); } catch (e2) { return null; }
    }
  }
  return (v !== null && typeof v === "object") ? v : null;
}

function loadCfg(erstesMal, cb) {
  Shelly.call("KVS.Get", { key: KVS_KEY }, function (res, err) {
    var s = null;
    if (err === 0 && res && res.value !== undefined && res.value !== null) s = jsonWert(res.value);
    if (s === null && err === 0 && res && res.value) {
      log("KVS '" + KVS_KEY + "' ist kein gueltiges JSON -> Standardwerte. Gespeichert ist: " + ("" + res.value).slice(0, 120));
    }
    var c = {};
    var k, n = 0, alt = JSON.stringify(CFG);
    for (k in DEF) {
      c[k] = DEF[k];
      if (s !== null && typeof s === "object" && s[k] !== undefined && typeof s[k] === typeof DEF[k]) {
        c[k] = s[k];
        n++;
      }
    }
    if (c.int_s < 10) c.int_s = 10;
    if (c.hb_s > 1200) c.hb_s = 1200;   // immer deutlich unter 30 min Watchdog
    if (c.lauf_s < 10) c.lauf_s = 10;
    if (c.tr_komf > c.tr_max || c.tr_komf < 5) { if (erstesMal) log("wg_cfg: tr_komf " + c.tr_komf + " ausserhalb 5.." + c.tr_max + " -> " + DEF.tr_komf); c.tr_komf = DEF.tr_komf; }
    if (c.tr_abs > c.tr_max || c.tr_abs < 5) { if (erstesMal) log("wg_cfg: tr_abs " + c.tr_abs + " ausserhalb 5.." + c.tr_max + " -> " + DEF.tr_abs); c.tr_abs = DEF.tr_abs; }
    if (c.tr_std > c.tr_max || c.tr_std < 5) c.tr_std = DEF.tr_std;
    CFG = c;
    if (erstesMal) {
      log("Parameter geladen (" + n + " aus KVS, Rest Standard)");
      if (err !== 0) {
        Shelly.call("KVS.Set", { key: KVS_KEY, value: "{}" });
        log("KVS-Key '" + KVS_KEY + "' angelegt (leer = Standardwerte)");
      }
    } else if (alt !== JSON.stringify(CFG)) {
      log("Parameter geaendert (" + n + " aus KVS)");
    }
    if (cb) cb();
  });
}

// Tischtest-Werte laden (wirken ab dem naechsten Regelzyklus)
function loadSim() {
  Shelly.call("KVS.Get", { key: SIM_KEY }, function (res, err) {
    var s = null;
    if (err === 0 && res && typeof res.value === "string") {
      try { s = JSON.parse(res.value); } catch (e) { s = null; }
      if (s !== null && typeof s !== "object") s = null;
    }
    if (s !== null && SIM === null) log("TISCHTEST: KVS '" + SIM_KEY + "' aktiv " + res.value + "  (vor Einbau loeschen!)");
    if (s === null && SIM !== null) log("TISCHTEST beendet, echte Fuehlerwerte");
    SIM = s;
  });
}

// ---------------------------------------------------------------------
// Fuehler-Zuordnung ueber 1-Wire-Adressen (SensorAddon.GetPeripherals)
// ---------------------------------------------------------------------
// Adressen werden exakt verglichen (so wie im Log); Hex-Form wird zusaetzlich umgerechnet
function normAddr(a) { return "" + a; }
function hexToDec(a) {
  var p = a.split(":"), o = "", i, v;
  for (i = 0; i < p.length; i++) {
    v = parseInt(p[i], 16);
    if (keineZahl(v)) return "";
    o = o + (i > 0 ? ":" : "") + v;
  }
  return o;
}
function addrOk(a) { return typeof a === "string" && a.length > 0 && a.indexOf("x") < 0; }

// Zuordnung Rolle -> temperature:<id>.
// Ist eine Adresse eingetragen, wird NIE auf die Ersatz-ID ausgewichen:
// nicht gefunden = Fuehler fehlt (cid -1), sonst koennte z.B. der Innenfuehler
// als Vorlauf gelesen werden. Fehlende Fuehler werden alle 5 min neu gesucht.
var lastMap = 0;
function fehlendeFuehler() {
  var r, n = 0;
  for (r in SENS) if (SENS[r].aktiv && !SENS[r].ntc && SENS[r].cid < 0) n++;
  return n;
}
function mapSensors(wiederholt, cb) {
  lastMap = now();
  Shelly.call("SensorAddon.GetPeripherals", {}, function (res, err) {
    var list = (err === 0 && res && res.ds18b20) ? res.ds18b20 : null;
    var r, k, s, a, d, pa, neu, st;
    if (!wiederholt) {
      if (list === null) {
        log("Add-on-Peripherie nicht lesbar (Fehler " + err + ")");
      } else {
        for (k in list) {
          st = Shelly.getComponentStatus(k);
          log("Gefunden: " + k + " addr " + list[k].addr + " = " + r1(st ? st.tC : null) + " C");
        }
      }
    }
    for (r in SENS) {
      s = SENS[r];
      if (!wiederholt) F[r] = { last: null, err: 0, jump: 0, cand: null, defekt: false };
      if (!s.aktiv) {
        if (!wiederholt) log("Fuehler " + s.name + " nicht aktiv (SENS.aktiv = false) -> ignoriert");
        continue;
      }
      if (s.ntc) {
        if (!wiederholt) log("Fuehler " + s.name + " -> " + s.ntc + " (NTC am Analogeingang, B " + CFG.ntc_b + ", R1 " + CFG.ntc_r1 + ", Vref " + CFG.ntc_vref + ")");
        continue;
      }
      if (!addrOk(s.addr)) {
        if (!wiederholt) log("Fuehler " + s.name + " -> temperature:" + s.cid + " (Adresse noch Platzhalter, Ersatz-ID)");
        continue;
      }
      neu = -1;
      if (list !== null) {
        a = normAddr(s.addr);
        d = hexToDec(a);
        for (k in list) {
          pa = normAddr(list[k].addr);
          if (pa === a || pa === d) { neu = parseInt(k.split(":")[1]); break; }
        }
      }
      if (!wiederholt || neu !== s.cid) {
        if (neu >= 0) log("Fuehler " + s.name + " -> temperature:" + neu + " (per Adresse)");
        else log("FEHLER: Fuehler " + s.name + " (" + s.addr + ") nicht am Add-on gefunden -> gilt als ausgefallen");
      }
      s.cid = neu;
    }
    if (cb) cb();
  });
}

// ---------------------------------------------------------------------
// Fuehler lesen mit Fehlertoleranz
//  - ungueltig: null, unter -40 C oder ueber SENS[..].max (Innen/Aussen 50 C, sonst 120 C)
//    -> faengt auch den DS18B20-Einschaltwert 85 C an Innen/Aussen ab
//  - Ausreisser: Sprung > CFG.sprung wird verworfen, ausser der Wert passt zum zuletzt
//    verworfenen (zwei passende Messungen = echter Anstieg, z.B. Mischer nach Bodenmessung
//    geoeffnet); spaetestens der 5. Sprung in Folge wird akzeptiert
//  - bis zu 4 Fehler: letzter gueltiger Wert; ab 5 Fehlern in Folge: defekt (null)
// ---------------------------------------------------------------------
// Natuerlicher Logarithmus (falls Math.log auf dem Shelly fehlt):
// ln(x) = 2 * artanh((x-1)/(x+1)), Reihe; fuer 0.05 < x < 20 genau genug
function ln(x) {
  if (typeof Math.log === "function") return Math.log(x);
  var y = (x - 1) / (x + 1), y2 = y * y, t = y, s = 0, k;
  for (k = 1; k < 200; k += 2) { s += t / k; t *= y2; if (t < 1e-12 && t > -1e-12) break; }
  return 2 * s;
}
// NTC am Add-on-Voltmeter: Spannungsteiler VREF -- R1 -- [ANALOG IN] -- NTC -- GND
function ntcTemp(key) {
  var st = Shelly.getComponentStatus(key);
  var u = (st && typeof st.voltage === "number") ? st.voltage : null;
  if (u === null || u <= 0.05 || u >= CFG.ntc_vref - 0.05) return null;   // Kurzschluss / Unterbrechung
  var rNtc = CFG.ntc_r1 * u / (CFG.ntc_vref - u);
  var t = 1 / (1 / 298.15 + ln(rNtc / CFG.ntc_r25) / CFG.ntc_b) - 273.15;
  return Math.round((t + CFG.ntc_korr) * 10) / 10;
}

function readS(r) {
  if (!SENS[r].aktiv) return null;     // Fuehler nicht in Betrieb: still ignorieren
  var f = F[r];
  var v;
  if (SENS[r].ntc) v = ntcTemp(SENS[r].ntc);
  else {
    var st = (SENS[r].cid >= 0) ? Shelly.getComponentStatus("temperature:" + SENS[r].cid) : null;
    v = (st && typeof st.tC === "number") ? st.tC : null;
  }
  if (SIM !== null && SIM[r] !== undefined) v = (typeof SIM[r] === "number") ? SIM[r] : null;
  if (v === null || v < -40 || v > SENS[r].max) {
    f.err++;
    if (f.err === 5) { f.defekt = true; log("FEHLER: Fuehler " + SENS[r].name + " defekt (5 Fehler in Folge)"); }
    return f.defekt ? null : f.last;
  }
  if (f.last !== null && Math.abs(v - f.last) > CFG.sprung && f.jump < 4 &&
      (f.cand === null || Math.abs(v - f.cand) > CFG.sprung || v === 85)) {   // 85 = DS18B20-Einschaltwert
    f.jump++;
    f.cand = v;
    log("Ausreisser " + SENS[r].name + ": " + r1(v) + " C verworfen (letzter " + r1(f.last) + ")");
    return f.last;
  }
  if (f.defekt) log("Fuehler " + SENS[r].name + " wieder OK");
  f.jump = 0;
  f.cand = null;
  f.err = 0;
  f.defekt = false;
  f.last = v;
  return v;
}
function val(r) { return F[r].defekt ? null : F[r].last; }

// ---------------------------------------------------------------------
// Ausgaenge
// ---------------------------------------------------------------------
function setOut(on) { Shelly.call("Switch.Set", { id: OUT_IMPULS, on: on }); }

function setPump(on, warum) {
  var st = Shelly.getComponentStatus("switch:" + OUT_PUMPE);
  var ist = st ? st.output : null;
  if (pumpOn === on && ist === on) return;
  if (on && pumpOn !== true) pumpAn = now();
  pumpOn = on;
  Shelly.call("Switch.Set", { id: OUT_PUMPE, on: on });
  log("Pumpe " + (on ? "EIN" : "AUS") + " (" + warum + ")");
}

// ---------------------------------------------------------------------
// Impuls-Sender: Sequenzen strikt seriell aus der Warteschlange
// ---------------------------------------------------------------------
function enqueue(name) {
  if (Q.length >= Q_MAX) { log("Warteschlange voll, " + name + " verworfen"); return false; }
  Q.push(name);
  txNext();
  return true;
}

function txNext() {
  if (txBusy || Q.length === 0) return;
  var name = Q[0];
  Q = ohneErstes(Q);
  var c = CODES[name];
  var i = 0;
  txBusy = true;
  lastTx = now();
  if (!c.reset && c.dir !== 0) pos = clamp(pos + c.dir * c.mv * 100 / CFG.lauf_s, 0, 100);
  if (c.dir > 0 && zuSicher) { zuSicher = false; log("AUF -> Heartbeat wieder aktiv"); }
  log("Sende " + c.txt + (c.dir !== 0 ? " -> Pos ca. " + r1(pos) + " %" : ""));
  var nachlauf = P_END + P_RESERVE + c.mv + (c.reset ? CFG.ref_s : 0);

  // Impuls- und Pausendauer laufen erst ab dem tatsaechlichen Schalten
  // (Callback von Switch.Set). Ist der Shelly gerade beschaeftigt, kann das
  // Schalten verzoegert sein - sonst wuerde der Impuls entsprechend kuerzer.
  function impuls() {
    Shelly.call("Switch.Set", { id: OUT_IMPULS, on: true }, function () {
      Timer.set(c.p[i] * 1000, false, function () {
        Shelly.call("Switch.Set", { id: OUT_IMPULS, on: false }, function () { nachImpuls(); });
      });
    });
  }
  function nachImpuls() {
    i++;
    if (i < c.p.length) {
      Timer.set(P_GAP * 1000, false, impuls);
    } else {
      Timer.set(nachlauf * 1000, false, function () {
        if (c.reset) {
          pos = 0;
          if (!zuSicher) { zuSicher = true; log("Mischer sicher zu -> Heartbeat pausiert bis zum naechsten AUF"); }
          if (Q.length === 0) refFertig = true;
        }
        txBusy = false;
        txNext();
      });
    }
  }
  impuls();
}

// Mischer auf Zielposition (ab Position 0) fahren
function driveTo(ziel) {
  ziel = clamp(ziel, 0, 100);
  var sek = ziel / 100 * CFG.lauf_s;
  var nG = Math.floor(sek / 10);
  var nK = Math.round((sek - nG * 10) / 2);
  var i;
  log("Fahre Mischer auf ca. " + r1(ziel) + " % (" + nG + "x 10 s, " + nK + "x 2 s AUF)");
  for (i = 0; i < nG; i++) enqueue("AUF_G");
  for (i = 0; i < nK; i++) enqueue("AUF_K");
}

// ---------------------------------------------------------------------
// Referenzfahrt (Start-Messung bzw. Re-Referenzierung)
// ---------------------------------------------------------------------
function startRef(wiederPos) {
  modus = "REF";
  restorePos = wiederPos;
  refFertig = false;
  Q = [];
  setPump(true, "Referenzfahrt");
  log("Referenzfahrt: Mischer komplett ZU (" + CFG.ref_s + " s)" + (wiederPos !== null ? ", danach zurueck auf " + r1(wiederPos) + " %" : ", danach Startmessung"));
  enqueue("RESET");
}

function finishRef() {
  refFertig = false;
  pos = 0;
  integ = 0;
  uebCnt = 0;
  // Startposition wird fuer den vollen Kurven-Sollwert berechnet -> keine Rampe
  // ab aktuellem VL, sonst faehrt der Regler gleich wieder zu (Ueberschwingen)
  vlSoll = vlZiel;
  lastRef = now();
  modus = "RUN";
  log("Referenz fertig, Position = 0 %");
  if (!heizen) { zuGefahren = true; restorePos = null; log("Sommerbetrieb: Mischer bleibt zu"); return; }
  if (val("vl") === null) { restorePos = null; log("Vorlauffuehler fehlt: Mischer bleibt zu, nur Heartbeat"); return; }
  if (restorePos !== null) { driveTo(restorePos); restorePos = null; return; }
  var rl = val("rl"), zl = val("zl"), ziel = (vlZiel !== null) ? vlZiel : CFG.vl_min, est;
  if (rl !== null && zl !== null && zl - rl > 3) {
    est = clamp((ziel - rl) / (zl - rl) * 100, 0, CFG.start_max);
    log("Startmessung: RL " + r1(rl) + " C, ZL " + r1(zl) + " C, Soll " + r1(ziel) + " C -> Startposition " + r1(est) + " %");
  } else {
    est = CFG.start_std;
    log("Startmessung ohne verwertbare RL/ZL-Werte -> Standard-Startposition " + est + " %");
  }
  driveTo(est);
}

// ---------------------------------------------------------------------
// Raum-Soll nach Tagesperiode (ohne Uhrzeit: Standard)
// ---------------------------------------------------------------------
function hm(s) {
  var p = ("" + s).split(":");
  if (p.length !== 2) return -1;
  var h = parseInt(p[0]), m = parseInt(p[1]);
  if (keineZahl(h) || keineZahl(m) || h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

// ---------------------------------------------------------------------
// Bedienwerte aus virtuellen Komponenten lesen (Ersatz: wg_cfg / DEF)
// ---------------------------------------------------------------------
function vkWert(key) {
  if (!CFG.vk) return null;            // virtuelle Komponenten abgeschaltet
  var st = Shelly.getComponentStatus(key);
  return (st && st.value !== undefined && st.value !== null) ? st.value : null;
}
function vkFehler(name, wert, ers) {
  if (vkWarn[name] === "" + wert) return;
  vkWarn[name] = "" + wert;
  log("Bedienung " + VK[name] + ": Wert '" + wert + "' ungueltig -> verwende " + ers);
}
function vkZahl(name, min, max, ers) {
  var v = vkWert(VK[name]);
  if (v === null) return ers;
  if (typeof v !== "number" || v < min || v > max) { vkFehler(name, v, ers); return ers; }
  vkWarn[name] = null;
  return v;
}
function vkZeit(name, ers) {
  var v = vkWert(VK[name]);
  if (v === null) return ers;
  if (typeof v !== "string" || hm(v) < 0) { vkFehler(name, v, ers); return ers; }
  vkWarn[name] = null;
  return v;
}
function vkBetrieb() {
  var v = vkWert(VK.betrieb);
  if (v === null) return "auto";
  if (v !== "auto" && v !== "komfort" && v !== "absenkung" && v !== "aus") { vkFehler("betrieb", v, "auto"); return "auto"; }
  vkWarn.betrieb = null;
  return v;
}
function leseVK() {
  var neu = {
    tr_komf: vkZahl("tr_komf", 5, CFG.tr_max, CFG.tr_komf),
    tr_abs:  vkZahl("tr_abs", 5, CFG.tr_max, CFG.tr_abs),
    t_komf:  vkZeit("t_komf", CFG.t_komf),
    t_abs:   vkZeit("t_abs", CFG.t_abs),
    betrieb: vkBetrieb()
  };
  var k;
  for (k in neu) {
    if (V[k] !== undefined && V[k] !== neu[k]) log("Bedienung: " + k + " " + V[k] + " -> " + neu[k]);
  }
  if (V.betrieb === undefined) {
    log("Bedienung: Raum Komfort " + neu.tr_komf + " C ab " + neu.t_komf + ", Absenkung " + neu.tr_abs +
        " C ab " + neu.t_abs + ", Betriebsart " + neu.betrieb);
  }
  V = neu;
}

function raumSoll() {
  if (V.betrieb === "komfort") { raumTxt = "Komfort (dauernd)"; return V.tr_komf; }
  if (V.betrieb === "absenkung") { raumTxt = "Absenkung (dauernd)"; return V.tr_abs; }
  var sys = Shelly.getComponentStatus("sys");
  var m = (sys && typeof sys.time === "string") ? hm(sys.time) : -1;
  var a = hm(V.t_komf), b = hm(V.t_abs);
  if (m < 0 || a < 0 || b < 0) { raumTxt = "Standard (keine Uhrzeit)"; return CFG.tr_std; }
  var komf = (a <= b) ? (m >= a && m < b) : (m >= a || m < b);
  raumTxt = komf ? "Komfort" : "Absenkung";
  return komf ? V.tr_komf : V.tr_abs;
}

// Kurzbeschreibung fuer Anzeige und Status-Log
function zustand() {
  if (modus === "INIT") return "Start";
  if (modus === "REF") return "Referenzfahrt";
  if (modus === "KENN") return "Kennlinienfahrt " + (kenn ? kenn.schritt : 0) + "/" + CFG.kenn_n;
  if (mess !== null) return "Bodenmessung";
  if (!heizen) return (V.betrieb === "aus") ? "Aus (Frostschutz bereit)" : (sommer ? "Sommer" : "Innen zu warm");
  if (frostAktiv && (sommer || V.betrieb === "aus")) return "Frostschutz";
  if (val("vl") === null) return "Heizen, VL-Fuehler defekt";
  return "Heizen " + raumTxt + (boost ? (boostVoll ? " Boost voll" : " Boost") : "");
}

// Anzeige-Komponenten aktualisieren: nur bei Aenderung, max. 1 Aufruf je Takt
function anzeige() {
  if (!CFG.vk) return;
  var w = [
    ["a_vl", (vlSoll === null) ? null : Math.round(vlSoll * 10) / 10, 0.3],
    ["a_pos", Math.round(pos), 1],
    ["a_txt", zustand(), 0],
    ["a_aus", (M.ta === null || M.ta === undefined) ? null : Math.round(M.ta * 10) / 10, 0.05]
  ];
  var i, n, v, alt, key, p;
  for (i = 0; i < w.length; i++) {
    n = w[i][0]; v = w[i][1]; alt = ANZ[n]; key = VK[n];
    if (v === null || !Shelly.getComponentStatus(key)) continue;
    if (typeof v === "number" ? (alt !== undefined && Math.abs(v - alt) < w[i][2]) : (v === alt)) continue;
    ANZ[n] = v;
    p = key.split(":");
    Shelly.call(p[0] === "number" ? "Number.Set" : "Text.Set", { id: parseInt(p[1]), value: v });
    return;
  }
}

// ---------------------------------------------------------------------
// Bodenmodus (bodengefuehrt)
//  Boden-Soll = tr + koeff*(tr - Ta) + k_raum*(tr - Ti) + I-Anteil   (Raumbilanz)
//  Boden-Ist  = RL-Mittel 10 min (gueltig rl_min nach Pumpenstart), ausser im Boost - kb*Spr
//  VL-Soll    = Boden-Soll + kv*(Boden-Soll - tr) + kf*(Boden-Soll - Boden-Ist)
//  Boost      : Defizit > b_ein -> VL = Boden-Soll + b_ue (ab zl_ann: Mischer ganz auf),
//               Defizit < b_aus -> Bodenmessung (Mischer zu, Pumpe an, mess_s) ->
//               Rest-Defizit > b_aus: Boost weiter (mind. b_nach min), sonst normal
//  Ruhephase (Innen zu warm): alle mess_min Bodenmessung; Boden < Soll - b_ein und
//               Innen unter Raum-Soll + ti_aus -> Heizung wieder ein
// ---------------------------------------------------------------------
function rlMerken(t, rl) {
  var n = [], i;
  for (i = 0; i < RLH.length; i++) if (t - RLH[i][0] < 900) n.push(RLH[i]);
  if (n.length >= 12) n = ohneErstes(n);
  n.push([t, rl]);
  RLH = n;
}
// Mittel der RL-Werte der letzten 10 min, nur Werte ab rl_min nach Pumpenstart
function rlMittel(t) {
  var s = 0, n = 0, i, ab = pumpAn + CFG.rl_min * 60;
  if (!pumpOn || t < ab) return null;
  for (i = 0; i < RLH.length; i++) {
    if (RLH[i][0] >= ab && t - RLH[i][0] <= 600) { s += RLH[i][1]; n++; }
  }
  return n > 0 ? s / n : null;
}
// Bodenmodus nur mit RL-Fuehler und kleiner Pumpenstufe (bei grosser Stufe ist RL ~ VL)
function bodenAktiv(t, rl) {
  if (!CFG.boden || rl === null) return false;
  var sp = Shelly.getComponentStatus("switch:" + OUT_PUMPE);
  if (pumpOn && sp && typeof sp.apower === "number" && t - pumpAn > 60) {
    var hoch = sp.apower > CFG.p_boden;
    if (hoch !== bodenAus) {
      bodenAus = hoch;
      log(hoch ? "Pumpe " + r1(sp.apower) + " W > " + CFG.p_boden + " W -> Bodenmodus ausgesetzt, VL-Heizkurve"
               : "Pumpe " + r1(sp.apower) + " W -> Bodenmodus wieder aktiv");
    }
  }
  return !bodenAus;
}
function boostAus(warum) {
  if (!boost) return;
  boost = false; boostVoll = false;
  if (warum !== "") log("Boost Ende: " + warum);
}
function messStart(grund, schliessen) {
  mess = { grund: grund, zu: !schliessen, ab: 0, posVor: pos };
  log("Bodenmessung (" + grund + "): Mischer zu, Pumpe an, " + CFG.mess_s + " s");
}
function messTick(t, vl, rl, tr, ti, trNorm) {
  if (!mess.zu) { Q = []; integ = 0; uebCnt = 0; enqueue("RESET"); mess.zu = true; return; }
  if (mess.ab === 0) { if (!txBusy && Q.length === 0 && pumpOn) mess.ab = t; return; }
  if (t - mess.ab < CFG.mess_s) return;
  var w = (vl !== null && rl !== null) ? (vl + rl) / 2 : rl;
  var grund = mess.grund, posVor = mess.posVor;
  mess = null;
  if (w === null) { log("Bodenmessung ohne Messwert"); return; }
  bodenMess = w; bodenMessT = t;
  log("Bodenmessung (" + grund + "): VL " + r1(vl) + " RL " + r1(rl) + " -> Boden " + r1(w) + " C (Soll " + r1(bodenSoll) + ")");
  // Lernen: wie weit lag RL im Boost ueber dem Boden? RL = Boden + a * (VL - Boden)
  if (grund === "Boost-Ende" && boostEnd !== null && boostEnd[1] - w > 3) {
    boostA = clamp((boostEnd[0] - w) / (boostEnd[1] - w), 0, 0.6);
    log("Boost-Korrektur gelernt: RL lag " + r1(boostEnd[0] - w) + " K ueber Boden -> a " + Math.round(boostA * 100) / 100);
  }
  boostEnd = null;
  if (bodenSoll === null) return;
  if (grund === "Boost-Ende" &&bodenSoll - w > CFG.b_aus && (ti === null || ti < tr)) {
    boost = true; boostMin = t + CFG.b_nach * 60;
    log("Boden noch " + r1(bodenSoll - w) + " K unter Soll -> Boost weiter (mind. " + CFG.b_nach + " min)");
  }
  // Nach der Messung nicht per PI durch den unwirksamen Bereich kriechen (kostet ~20 min):
  // Boost weiter -> alte Stellung, sonst Beginn des Feinbereichs
  if (grund === "Boost-Ende" && heizen && posVor > CFG.fein_min) {
    var zielPos = boost ? posVor : CFG.fein_min, nP = Math.round(zielPos / 100 * CFG.lauf_s / 10), k;
    integ = 0;
    log("Mischer zurueck auf ca. " + Math.round(zielPos) + " % (" + nP + "x 10 s)");
    for (k = 0; k < nP; k++) enqueue("AUF_G");
  }
  if (grund === "Ruhephase" && innenWarm && bodenSoll - w > CFG.b_ein && ti !== null && ti < trNorm + CFG.ti_aus) {
    innenWarm = false;
    log("Boden " + r1(w) + " C ausgekuehlt (Soll " + r1(bodenSoll) + ") -> Heizung wieder ein");
  }
}
// liefert VL-Ziel; setzt bodenSoll, bodenIst, boost
function bodenRegeln(t, dt, tr, ta, ti, vl) {
  var eR = (ti !== null) ? tr - ti : 0;
  bodenSoll = tr + CFG.koeff * (tr - ta) + CFG.k_raum * eR + bodenRI;
  var rlM = rlMittel(t);
  bodenIst = null;
  if (rlM !== null && mess === null) {
    var vlA = vlVor(CFG.lauf_min);
    var spr = (vlA !== null) ? vlA - rlM : ((vl !== null) ? vl - rlM : 0);
    if (spr < 0) spr = 0;
    if (!boost) bodenIst = rlM - CFG.kb * spr;
    else if (boostA > 0 && vl !== null && vl > rlM) bodenIst = (rlM - boostA * vl) / (1 - boostA);
    else bodenIst = rlM;
  } else if (!pumpOn && bodenMess !== null) bodenIst = bodenMess;   // Ruhephase: letzte Messung (Anzeige)
  var def = (bodenIst !== null && pumpOn) ? bodenSoll - bodenIst : null;
  var tiOk = (ti === null || ti < tr);
  if (!heizen || mess !== null) boostAus(heizen ? "" : "keine Heizung");
  else if (!boost && def !== null && def > CFG.b_ein && tiOk) {
    boost = true; boostMin = 0;
    log("Boost: Boden " + r1(bodenIst) + " C, " + r1(def) + " K unter Soll " + r1(bodenSoll));
  } else if (boost && !tiOk) boostAus("Innen " + r1(ti) + " C hat Raum-Soll erreicht");
  else if (boost && def !== null && def < CFG.b_aus && t >= boostMin) {
    boostAus("Boden " + r1(bodenIst) + " C nahe Soll " + r1(bodenSoll));
    boostEnd = (vl !== null) ? [rlM, vl] : null;
    messStart("Boost-Ende", true);
  }
  // Raumkorrektur I-Anteil: nur wenn der Boden sein Soll erreicht hat (dann stimmt koeff nicht)
  if (heizen && !boost && mess === null && def !== null && ti !== null && Math.abs(def) < CFG.b_aus) {
    bodenRI = clamp(bodenRI + CFG.ki_r * clamp(tr - ti, -0.5, 2) * dt / 3600, -CFG.ri_max, CFG.ri_max);
  }
  if (boost) {
    var vb = bodenSoll + CFG.b_ue;
    boostVoll = vb >= CFG.zl_ann;
    return clamp(vb, CFG.vl_min, CFG.vl_max);
  }
  // Vorsteuerung kv nur bis Raum-Soll: Raum 0..1 K zu warm (Sonne) -> kv linear auf 0, nur Boden-Soll halten
  var kvF = (ti !== null && ti > tr) ? clamp(1 - (ti - tr), 0, 1) : 1;
  var z = bodenSoll + kvF * CFG.kv * (bodenSoll - tr);
  if (def !== null) z += CFG.kf * def;
  return clamp(z, CFG.vl_min, CFG.vl_max);
}

// ---------------------------------------------------------------------
// Frostschutz, nur wenn die Pumpe sonst steht (Sommer, Aus, Innen zu warm):
//  - Innen unter frost_i: sofort heizen (Raum-Soll tr_frost)
//  - Aussen unter frost_a: nur Kontrolle. Alle frost_takt min Pumpe frost_lauf s an
//    (jeder Pumpenlauf zaehlt, z.B. Bodenmessung), dann Wasser = kaelterer von VL/RL.
//    Unter frost_w -> heizen, bis das Wasser wieder ueber frost_w_aus liegt.
//  - Ohne VL/RL-Fuehler: heizen, solange Aussen zu kalt (wie frueher)
// ---------------------------------------------------------------------
function frostRegeln(t, heizenN, vl, rl, ti, taM) {
  if (heizenN) { frostAktiv = false; frostKontr = 0; return; }   // normaler Heizbetrieb: Pumpe laeuft ohnehin
  var w = (vl === null) ? rl : ((rl === null || vl < rl) ? vl : rl);
  var gelaufen = pumpOn && pumpAn > 0 && t - pumpAn >= CFG.frost_lauf;
  var war = frostAktiv;
  if (innenFrost) frostAktiv = true;
  else if (w === null) frostAktiv = kaltAktiv;
  else if (frostAktiv) { if (gelaufen && w >= CFG.frost_w_aus) frostAktiv = false; }
  else if (gelaufen && w < CFG.frost_w) frostAktiv = true;
  if (frostAktiv !== war) {
    if (frostAktiv) log("FROSTSCHUTZ: " + (innenFrost ? "Innen " + r1(ti) + " C < " + CFG.frost_i : (w === null ? "Aussen " + r1(taM) + " C, ohne VL/RL" : "Wasser " + r1(w) + " C < " + CFG.frost_w)) + " C -> heizen");
    else log("Frostschutz beendet" + (w !== null ? " (Wasser " + r1(w) + " C)" : ""));
  }
  // Kontrolllauf beenden; Start erst nach dem Start einer Bodenmessung (frostKontrolle)
  if (frostAktiv || !kaltAktiv || w === null) { frostKontr = 0; return; }
  if (frostKontr > 0 && t - frostKontr >= CFG.frost_lauf) { frostKontr = 0; log("Frostkontrolle: Wasser " + r1(w) + " C ok"); }
}
function frostKontrolle(t, heizenN, vl, rl, taM) {
  if (heizenN || frostAktiv || !kaltAktiv || (vl === null && rl === null) || frostKontr > 0) return;
  if (!pumpOn && mess === null && modus === "RUN" && zuGefahren && !txBusy && Q.length === 0 &&
      t - lastPumpRun >= CFG.frost_takt * 60) {
    frostKontr = t;
    log("Frostkontrolle (Aussen " + r1(taM) + " C): Pumpe " + CFG.frost_lauf + " s");
  }
}

// ---------------------------------------------------------------------
// Regelung (alle CFG.int_s Sekunden)
// ---------------------------------------------------------------------
function regeln(dt) {
  var t = now();
  var vl = readS("vl"), rl = readS("rl"), zl = readS("zl"), taM = readS("aus"), ti = readS("inn");
  var ta = (taM !== null) ? taM : CFG.ta_ers;
  M = { vl: vl, rl: rl, zl: zl, ta: taM, ti: ti };

  // Betriebsart (Bedienwerte aus virtuellen Komponenten)
  leseVK();
  // Frostgefahr (je 1 K Hysterese, sonst Ein/Aus im Minutentakt, wenn der Wert um die Grenze pendelt)
  kaltAktiv = taM !== null && taM < CFG.frost_a + (kaltAktiv ? 1 : 0);
  innenFrost = ti !== null && ti < CFG.frost_i + (innenFrost ? 1 : 0);
  if (!sommer && ta > CFG.heizgr) { sommer = true; log("Heizgrenze ueberschritten (Aussen " + r1(ta) + " C) -> Sommerbetrieb"); }
  else if (sommer && ta < CFG.heizgr - CFG.heizgr_hy) { sommer = false; log("Heizgrenze unterschritten (Aussen " + r1(ta) + " C) -> Heizbetrieb"); }
  var aus = (V.betrieb === "aus");
  // Innen-Abschaltung: Wintergarten deutlich waermer als Raum-Soll (z.B. Sonne)
  var trNorm = raumSoll();
  if (ti === null) {
    if (innenWarm) { innenWarm = false; log("Innenfuehler fehlt -> Innen-Abschaltung aufgehoben"); }
  } else if (!innenWarm && ti > trNorm + CFG.ti_aus) {
    innenWarm = true;
    log("Innen " + r1(ti) + " C > Raum-Soll " + r1(trNorm) + " + " + CFG.ti_aus + " K -> Heizung aus");
  } else if (innenWarm && ti < trNorm + CFG.ti_ein) {
    innenWarm = false;
    log("Innen " + r1(ti) + " C < Raum-Soll " + r1(trNorm) + " + " + CFG.ti_ein + " K -> Heizung wieder ein");
  }
  var ruheTxt = aus ? "Betriebsart Aus" : (sommer ? "Sommerbetrieb" : "Innen zu warm");
  var heizenN = !sommer && !aus && !innenWarm;
  frostRegeln(t, heizenN, vl, rl, ti, taM);
  heizen = heizenN || frostAktiv;

  // Heizkurve + Raumkorrektur
  // Heizen nur wegen Frostschutz (Aus, Sommer oder Innen zu warm): niedriger Raum-Soll
  var nurFrost = frostAktiv && !heizenN;
  var frost = nurFrost;
  var tr = nurFrost ? CFG.tr_frost : trNorm;
  if (nurFrost) raumTxt = "Frostschutz";
  trAkt = tr;
  var kurve = tr + CFG.steil * (tr - ta) + CFG.offs;
  if (ti !== null) kurve += CFG.k_raum * (tr - ti);
  kurve = clamp(kurve, CFG.vl_min, CFG.vl_max);
  var ziel = kurve;
  if (pumpOn && rl !== null) rlMerken(t, rl);
  var bAktiv = bodenAktiv(t, rl);
  if (bAktiv) ziel = bodenRegeln(t, dt, tr, ta, ti, vl);
  else { bodenIst = null; bodenSoll = null; boostAus(""); if (mess !== null) { mess = null; log("Bodenmessung abgebrochen"); } }
  kurveVL = kurve;
  vlZiel = ziel;
  // Rampenbegrenzung nur nach oben (gegen Schwingen/Ueberschwingen), nicht im Boost
  if (vlSoll === null || boost) vlSoll = (vlSoll === null && !boost && vl !== null && vl < ziel) ? vl : ziel;
  else if (ziel > vlSoll) { vlSoll = vlSoll + CFG.rampe * dt / 60; if (vlSoll > ziel) vlSoll = ziel; }
  else vlSoll = ziel;
  // Ruhephase wegen Innen zu warm: Boden regelmaessig messen (Pumpe an, Mischer zu)
  var pause = !heizen && innenWarm && !sommer && !aus;
  if (mess !== null && !pause && (mess.grund === "Ruhephase" || !heizen)) { mess = null; log("Bodenmessung abgebrochen"); }
  if (bAktiv && pause && mess === null && modus === "RUN" && zuGefahren && !txBusy && Q.length === 0 &&
      t - lastPumpRun >= CFG.mess_min * 60) messStart("Ruhephase", false);
  frostKontrolle(t, heizenN, vl, rl, taM);   // nach der Bodenmessung: die zaehlt als Kontrolllauf

  // Pumpe
  if (modus === "REF") setPump(true, "Referenzfahrt");
  else if (modus === "KENN") setPump(true, "Kennlinienfahrt");
  else if (heizen) setPump(true, frost ? "Frostschutz" : "Heizbetrieb");
  else {
    if (CFG.kick && kickBis === 0 && t - lastPumpRun >= CFG.kick_h * 3600) {
      kickBis = t + CFG.kick_s;
      log("Pumpenkick " + CFG.kick_s + " s");
    }
    if (mess !== null) setPump(true, "Bodenmessung");
    else if (frostKontr > 0) setPump(true, "Frostkontrolle");
    else if (kickBis > 0 && t < kickBis) setPump(true, "Pumpenkick");
    else { kickBis = 0; setPump(false, ruheTxt); }
  }
  if (pumpOn) lastPumpRun = t;

  if (modus !== "RUN") return;

  // Bodenmessung: Mischer zu, Pumpe an, nach mess_s Bodenmittel ablesen
  if (mess !== null) {
    messTick(t, vl, rl, tr, ti, trNorm);
    if (mess !== null && heizen) return;
  }

  // Ruhephase (Sommer / Aus / Innen zu warm): Mischer einmal komplett zu.
  // Danach ist der Mischer sicher zu: A sendet keine Heartbeats, B pausiert den Watchdog.
  if (!heizen) {
    if (!zuGefahren) { Q = []; integ = 0; zuGefahren = true; log(ruheTxt + ": Mischer ZU"); enqueue("RESET"); }
    return;
  }
  zuGefahren = false;

  // Ohne Vorlauffuehler keine Mischerregelung
  if (vl === null) {
    if (!vlWarn) { vlWarn = true; log("Vorlauffuehler fehlt: Mischerregelung ausgesetzt, Pumpe an, Heartbeat laeuft"); }
    return;
  }
  if (vlWarn) { vlWarn = false; log("Vorlauffuehler wieder da: Mischerregelung aktiv"); }

  if (txBusy || Q.length > 0) return;   // erst laufende Sequenz abwarten

  // Boost voll: Mischer ganz auf statt Regelung (Zulauf liefert max. ca. zl_ann)
  if (boost && boostVoll) {
    integ = 0; uebCnt = 0;
    if (pos < 100) {
      var nA = Math.floor((100 - pos) / 100 * CFG.lauf_s / 10) + 1, k;
      log("Boost: Mischer ganz AUF (" + nA + "x 10 s)");
      for (k = 0; k < nA; k++) enqueue("AUF_G");
    }
    return;
  }

  // PI-Regler mit Totband, Ausgabe als Impulse
  var e = vlSoll - vl;
  if (Math.abs(e) <= CFG.tb) { uebCnt = 0; return; }
  var anEndlage = (e > 0 && pos >= 100) || (e < 0 && pos <= 0);
  // Totzeit: Wirkung eines Impulses kommt erst nach 10-20 min voll an. Bewegt sich der VL
  // schon deutlich aufs Soll zu, abwarten (auch kein I-Anteil, sonst Ueberschwingen)
  var vT = vlVor(Math.round(CFG.int_s / 60));
  var tr1 = (vT !== null && vT !== undefined) ? vl - vT : 0;
  if ((e > 0 && tr1 >= CFG.trend) || (e < 0 && -tr1 >= CFG.trend)) return;
  if (!anEndlage) integ = clamp(integ + e * dt / 60, -CFG.i_max, CFG.i_max);
  var mv = CFG.kp * e + CFG.ki * integ;
  if (mv * e <= 0) return;              // I-Anteil arbeitet gegen Abweichung -> warten
  var a = Math.abs(mv);
  var code = null;
  var fein = pos >= CFG.fein_min && pos <= CFG.fein_max;
  if (a >= (fein ? CFG.g_fein : 8) && !anEndlage) code = (e > 0) ? "AUF_G" : "ZU_G";
  else if (a >= 1.5) code = (e > 0) ? "AUF_K" : "ZU_K";
  if (code === null) return;
  // An der Endlage max. 3 kleine Schritte weiter (Auf-/Zudruecken = Re-Referenz),
  // danach Plausibilitaet pruefen (geschaetzte Position kann falsch sein)
  if (anEndlage) {
    if (uebCnt >= 3) { endlageCheck(e, vl, rl, zl, t); return; }
    uebCnt++;
  } else { uebCnt = 0; endlTxt = ""; }
  enqueue(code);
}

// Schaetzung sagt "Endlage", Regelabweichung bleibt trotzdem:
//  - laut Schaetzung ZU, aber VL deutlich ueber RL -> Mischer offen -> Re-Referenz (max. 1x/h)
//  - laut Schaetzung AUF, aber VL deutlich unter ZL -> Mischer nicht ganz offen -> alle 10 min AUF 2 s
//  - sonst echte Endlage (Kessel zu kalt bzw. Ruecklauf zu warm): nichts tun
function endlageCheck(e, vl, rl, zl, t) {
  if (e < 0) {
    if (rl !== null && vl - rl > CFG.endl_tol && t - lastRef >= 3600) {
      log("Mischer laut Schaetzung ZU, aber VL " + r1(vl) + " > RL " + r1(rl) + " -> Positionsfehler, Re-Referenz");
      startRef(0);
    } else if (endlTxt !== "zu") {
      endlTxt = "zu";
      log("Mischer ZU, VL " + r1(vl) + " bleibt ueber Soll " + r1(vlSoll) + (rl !== null ? " (Ruecklauf zu warm)" : " (ohne RL-Fuehler keine Pruefung)"));
    }
  } else {
    if (zl !== null && zl - vl > CFG.endl_tol) {
      if (t - lastEndl >= 600) {
        lastEndl = t;
        log("Mischer laut Schaetzung AUF, aber VL " + r1(vl) + " < ZL " + r1(zl) + " -> weiter AUF 2 s");
        enqueue("AUF_K");
      }
    } else if (endlTxt !== "auf") {
      endlTxt = "auf";
      log("Mischer laut Schaetzung AUF, VL " + r1(vl) + " bleibt unter Soll " + r1(vlSoll) + (zl !== null ? " (Zulauf zu kalt)" : " (ohne ZL-Fuehler keine Pruefung)"));
    }
  }
}

// VL-Verlauf: jede Minute ein Wert, die letzten 10 Minuten (Ringpuffer).
// Das Wasser, das jetzt als RL zurueckkommt, ist vor ca. lauf_min als VL losgelaufen:
//   zeitversetzte Spreizung = VL(vor lauf_min) - RL(jetzt)
var VLH = [null, null, null, null, null, null, null, null, null, null];
var vlhPos = 0, lastVlh = 0;
function vlMerken() { VLH[vlhPos] = (M.vl === undefined) ? null : M.vl; vlhPos = (vlhPos + 1) % 10; }
function vlVor(min) {
  if (min < 1) min = 1;
  if (min > 10) min = 10;
  return VLH[(vlhPos - min + 10) % 10];   // vlhPos zeigt auf den naechsten freien Platz
}
function diff(a, b) { return (a === null || a === undefined || b === null || b === undefined) ? null : a - b; }

// Maschinenlesbare Datenzeile fuer die Auswertung (Semikolon-getrennt):
// D;Uhrzeit;Uptime_s;VL;RL;ZL;Aussen;Innen;VL_Soll;Kurve;Raum_Soll;Pos;Pumpe;Zustand;VL_vor;Spr_zv;Spr_akt;P_Pumpe;Boden_Ist;Boden_Soll
// P_Pumpe = gemessene Leistung am Pumpenausgang [W] (apower von switch:OUT_PUMPE, "--" wenn nicht verfuegbar)
// Boden_Ist/Boden_Soll nur im Bodenmodus, sonst "--"
var lastDlog = 0;
function datenLog(t) {
  var sys = Shelly.getComponentStatus("sys");
  var sp = Shelly.getComponentStatus("switch:" + OUT_PUMPE);
  print("[WG-A] D;" + ((sys && sys.time) ? sys.time : "--") + ";" + Math.round(t) + ";" +
    r1(M.vl) + ";" + r1(M.rl) + ";" + r1(M.zl) + ";" + r1(M.ta) + ";" + r1(M.ti) + ";" +
    r1(vlSoll) + ";" + r1(vlZiel) + ";" + r1(trAkt) + ";" + r1(pos) + ";" + (pumpOn ? 1 : 0) + ";" + zustand() + ";" +
    r1(vlVor(CFG.lauf_min)) + ";" + r1(diff(vlVor(CFG.lauf_min), M.rl)) + ";" + r1(diff(M.vl, M.rl)) + ";" +
    r1(sp ? sp.apower : null) + ";" + r1(bodenIst) + ";" + r1(bodenSoll));
}

// ---------------------------------------------------------------------
// Kennlinienfahrt: RESET, dann in kenn_n Stufen auf 100 % oeffnen, je Stufe
// kenn_s messen (VL/RL jede Minute ins Log), am Ende Tabelle
// Position -> wirksamer Mischanteil = (VL - RL) / (ZL - RL).
// ---------------------------------------------------------------------
function kennStart() {
  modus = "KENN";
  kenn = { schritt: 0, tMess: 0, tMin: 0, erg: [] };
  Q = []; integ = 0; uebCnt = 0; zuGefahren = false;
  log("KENNLINIE: Start - Mischer zu, dann " + CFG.kenn_n + " Stufen a " + CFG.kenn_s + " s (ca. " +
      Math.round(((CFG.kenn_n + 1) * (CFG.kenn_s + 20) + CFG.ref_s) / 60) + " min)");
  enqueue("RESET");
}
function kennEnde(abbruch) {
  var i, e, zlW = (M.zl !== null && M.zl !== undefined) ? M.zl : CFG.zl_ann, a, tab = "";
  if (!abbruch) {
    log("KENNLINIE: Ergebnis (ZL " + r1(zlW) + " C" + ((M.zl !== null && M.zl !== undefined) ? "" : " angenommen") + ")");
    for (i = 0; i < kenn.erg.length; i++) {
      e = kenn.erg[i];
      a = (e[1] !== null && e[2] !== null && zlW - e[2] > 1) ? (e[1] - e[2]) / (zlW - e[2]) : null;
      log("KENNLINIE: Pos " + r1(e[0]) + " % -> VL " + r1(e[1]) + " RL " + r1(e[2]) + " Anteil " + (a === null ? "--" : Math.round(a * 100) / 100));
      tab = tab + (i > 0 ? "," : "") + Math.round(e[0]) + ":" + (a === null ? "--" : Math.round(a * 100) / 100);
    }
    log("KENNLINIE-TAB: " + tab);
  } else log("KENNLINIE: abgebrochen");
  log("KENNLINIE: fertig - bitte Key kennlinie aus wg_cfg entfernen");
  kennGemacht = true;
  modus = "RUN"; kenn = null; vlSoll = null; integ = 0; uebCnt = 0; lastRef = now();
}
function kennTick(t) {
  var sek, nG, nK, i;
  if (!CFG.kennlinie) { kennEnde(true); return; }
  if (txBusy || Q.length > 0) return;              // Fahrbefehle abwarten
  if (kenn.tMess === 0) {
    kenn.tMess = t; kenn.tMin = t;
    log("KENNLINIE: Stufe " + kenn.schritt + "/" + CFG.kenn_n + ", Pos ca. " + r1(pos) + " %, messe " + CFG.kenn_s + " s");
    return;
  }
  if (t - kenn.tMin >= 60) { kenn.tMin = t; log("KENNLINIE: K;" + r1(pos) + ";" + Math.round(t - kenn.tMess) + ";" + r1(M.vl) + ";" + r1(M.rl)); }
  if (t - kenn.tMess < CFG.kenn_s) return;
  kenn.erg.push([pos, (M.vl === undefined) ? null : M.vl, (M.rl === undefined) ? null : M.rl]);
  if (kenn.schritt >= CFG.kenn_n) { kennEnde(false); return; }
  kenn.schritt++;
  kenn.tMess = 0;
  sek = CFG.lauf_s / CFG.kenn_n;
  nG = Math.floor(sek / 10);
  nK = Math.round((sek - nG * 10) / 2);
  for (i = 0; i < nG; i++) enqueue("AUF_G");
  for (i = 0; i < nK; i++) enqueue("AUF_K");
}

function statusLog() {
  log("Status: " + zustand() +
    " | VL " + r1(M.vl) + " (Soll " + r1(vlSoll) + ", Kurve " + r1(kurveVL) + ")" +
    (bodenSoll !== null ? " Boden " + r1(bodenIst) + " (Soll " + r1(bodenSoll) + ", RI " + r1(bodenRI) + ")" +
      (bodenMess !== null ? " Mess " + r1(bodenMess) + " vor " + Math.round((now() - bodenMessT) / 60) + " min" : "") : "") +
    (bodenAus ? " Bodenmodus ausgesetzt (Pumpe)" : "") +
    " RL " + r1(M.rl) + " ZL " + r1(M.zl) +
    " | VL-" + CFG.lauf_min + "min " + r1(vlVor(CFG.lauf_min)) + " Spr " + r1(diff(vlVor(CFG.lauf_min), M.rl)) +
    " (akt " + r1(diff(M.vl, M.rl)) + ")" +
    " | Aussen " + r1(M.ta) + " Innen " + r1(M.ti) +
    " | Raum-Soll " + r1(trAkt) + " " + raumTxt +
    " | Pos ca. " + r1(pos) + " % | Pumpe " + (pumpOn ? "EIN" : "AUS") + " | Queue " + Q.length +
    (SIM !== null ? " | TISCHTEST " + JSON.stringify(SIM) : ""));
}

// ---------------------------------------------------------------------
// Haupttakt (alle 5 s)
// ---------------------------------------------------------------------
function tick() {
  var t = now();
  if (modus === "REF" && refFertig) finishRef();
  if (modus === "KENN") kennTick(t);
  else if (CFG.kennlinie && !kennGemacht && modus === "RUN" && !txBusy && Q.length === 0) kennStart();
  if (lastCtrl === 0 || t - lastCtrl >= CFG.int_s) {
    var dt = (lastCtrl > 0) ? (t - lastCtrl) : CFG.int_s;
    lastCtrl = t;
    regeln(dt);
    loadSim();
  }
  if (modus === "RUN" && heizen && mess === null && CFG.reref_h > 0 && !txBusy && Q.length === 0 &&
      val("vl") !== null && t - lastRef >= CFG.reref_h * 3600) {
    startRef(pos);
  }
  if (!zuSicher && !txBusy && Q.length === 0 && t - lastTx >= CFG.hb_s) enqueue("HB");
  if (t - lastCfgLoad >= 300) { lastCfgLoad = t; loadCfg(false, null); }
  if (fehlendeFuehler() > 0 && t - lastMap >= 300) mapSensors(true, null);
  if (t - lastVlh >= 60) { lastVlh = t; vlMerken(); }
  if (t - lastStatus >= 300) { lastStatus = t; statusLog(); }
  if (CFG.dlog_s > 0 && t - lastDlog >= CFG.dlog_s) { lastDlog = t; datenLog(t); }
  anzeige();
}

// ---------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------
log("Start Master Wintergarten-Heizung");
setOut(false);
loadCfg(true, function () {
  lastCfgLoad = now();
  mapSensors(false, function () {
    loadSim();
    leseVK();
    // Nach Stromausfall starten A und B gleichzeitig: erst warten, bis das
    // Script auf B sicher laeuft, sonst gehen Impulse der RESET-Sequenz verloren
    log("Warte " + CFG.start_s + " s auf Shelly B, dann Referenzfahrt");
    Timer.set(CFG.start_s * 1000, false, function () {
      lastTx = now();
      lastStatus = now();
      startRef(null);
      Timer.set(5000, true, tick);
      tick();
    });
  });
});
