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
  K_MIN: 0.4,       // kurzer Impuls (soll 1 s): 0,4 .. GRENZE [s]
  GRENZE: 2.0,      // darunter kurz, ab hier lang [s]
  L_MAX: 4.5,       // langer Impuls (soll 3 s): GRENZE .. 4,5 [s]
  END_MS: 2000,     // Pause > 2 s = Sequenz-Ende [ms] (Impulspause von A: 1 s)
  WD_S: 1800,       // Watchdog 30 min [s]
  MAXTIME: 150,     // Cover maxtime = Dauer "komplett zu" [s]
  PAUSE: 1.0,       // Pause nach jeder Fahrt [s]
  DIRWECHSEL: 1.0,  // zusaetzliche Pause bei Richtungswechsel [s]
  COVER: 0,         // Cover-ID
  INPUT: "input:0", // Eingang SW1
  EQ_MAX: 10,       // max. Befehle in der Warteschlange
  START_REF: false  // true = beim Start selbst komplett zufahren. Standard aus:
                    // A schickt beim Start ohnehin RESET; ein Neustart nur von B
                    // wuerde sonst die Positionsschaetzung von A verfaelschen.
                    // Faellt A aus, faehrt der Watchdog nach WD_S zu.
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

var seq = "";              // erkannte Impulse als Text, z.B. "LL"
var seqOk = true;
var tRise = -1;
var endTimer = null;
var EQ = [];
var busy = false;
var cur = null;           // gerade ausgefuehrter Befehl
var inState = null;       // letzter bekannter Zustand von SW1
var lastDir = 0;
var lastValid = 0;
var failsafe = false;
var zuSicher = false;     // Komplett-Zu beendet, seitdem kein AUF -> Watchdog pausiert

function log(s) { print("[WG-B] " + s); }
function now() { return Shelly.getUptimeMs() / 1000; }
function r2(x) { return "" + (Math.round(x * 100) / 100); }
// Shelly-JS kennt kein Array.shift() -> neues Array ohne erstes Element
function ohneErstes(a) { var r = [], i; for (i = 1; i < a.length; i++) r.push(a[i]); return r; }

// ---------------------------------------------------------------------
// Ausfuehrung (seriell, mit Pausen; Cover verhindert AUF+ZU gleichzeitig)
// ---------------------------------------------------------------------
function execNext() {
  if (busy || EQ.length === 0) return;
  var c = EQ[0];
  EQ = ohneErstes(EQ);
  busy = true;
  cur = c;
  if (c.dir > 0 && zuSicher) { zuSicher = false; log("AUF -> Watchdog wieder aktiv"); }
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
        cur = null;
        if (c.full && !zuSicher) { zuSicher = true; log("Mischer sicher zu -> Watchdog pausiert bis zum naechsten AUF"); }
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
  if (c.full) {
    EQ = [];                            // komplett zu ersetzt alles Wartende
    if (busy && cur !== null && cur.full) {
      // Es laeuft bereits eine Komplett-Zu-Fahrt (volle maxtime) -> Mischer ist danach sicher zu
      log(c.txt + ": laufende Komplett-Zu-Fahrt (" + cur.txt + ") genuegt");
      return;
    }
  }
  if (EQ.length >= C.EQ_MAX) { log("Warteschlange voll, " + c.txt + " verworfen"); return; }
  EQ.push(c);
  execNext();
}

// ---------------------------------------------------------------------
// Dekodierung
// ---------------------------------------------------------------------
function klasse(w) {
  // breite Fenster: Schaltverzoegerungen bei A bzw. B verfaelschen die Laenge
  if (w >= C.K_MIN && w < C.GRENZE) return "K";
  if (w >= C.GRENZE && w <= C.L_MAX) return "L";
  return "?";
}

function decode() {
  endTimer = null;
  var s = seq;
  var ok = seqOk;
  seq = "";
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
  seq = seq + k;
  if (endTimer !== null) Timer.clear(endTimer);
  endTimer = Timer.set(C.END_MS, false, decode);
}

// Flanken von SW1. Je nach Firmware kommt die Aenderung als Status-Meldung
// und/oder als "toggle"-Event -> beide auswerten, doppelte Meldungen ueber
// den zuletzt bekannten Zustand herausfiltern.
function edge(state) {
  if (state !== true && state !== false) return;
  if (state === inState) return;
  inState = state;
  if (state) onRise(now()); else onFall(now());
}

Shelly.addStatusHandler(function (ev) {
  if (!ev || ev.component !== C.INPUT || !ev.delta) return;
  edge(ev.delta.state);
});

Shelly.addEventHandler(function (ev) {
  if (!ev || ev.component !== C.INPUT || !ev.info) return;
  if (ev.info.event !== "toggle") return;
  edge(ev.info.state);
});

(function () {
  var st = Shelly.getComponentStatus(C.INPUT);
  inState = (st && typeof st.state === "boolean") ? st.state : null;
  if (inState === true) log("Hinweis: SW1 ist beim Start EIN (Impuls von A laeuft oder Leitung/Ausgang haengt)");
})();

// ---------------------------------------------------------------------
// Watchdog: 30 min nichts Gueltiges von A -> Mischer ZU und dort bleiben.
// Pausiert, solange der Mischer nach einer Komplett-Zu-Fahrt sicher zu ist
// (bis zum naechsten AUF) - dann gibt es nichts zu schuetzen.
// ---------------------------------------------------------------------
Timer.set(30000, true, function () {
  if (!failsafe && !zuSicher && now() - lastValid > C.WD_S) {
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
if (C.START_REF) push({ dir: -1, dur: 0, full: true, txt: "Start-Referenz ZU" });
else log("Warte auf Impulse von A (ohne Impulse nach " + Math.round(C.WD_S / 60) + " min Fail-Safe ZU)");
