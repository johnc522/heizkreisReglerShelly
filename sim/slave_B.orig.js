// =====================================================================
// Wintergarten-Heizung  -  Shelly B (2PM Gen3, Cover-Modus)  -  SLAVE
// ---------------------------------------------------------------------
// Reiner Impuls-Aktor fuer den ESBE-Stellmotor (3-Punkt, 120 s Laufzeit).
// Eingang SW1 = input:0 (Typ "Schalter", detached) <- switch:1 von Shelly A
// Cover:0  Open = AUF (O1), Close = ZU (O2), maxtime 150 s
// Watchdog: 30 min ohne gueltige Sequenz -> Mischer ZU (Fail-Safe).
// "Run on startup" aktivieren!
// =====================================================================

var C = {
  T_K: 1.0,         // kurzer Impuls [s]
  T_L: 3.0,         // langer Impuls [s]
  TOL: 0.3,         // Toleranz Impulslaenge [s]
  END_MS: 1500,     // Pause > 1,5 s = Sequenz-Ende [ms]
  WD_S: 1800,       // Watchdog 30 min [s]
  MAXTIME: 150,     // Cover maxtime = Dauer "komplett zu" [s]
  PAUSE: 1.0,       // Pause nach jeder Fahrt [s]
  DIRWECHSEL: 1.0,  // zusaetzliche Pause bei Richtungswechsel [s]
  COVER: 0,         // Cover-ID
  INPUT: "input:0", // Eingang SW1
  EQ_MAX: 10        // max. Befehle in der Warteschlange
};

// Sequenz -> Befehl  (K = kurz 1 s, L = lang 3 s)
var CMDS = {
  "K":    { dir: 1,  dur: 2,  txt: "AUF 2 s" },
  "KK":   { dir: -1, dur: 2,  txt: "ZU 2 s" },
  "L":    { dir: 0,  dur: 0,  txt: "Heartbeat" },
  "LL":   { dir: 1,  dur: 10, txt: "AUF 10 s" },
  "LLL":  { dir: -1, dur: 10, txt: "ZU 10 s" },
  "LLLL": { dir: -1, dur: 0,  full: true, txt: "RESET (komplett zu)" }
};

var seq = [];
var seqOk = true;
var tRise = -1;
var endTimer = null;
var EQ = [];
var busy = false;
var lastDir = 0;
var lastValid = 0;
var failsafe = false;

function log(s) { print("[WG-B] " + s); }
function now() { return Shelly.getUptimeMs() / 1000; }
function r2(x) { return "" + (Math.round(x * 100) / 100); }

// ---------------------------------------------------------------------
// Ausfuehrung (seriell, mit Pausen; Cover verhindert AUF+ZU gleichzeitig)
// ---------------------------------------------------------------------
function execNext() {
  if (busy || EQ.length === 0) return;
  var c = EQ.shift();
  busy = true;
  var vorlauf = (lastDir !== 0 && c.dir !== lastDir) ? C.DIRWECHSEL : 0;
  lastDir = c.dir;

  function fahren() {
    var m = (c.dir > 0) ? "Cover.Open" : "Cover.Close";
    var p = { id: C.COVER };
    if (!c.full) p.duration = c.dur;
    log("Fahre " + c.txt);
    Shelly.call(m, p, function (res, err, msg) {
      if (err !== 0) log("FEHLER " + m + ": " + err + " " + msg);
    });
    var dauer = c.full ? (C.MAXTIME + 2) : (c.dur + 0.5);
    Timer.set(dauer * 1000, false, function () {
      Shelly.call("Cover.Stop", { id: C.COVER });
      Timer.set(C.PAUSE * 1000, false, function () {
        busy = false;
        log("Fertig: " + c.txt);
        execNext();
      });
    });
  }

  if (vorlauf > 0) {
    Shelly.call("Cover.Stop", { id: C.COVER });
    Timer.set(vorlauf * 1000, false, fahren);
  } else {
    fahren();
  }
}

function push(c) {
  if (c.full) EQ = [];                  // komplett zu ersetzt alles Wartende
  if (EQ.length >= C.EQ_MAX) { log("Warteschlange voll, " + c.txt + " verworfen"); return; }
  EQ.push(c);
  execNext();
}

// ---------------------------------------------------------------------
// Dekodierung
// ---------------------------------------------------------------------
function klasse(w) {
  if (Math.abs(w - C.T_K) <= C.TOL) return "K";
  if (Math.abs(w - C.T_L) <= C.TOL) return "L";
  return "?";
}

function decode() {
  endTimer = null;
  var s = seq.join("");
  var ok = seqOk;
  seq = [];
  seqOk = true;
  var cmd = ok ? CMDS[s] : undefined;
  if (cmd === undefined) {
    log("Sequenz '" + s + "' ungueltig -> verworfen");
    return;
  }
  lastValid = now();
  log("Sequenz '" + s + "' erkannt: " + cmd.txt);
  if (failsafe) { failsafe = false; log("Gueltige Impulse von A -> Fail-Safe beendet"); }
  if (cmd.dir === 0) return;
  push(cmd);
}

function onRise(t) {
  if (endTimer !== null) { Timer.clear(endTimer); endTimer = null; }
  tRise = t;
}

function onFall(t) {
  if (tRise < 0) return;                // Flanke ohne Beginn (z.B. nach Neustart)
  var w = t - tRise;
  tRise = -1;
  var k = klasse(w);
  if (k === "?") { seqOk = false; log("Impuls mit " + r2(w) + " s ausserhalb Toleranz"); }
  seq.push(k);
  if (endTimer !== null) Timer.clear(endTimer);
  endTimer = Timer.set(C.END_MS, false, decode);
}

Shelly.addEventHandler(function (ev) {
  if (!ev || ev.component !== C.INPUT || !ev.info) return;
  if (ev.info.event !== "toggle") return;
  if (ev.info.state === true) onRise(now());
  else if (ev.info.state === false) onFall(now());
});

// ---------------------------------------------------------------------
// Watchdog: 30 min nichts Gueltiges von A -> Mischer ZU und dort bleiben
// ---------------------------------------------------------------------
Timer.set(30000, true, function () {
  if (!failsafe && now() - lastValid > C.WD_S) {
    failsafe = true;
    log("WATCHDOG: seit " + Math.round((now() - lastValid) / 60) + " min kein Heartbeat/Befehl von A -> Mischer ZU (Fail-Safe)");
    push({ dir: -1, dur: 0, full: true, txt: "Fail-Safe ZU" });
  }
});

// ---------------------------------------------------------------------
// Start: Referenz = komplett zufahren
// ---------------------------------------------------------------------
log("Start Slave Mischer-Aktor");
lastValid = now();
push({ dir: -1, dur: 0, full: true, txt: "Start-Referenz ZU" });
