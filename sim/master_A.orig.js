// =====================================================================
// Wintergarten-Heizung  -  Shelly A (2PM Gen3 + Plus Add-on)  -  MASTER
// ---------------------------------------------------------------------
// switch:0 = Umwaelzpumpe
// switch:1 = Impulsausgang -> Eingang SW1 (input:0) von Shelly B (Mischer)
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
// ---------------------------------------------------------------------
var SENS = {
  vl:  { addr: "28:xx:xx:xx:xx:xx:xx:01", cid: 100, name: "Vorlauf" },
  rl:  { addr: "28:xx:xx:xx:xx:xx:xx:02", cid: 101, name: "Ruecklauf" },
  zl:  { addr: "28:xx:xx:xx:xx:xx:xx:03", cid: 102, name: "Zulauf" },
  aus: { addr: "28:xx:xx:xx:xx:xx:xx:04", cid: 103, name: "Aussen" },
  inn: { addr: "28:xx:xx:xx:xx:xx:xx:05", cid: 104, name: "Innen" }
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
  vl_max: 55,       // Vorlauf-Soll Maximum [C]
  k_raum: 1.0,      // Raumkorrektur-Faktor [K Vorlauf je K Raumabweichung]
  tr_komf: 20,      // Raum-Soll Komfort [C]
  tr_abs: 16,       // Raum-Soll Absenkung [C]
  tr_std: 19,       // Raum-Soll ohne gueltige Uhrzeit [C]
  t_komf: "06:00",  // Beginn Komfort (HH:MM)
  t_abs: "22:00",   // Beginn Absenkung (HH:MM)
  ta_ers: 5,        // Ersatz-Aussentemperatur bei Fuehlerausfall [C]
  heizgr: 18,       // Heizgrenze: Aussen darueber -> Sommerbetrieb [C]
  heizgr_hy: 1,     // Hysterese Heizgrenze [K]
  frost_a: 2,       // Frostschutz: Aussen darunter -> Pumpe an [C]
  frost_i: 5,       // Frostschutz: Wintergarten darunter -> Pumpe an [C]
  kp: 1.0,          // P-Anteil [s Motorlaufzeit je K]
  ki: 0.2,          // I-Anteil [s je K*min]
  i_max: 20,        // Begrenzung Integrator [K*min]
  tb: 1.0,          // Totband [K]
  rampe: 0.5,       // max. Anstieg Vorlauf-Soll [K/min]
  int_s: 30,        // Regelintervall [s]
  hb_s: 300,        // Heartbeat an B spaetestens alle ... [s]
  lauf_s: 120,      // Motorlaufzeit ZU->AUF [s]
  ref_s: 155,       // Dauer Referenzfahrt (> maxtime von B) [s]
  reref_h: 24,      // Re-Referenzierung alle ... Stunden (0 = aus)
  kick: true,       // Pumpenkick im Sommer
  kick_h: 168,      // Pumpenkick nach ... Stunden Stillstand
  kick_s: 60,       // Dauer Pumpenkick [s]
  start_max: 60,    // max. geschaetzte Startposition [%]
  start_std: 20,    // Startposition ohne Mischdaten [%]
  sprung: 10        // max. Sprung zwischen zwei Messungen [K]
};
var KVS_KEY = "wg_cfg";

// ---------------------------------------------------------------------
// 3) IMPULS-PROTOKOLL (muss zu slave_B.js passen)
// ---------------------------------------------------------------------
var P_K = 1;        // kurzer Impuls [s]
var P_L = 3;        // langer Impuls [s]
var P_GAP = 1;      // Pause zwischen Impulsen [s]
var P_END = 1.5;    // Sequenz-Ende-Erkennung bei B [s]
var P_RESERVE = 2.5; // Reserve nach Ausfuehrung bei B (inkl. Richtungswechsel-Pause) [s]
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

function log(s) { print("[WG-A] " + s); }
function now() { return Shelly.getUptimeMs() / 1000; }
function r1(x) { if (x === null || x === undefined) return "--"; return "" + (Math.round(x * 10) / 10); }
function clamp(x, a, b) { if (x < a) return a; if (x > b) return b; return x; }

// ---------------------------------------------------------------------
// Konfiguration aus KVS laden und mit Standardwerten zusammenfuehren
// ---------------------------------------------------------------------
function loadCfg(erstesMal, cb) {
  Shelly.call("KVS.Get", { key: KVS_KEY }, function (res, err) {
    var s = null;
    if (err === 0 && res && typeof res.value === "string") {
      try { s = JSON.parse(res.value); } catch (e) { s = null; log("KVS '" + KVS_KEY + "' ist kein gueltiges JSON -> Standardwerte"); }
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

// ---------------------------------------------------------------------
// Fuehler-Zuordnung ueber 1-Wire-Adressen (SensorAddon.GetPeripherals)
// ---------------------------------------------------------------------
function normAddr(a) { return ("" + a).toLowerCase().trim(); }
function hexToDec(a) {
  var p = a.split(":"), o = [], i, v;
  for (i = 0; i < p.length; i++) {
    v = parseInt(p[i], 16);
    if (isNaN(v)) return "";
    o.push("" + v);
  }
  return o.join(":");
}
function addrOk(a) { return typeof a === "string" && a.length > 0 && a.indexOf("x") < 0; }

function mapSensors(cb) {
  Shelly.call("SensorAddon.GetPeripherals", {}, function (res, err) {
    var list = (err === 0 && res && res.ds18b20) ? res.ds18b20 : null;
    var r, k, s, a, d, pa, gef;
    if (list === null) {
      log("Add-on-Peripherie nicht lesbar -> feste Komponenten-IDs");
    } else {
      for (k in list) {
        var st = Shelly.getComponentStatus(k);
        log("Gefunden: " + k + " addr " + list[k].addr + " = " + r1(st ? st.tC : null) + " C");
      }
    }
    for (r in SENS) {
      s = SENS[r];
      F[r] = { last: null, err: 0, jump: 0, defekt: false };
      if (list === null || !addrOk(s.addr)) {
        log("Fuehler " + s.name + " -> temperature:" + s.cid + (addrOk(s.addr) ? "" : " (Adresse noch Platzhalter)"));
        continue;
      }
      a = normAddr(s.addr);
      d = hexToDec(a);
      gef = false;
      for (k in list) {
        pa = normAddr(list[k].addr);
        if (pa === a || pa === d) {
          s.cid = parseInt(k.split(":")[1]);
          gef = true;
          break;
        }
      }
      log("Fuehler " + s.name + " -> temperature:" + s.cid + (gef ? " (per Adresse)" : " (ADRESSE NICHT GEFUNDEN, Ersatz-ID)"));
    }
    cb();
  });
}

// ---------------------------------------------------------------------
// Fuehler lesen mit Fehlertoleranz
//  - ungueltig: null, ausserhalb -40..120 C
//  - Ausreisser: Sprung > CFG.sprung (nach 5 gleichen Spruengen akzeptiert)
//  - bis zu 4 Fehler: letzter gueltiger Wert; ab 5 Fehlern in Folge: defekt (null)
// ---------------------------------------------------------------------
function readS(r) {
  var f = F[r];
  var st = Shelly.getComponentStatus("temperature:" + SENS[r].cid);
  var v = (st && typeof st.tC === "number") ? st.tC : null;
  if (v === null || v < -40 || v > 120) {
    f.err++;
    if (f.err === 5) { f.defekt = true; log("FEHLER: Fuehler " + SENS[r].name + " defekt (5 Fehler in Folge)"); }
    return f.defekt ? null : f.last;
  }
  if (f.last !== null && Math.abs(v - f.last) > CFG.sprung && f.jump < 4) {
    f.jump++;
    log("Ausreisser " + SENS[r].name + ": " + r1(v) + " C verworfen (letzter " + r1(f.last) + ")");
    return f.last;
  }
  if (f.defekt) log("Fuehler " + SENS[r].name + " wieder OK");
  f.jump = 0;
  f.err = 0;
  f.defekt = false;
  f.last = v;
  return v;
}
function val(r) { return F[r].defekt ? null : F[r].last; }

// ---------------------------------------------------------------------
// Ausgaenge
// ---------------------------------------------------------------------
function setOut(on) { Shelly.call("Switch.Set", { id: 1, on: on }); }

function setPump(on, warum) {
  var st = Shelly.getComponentStatus("switch:0");
  var ist = st ? st.output : null;
  if (pumpOn === on && ist === on) return;
  pumpOn = on;
  Shelly.call("Switch.Set", { id: 0, on: on });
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
  var name = Q.shift();
  var c = CODES[name];
  var i = 0;
  txBusy = true;
  lastTx = now();
  if (!c.reset && c.dir !== 0) pos = clamp(pos + c.dir * c.mv * 100 / CFG.lauf_s, 0, 100);
  log("Sende " + c.txt + (c.dir !== 0 ? " -> Pos ca. " + r1(pos) + " %" : ""));
  var nachlauf = P_END + P_RESERVE + c.mv + (c.reset ? CFG.ref_s : 0);

  function impuls() {
    setOut(true);
    Timer.set(c.p[i] * 1000, false, function () {
      setOut(false);
      i++;
      if (i < c.p.length) {
        Timer.set(P_GAP * 1000, false, impuls);
      } else {
        Timer.set(nachlauf * 1000, false, function () {
          if (c.reset) {
            pos = 0;
            if (Q.length === 0) refFertig = true;
          }
          txBusy = false;
          txNext();
        });
      }
    });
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
  vlSoll = null;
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
  if (p.length < 2) return -1;
  var h = parseInt(p[0]), m = parseInt(p[1]);
  if (isNaN(h) || isNaN(m)) return -1;
  return h * 60 + m;
}
function raumSoll() {
  var sys = Shelly.getComponentStatus("sys");
  var m = (sys && typeof sys.time === "string") ? hm(sys.time) : -1;
  var a = hm(CFG.t_komf), b = hm(CFG.t_abs);
  if (m < 0 || a < 0 || b < 0) { raumTxt = "Standard (keine Uhrzeit)"; return CFG.tr_std; }
  var komf = (a <= b) ? (m >= a && m < b) : (m >= a || m < b);
  raumTxt = komf ? "Komfort" : "Absenkung";
  return komf ? CFG.tr_komf : CFG.tr_abs;
}

// ---------------------------------------------------------------------
// Regelung (alle CFG.int_s Sekunden)
// ---------------------------------------------------------------------
function regeln(dt) {
  var t = now();
  var vl = readS("vl"), rl = readS("rl"), zl = readS("zl"), taM = readS("aus"), ti = readS("inn");
  var ta = (taM !== null) ? taM : CFG.ta_ers;
  M = { vl: vl, rl: rl, zl: zl, ta: taM, ti: ti };

  // Betriebsart
  var frost = (taM !== null && taM < CFG.frost_a) || (ti !== null && ti < CFG.frost_i);
  if (!sommer && ta > CFG.heizgr) { sommer = true; log("Heizgrenze ueberschritten (Aussen " + r1(ta) + " C) -> Sommerbetrieb"); }
  else if (sommer && ta < CFG.heizgr - CFG.heizgr_hy) { sommer = false; log("Heizgrenze unterschritten (Aussen " + r1(ta) + " C) -> Heizbetrieb"); }
  var warHeizen = heizen;
  heizen = !sommer || frost;
  if (frost && sommer && warHeizen !== heizen) log("FROSTSCHUTZ aktiv (Aussen " + r1(taM) + " C, Innen " + r1(ti) + " C)");

  // Heizkurve + Raumkorrektur
  var tr = raumSoll();
  var ziel = tr + CFG.steil * (tr - ta) + CFG.offs;
  if (ti !== null) ziel += CFG.k_raum * (tr - ti);
  ziel = clamp(ziel, CFG.vl_min, CFG.vl_max);
  vlZiel = ziel;
  // Rampenbegrenzung nur nach oben (gegen Schwingen/Ueberschwingen)
  if (vlSoll === null) vlSoll = (vl !== null && vl < ziel) ? vl : ziel;
  else if (ziel > vlSoll) vlSoll = Math.min(ziel, vlSoll + CFG.rampe * dt / 60);
  else vlSoll = ziel;

  // Pumpe
  if (modus === "REF") setPump(true, "Referenzfahrt");
  else if (heizen) setPump(true, frost ? "Frostschutz" : "Heizbetrieb");
  else {
    if (CFG.kick && kickBis === 0 && t - lastPumpRun >= CFG.kick_h * 3600) {
      kickBis = t + CFG.kick_s;
      log("Pumpenkick " + CFG.kick_s + " s");
    }
    if (kickBis > 0 && t < kickBis) setPump(true, "Pumpenkick");
    else { kickBis = 0; setPump(false, "Sommerbetrieb"); }
  }
  if (pumpOn) lastPumpRun = t;

  if (modus !== "RUN") return;

  // Sommer: Mischer einmal komplett zu
  if (!heizen) {
    if (!zuGefahren) { Q = []; integ = 0; zuGefahren = true; log("Sommerbetrieb: Mischer ZU"); enqueue("RESET"); }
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

  // PI-Regler mit Totband, Ausgabe als Impulse
  var e = vlSoll - vl;
  if (Math.abs(e) <= CFG.tb) { uebCnt = 0; return; }
  var anEndlage = (e > 0 && pos >= 100) || (e < 0 && pos <= 0);
  if (!anEndlage) integ = clamp(integ + e * dt / 60, -CFG.i_max, CFG.i_max);
  var mv = CFG.kp * e + CFG.ki * integ;
  if (mv * e <= 0) return;              // I-Anteil arbeitet gegen Abweichung -> warten
  var a = Math.abs(mv);
  var code = null;
  if (a >= 8 && !anEndlage) code = (e > 0) ? "AUF_G" : "ZU_G";
  else if (a >= 1.5) code = (e > 0) ? "AUF_K" : "ZU_K";
  if (code === null) return;
  // An der Endlage max. 3 kleine Schritte weiter (Auf-/Zudruecken = Re-Referenz)
  if (anEndlage) { if (uebCnt >= 3) return; uebCnt++; } else uebCnt = 0;
  enqueue(code);
}

function statusLog() {
  log("Status: " + modus + (heizen ? "/Heizen" : "/Sommer") +
    " | VL " + r1(M.vl) + " (Soll " + r1(vlSoll) + ", Kurve " + r1(vlZiel) + ")" +
    " RL " + r1(M.rl) + " ZL " + r1(M.zl) +
    " | Aussen " + r1(M.ta) + " Innen " + r1(M.ti) +
    " | Raum-Soll " + r1(raumSoll()) + " " + raumTxt +
    " | Pos ca. " + r1(pos) + " % | Pumpe " + (pumpOn ? "EIN" : "AUS") + " | Queue " + Q.length);
}

// ---------------------------------------------------------------------
// Haupttakt (alle 5 s)
// ---------------------------------------------------------------------
function tick() {
  var t = now();
  if (modus === "REF" && refFertig) finishRef();
  if (lastCtrl === 0 || t - lastCtrl >= CFG.int_s) {
    var dt = (lastCtrl > 0) ? (t - lastCtrl) : CFG.int_s;
    lastCtrl = t;
    regeln(dt);
  }
  if (modus === "RUN" && heizen && CFG.reref_h > 0 && !txBusy && Q.length === 0 &&
      val("vl") !== null && t - lastRef >= CFG.reref_h * 3600) {
    startRef(pos);
  }
  if (!txBusy && Q.length === 0 && t - lastTx >= CFG.hb_s) enqueue("HB");
  if (t - lastCfgLoad >= 300) { lastCfgLoad = t; loadCfg(false, null); }
  if (t - lastStatus >= 300) { lastStatus = t; statusLog(); }
}

// ---------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------
log("Start Master Wintergarten-Heizung");
setOut(false);
loadCfg(true, function () {
  lastCfgLoad = now();
  mapSensors(function () {
    lastTx = now();
    lastStatus = now();
    startRef(null);
    Timer.set(5000, true, tick);
    tick();
  });
});
