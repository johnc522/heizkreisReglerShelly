// Simulator fuer master_A.js + slave_B.js (virtuelle Zeit, Shelly-API-Mock)
// Aufruf: node sim/sim.js <szenario> [stunden]
//   Szenarien: normal | sommer | a_tot | b_reboot | vl_defekt | endlage
"use strict";
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var SZ = process.argv[2] || "normal";
var HOURS = parseFloat(process.argv[3] || "3");
var QUIET = process.env.QUIET === "1";
var DIR = path.join(__dirname, "..");

// ------------------------------------------------------------ Zeit/Events
var T = 0; // ms
var evq = [];
var seqNo = 0;
function at(t, fn) { evq.push({ t: t, n: seqNo++, fn: fn }); }
function hhmm(ms) {
  var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m + ":" + (x < 10 ? "0" : "") + x;
}
var PROBLEMS = [];
function problem(s) { PROBLEMS.push(hhmm(T) + " " + s); console.log("!!! " + hhmm(T) + " " + s); }

// ------------------------------------------------------------ Anlage
var plant = {
  valveS: 60,          // echte Motorposition [s von 0..120]
  motor: 0,            // +1 auf, -1 zu
  zl: 65, rl: 30, ta: -5, ti: 19,
  vlSens: 30,          // Fuehlerwert mit Traegheit
  vlDefekt: false,
  closeAmEndlageWirkt: true
};
function vlMix() { return plant.rl + (plant.valveS / 120) * (plant.zl - plant.rl); }

// ---- Fussbodenmodell (plant.modell === "boden") ----
// Estrich Tf (Waermespeicher), Raum Ti, Aussen Ta. Wasser: VL = Mischung aus ZL und RL,
// gibt im Boden Waerme ab (exponentielle Annaeherung an Tf), Rueckweg mit Laufzeit.
var BM = {
  Cf: 4.0e6,      // Waermekapazitaet Estrich+Platten [J/K] (8 cm, ca. 20 m2)
  Cr: 6.0e5,      // Raum (Luft, Moebel, Glas) [J/K]
  hfr: 160,       // Boden -> Raum [W/K]
  UA: 120,        // Raum -> aussen [W/K] (viel Glas)
  mc: 400,        // Massenstrom*cp [W/K]
  ntu: 1.4,       // Waermeuebertragung Rohr -> Estrich
  tot: 0,         // Totbereich Mischer [Anteil Motorweg], z.B. 0.35
  verz: 180,      // Laufzeit Wasser VL -> RL [s]
  tauVL: 90,      // Traegheit VL-Fuehler (Verbundrohr) [s]
  sonne: 0        // Sonneneintrag [W]
};
var RLbuf = [];
function mischAnteil() {
  var p = plant.valveS / 120;
  if (p <= BM.tot) return 0;
  return (p - BM.tot) / (1 - BM.tot);
}
function bodenStep(dtS) {
  var pumpe = A.sw[1];
  var x = mischAnteil();
  var rlRueck = RLbuf.length ? RLbuf[0] : plant.tf;
  var vl = pumpe ? x * plant.zl + (1 - x) * rlRueck : plant.vlWasser;
  var rlAus = plant.tf + (vl - plant.tf) * Math.exp(-BM.ntu);
  var qW = pumpe ? BM.mc * (vl - rlAus) : 0;
  plant.tf += (qW - BM.hfr * (plant.tf - plant.ti)) * dtS / BM.Cf;
  plant.ti += (BM.hfr * (plant.tf - plant.ti) - BM.UA * (plant.ti - plant.ta) + BM.sonne) * dtS / BM.Cr;
  if (pumpe) {
    RLbuf.push(rlAus);
    while (RLbuf.length > BM.verz / dtS) RLbuf.shift();
    plant.vlWasser = vl;
    plant.rlWasser = RLbuf[0];
  } else {
    // stehendes Wasser naehert sich langsam der Umgebung an
    plant.vlWasser += (plant.tf - plant.vlWasser) * dtS / 1800;
    plant.rlWasser += (plant.tf - plant.rlWasser) * dtS / 1800;
  }
  plant.vlSens += (plant.vlWasser - plant.vlSens) * Math.min(1, dtS / BM.tauVL);
  plant.rl = plant.rlWasser;
}

function plantStep(dtS) {
  plant.valveS = Math.max(0, Math.min(120, plant.valveS + plant.motor * dtS));
  if (plant.modell === "boden") { bodenStep(dtS); return; }
  var tau = 60; // s Fuehler-/Leitungstraegheit
  plant.vlSens += (vlMix() - plant.vlSens) * Math.min(1, dtS / tau);
}

// ------------------------------------------------------------ Geraet
function makeDevice(name, file) {
  var d = {
    name: name, file: file, dead: false, timers: {}, tid: 1, maxTimers: 0,
    calls: 0, maxCalls: 0, evh: [], sth: [], kvs: {}, gen: 0,
    status: {}
  };
  d.log = function (s) { if (!QUIET) console.log(hhmm(T) + " " + s); };
  d.start = function () {
    d.dead = false; d.timers = {}; d.evh = []; d.sth = []; d.calls = 0; d.gen++;
    var gen = d.gen;
    function guard(fn) {
      return function () {
        if (d.dead || d.gen !== gen) return;
        try { fn.apply(null, arguments); }
        catch (e) { d.dead = true; problem(name + " Script-Absturz: " + e.message); }
      };
    }
    var Timer = {
      set: function (ms, rep, cb) {
        var id = d.tid++;
        d.timers[id] = true;
        var n = Object.keys(d.timers).length;
        if (n > d.maxTimers) d.maxTimers = n;
        if (n > 5) problem(name + ": mehr als 5 Timer gleichzeitig (" + n + ")");
        var fire = guard(function () {
          if (!d.timers[id]) return;
          if (!rep) delete d.timers[id];
          else at(T + ms, fire);
          cb();
        });
        at(T + ms, fire);
        return id;
      },
      clear: function (id) { delete d.timers[id]; }
    };
    var Shelly = {
      getUptimeMs: function () { return T - d.bootT; },
      getComponentStatus: function (k) { return d.getStatus(k); },
      addEventHandler: function (f) { d.evh.push(guard(f)); },
      addStatusHandler: function (f) { d.sth.push(guard(f)); },
      call: function (m, p, cb) {
        d.calls++;
        if (d.calls > d.maxCalls) d.maxCalls = d.calls;
        if (d.calls > 5) problem(name + ": mehr als 5 Shelly.call gleichzeitig");
        // RPC wirkt erst nach der Bearbeitungszeit (auf dem Shelly variabel)
        var lat = d.latenz ? d.latenz(m) : 30;
        at(T + lat, guard(function () {
          var res = d.rpc(m, p || {});
          d.calls--;
          if (cb) cb(res[0], res[1], res[2]);
        }));
        at(T + lat, function () { if (d.dead) d.calls = Math.max(0, d.calls - 1); });
      }
    };
    var ctx = vm.createContext({
      Shelly: Shelly, Timer: Timer,
      print: function (s) { d.log(s); }
    });
    d.bootT = T;
    // Shelly-JS ist eingeschraenkt: Funktionen entfernen, die dort fehlen (koennen)
    vm.runInContext("delete Array.prototype.shift; delete Array.prototype.unshift; delete Array.prototype.pop;" +
      "delete Array.prototype.join; delete String.prototype.trim; delete String.prototype.toLowerCase;" +
      "delete String.prototype.toUpperCase; isNaN = undefined; Math.min = undefined; Math.max = undefined;", ctx);
    try { vm.runInContext(fs.readFileSync(path.join(DIR, file), "utf8"), ctx); }
    catch (e) { d.dead = true; problem(name + " Start-Absturz: " + e.message); }
  };
  d.stop = function () { d.dead = true; d.timers = {}; d.log("[SIM] Script " + name + " gestoppt"); };
  return d;
}

// ------------------------------------------------------------ Shelly A
var A = makeDevice("A", "master_A.js");
A.sw = [false, false];
A.timeStr = null; // null = keine Uhrzeit
A.pumpeW = parseFloat(process.env.PUMPE_W || "11.2"); // Pumpenleistung [W]
A.vc = {};        // virtuelle Komponenten: key -> Wert
A.vcSets = 0;
A.periph = { "temperature:100": { addr: "40:38:72:72:0:0:0:49" }, "temperature:101": { addr: "40:78:18:110:0:0:0:2" },
  "temperature:102": { addr: "40:97:238:112:0:0:0:58" }, "temperature:103": { addr: "40:151:178:220:0:0:0:245" },
  "temperature:104": { addr: "40:29:225:223:0:0:0:131" } };
A.idRolle = { 100: "aus", 101: "inn", 102: "vl", 103: "rl", 104: "zl" };
A.getStatus = function (k) {
  if (k === "switch:0") return { id: 0, output: A.sw[0] };
  if (k === "switch:1") return { id: 1, output: A.sw[1], apower: A.sw[1] ? A.pumpeW : 0 };
  if (k === "sys") return { time: A.timeStr };
  if (A.vc[k] !== undefined) return { value: A.vc[k] };
  if (k === "voltmeter:100") {
    if (A.ntcAb) return { id: 100, voltage: null, errors: ["read"] };
    var R = 10000 * Math.exp(3950 * (1 / (plant.ta + 273.15) - 1 / 298.15));
    return { id: 100, voltage: Math.round(10 * R / (10000 + R) * 100) / 100 };
  }
  var m = /^temperature:(\d+)$/.exec(k);
  if (m) {
    var id = +m[1], v = null;
    var ro = A.idRolle[id];
    if (ro === "vl") v = plant.vlDefekt ? null : plant.vlSens;
    if (ro === "rl") v = plant.rl;
    if (ro === "zl") v = plant.zl;
    if (ro === "aus") v = plant.ta;
    if (ro === "inn") v = plant.ti;
    return { id: id, tC: v === null ? null : Math.round(v * 10) / 10 };
  }
  return null;
};
A.rpc = function (m, p) {
  if (m === "Switch.Set") {
    var was = A.sw[p.id];
    A.sw[p.id] = !!p.on;
    if (p.id === 0 && was !== A.sw[0]) {
      var st = A.sw[0];
      at(T + 30 + 20 + Math.random() * 60, function () { B.setInput(st); });
    }
    return [{ was_on: was }, 0, ""];
  }
  if (m === "KVS.Get") {
    if (A.kvs[p.key] === undefined) return [null, -105, "not found"];
    return [{ value: A.kvs[p.key] }, 0, ""];
  }
  if (m === "KVS.Set") { A.kvs[p.key] = p.value; return [{}, 0, ""]; }
  if (m === "Number.Set" || m === "Text.Set") {
    var key = (m === "Number.Set" ? "number:" : "text:") + p.id;
    if (A.vc[key] === undefined) { problem("A: " + m + " auf fehlende Komponente " + key); return [null, -105, "not found"]; }
    A.vc[key] = p.value; A.vcSets++;
    if (!QUIET) console.log(hhmm(T) + " [SIM] Anzeige " + key + " = " + p.value);
    return [null, 0, ""];
  }
  if (m === "SensorAddon.GetPeripherals") {
    return [{ ds18b20: A.periph }, 0, ""];
  }
  problem("A: unbekannter RPC " + m);
  return [null, -1, "unknown"];
};

// ------------------------------------------------------------ Shelly B
var B = makeDevice("B", "slave_B.js");
B.input = false;
B.cover = { state: "stopped", until: 0, gen: 0 };
B.getStatus = function (k) {
  if (k === "input:0") return { id: 0, state: B.input };
  if (k === "cover:0") return { id: 0, state: B.cover.state };
  return null;
};
B.setInput = function (st) {
  if (B.input === st) return;
  B.input = st;
  // Shelly sendet bei Typ "Schalter" eine Status-Aenderung; ob zusaetzlich ein
  // "toggle"-Event kommt, haengt von der Firmware ab -> beides simulieren
  var ev = { component: "input:0", name: "input", id: 0, now: T / 1000,
             info: { component: "input:0", id: 0, event: "toggle", state: st, ts: T / 1000 } };
  var stv = { component: "input:0", name: "input", id: 0, delta: { id: 0, state: st } };
  if (process.env.B_EVENTS !== "0") B.evh.forEach(function (f) { f(ev); });
  B.sth.forEach(function (f) { f(stv); });
};
function coverMove(dir, dur) {
  var c = B.cover;
  c.gen++;
  var g = c.gen;
  if (dir < 0 && c.state === "closed" && !plant.closeAmEndlageWirkt) return;
  if (dir > 0 && c.state === "open") return;
  plant.motor = dir;
  c.state = dir > 0 ? "opening" : "closing";
  at(T + dur * 1000, function () {
    if (B.cover.gen !== g) return;
    plant.motor = 0;
    if (dur >= 150) c.state = dir > 0 ? "open" : "closed"; else c.state = "stopped";
  });
}
B.rpc = function (m, p) {
  if (m === "Cover.Open") { coverMove(1, p.duration !== undefined ? p.duration : 150); return [null, 0, ""]; }
  if (m === "Cover.Close") { coverMove(-1, p.duration !== undefined ? p.duration : 150); return [null, 0, ""]; }
  if (m === "Cover.Stop") {
    B.cover.gen++; plant.motor = 0;
    if (B.cover.state === "opening" || B.cover.state === "closing") B.cover.state = "stopped";
    return [null, 0, ""];
  }
  problem("B: unbekannter RPC " + m);
  return [null, -1, "unknown"];
};
// Plausibilitaet: AUF und ZU nie gleichzeitig ist durch Cover-Modell gegeben

// ------------------------------------------------------------ Szenario
var stats = { maxAbw: 0, samples: 0, sumAbs: 0, posDiffMax: 0 };
function aPos() {
  // geschaetzte Position aus A-Log nicht direkt zugreifbar -> ueber Status-Log
  return null;
}
var lastStatusPrint = 0;
function monitor() {
  var real = plant.valveS / 1.2;
  if (!QUIET || T - lastStatusPrint >= 600000) {
    // kompakte Anlagen-Zeile alle 10 min
    if (T - lastStatusPrint >= 600000) {
      lastStatusPrint = T;
      console.log(hhmm(T) + " [SIM] Ventil real " + real.toFixed(1) + " % | VL-Fuehler " + plant.vlSens.toFixed(1) +
        " | Pumpe " + (A.sw[1] ? "EIN" : "AUS") + " | Aussen " + plant.ta + " Innen " + plant.ti);
    }
  }
}

function setup() {
  A.kvs = {};
  if (SZ === "normal") { plant.ta = -10; plant.ti = 17; }
  if (SZ === "sommer") { plant.ta = 10; at(3600e3, function () { plant.ta = 22; console.log("[SIM] Aussen -> 22 C"); });
                         at(2 * 3600e3, function () { plant.ta = 5; console.log("[SIM] Aussen -> 5 C"); }); }
  if (SZ === "a_tot") { at(1800e3, function () { A.stop(); }); at(5000e3, function () { A.start(); }); }
  if (SZ === "b_reboot") { at(3600e3, function () { B.stop(); console.log("[SIM] B Neustart"); B.start(); }); }
  if (SZ === "vl_defekt") { at(3600e3, function () { plant.vlDefekt = true; console.log("[SIM] VL-Fuehler ab"); });
                            at(5400e3, function () { plant.vlDefekt = false; console.log("[SIM] VL-Fuehler wieder dran"); }); }
  if (SZ === "endlage") { plant.ta = -20; plant.zl = 45; }
  if (SZ === "endlage_hart") { plant.ta = -20; plant.zl = 45; plant.closeAmEndlageWirkt = false; }
  if (SZ === "drift_zu") { plant.ta = -10; plant.ti = 17;
    at(3600e3, function () { plant.valveS = 70; console.log("[SIM] Ventil von Hand auf 58 % (A weiss nichts)"); }); }
  if (SZ === "drift_auf") { plant.ta = -15; plant.ti = 17; plant.zl = 42;
    at(3600e3, function () { plant.valveS = 20; console.log("[SIM] Ventil von Hand auf 17 % (A weiss nichts)"); }); }
  if (SZ === "kalt") { plant.ta = -15; plant.zl = 36; }
  if (SZ === "b_spaet") { B.delay = 12000; }
  if (SZ === "tisch") {
    at(1800e3, function () { A.kvs.wg_sim = '{"aus":25}'; console.log("[SIM] KVS wg_sim aus=25"); });
    at(3600e3, function () { A.kvs.wg_sim = '{"vl":null}'; console.log("[SIM] KVS wg_sim vl=null"); });
    at(5400e3, function () { delete A.kvs.wg_sim; console.log("[SIM] KVS wg_sim geloescht"); }); }
  if (SZ === "85grad") { plant.ta = 85; plant.ti = 85;
    at(32000, function () { plant.ta = -5; plant.ti = 19; console.log("[SIM] Aussen/Innen wieder normal"); });
    at(1800e3, function () { plant.ta = 60; console.log("[SIM] Aussen dauerhaft 60 (Fuehler kaputt)"); }); }
  if (SZ === "virt") { plant.ta = -5; A.timeStr = "10:00";
    A.vc = { "number:200": 21, "number:201": 16, "text:200": "06:00", "text:201": "22:00", "enum:200": "auto",
             "number:202": 0, "number:203": 0, "text:202": "", "number:204": 0 };
    at(3600e3, function () { A.vc["number:200"] = 22.5; console.log("[SIM] Raum Komfort -> 22.5"); });
    at(4500e3, function () { A.timeStr = "23:00"; console.log("[SIM] Uhrzeit 23:00"); });
    at(5400e3, function () { A.vc["text:201"] = "25:99"; console.log("[SIM] Beginn Absenkung -> 25:99 (ungueltig)"); });
    at(6300e3, function () { A.vc["enum:200"] = "aus"; console.log("[SIM] Betriebsart -> aus"); });
    at(8100e3, function () { plant.ta = 0; plant.ti = 4; console.log("[SIM] Innen 4 C (Frost)"); });
    at(9000e3, function () { plant.ti = 19; A.vc["enum:200"] = "komfort"; console.log("[SIM] Innen 19, Betriebsart -> komfort"); });
    at(10800e3, function () { A.vc["number:200"] = 99; console.log("[SIM] Raum Komfort -> 99 (ungueltig)"); }); }
  if (SZ === "virt_teil") { plant.ta = -5; A.timeStr = "10:00"; A.vc = { "enum:200": "komfort" }; }
  if (SZ === "innen_warm") { plant.ta = 5;
    at(3600e3, function () { plant.ti = 23; console.log("[SIM] Innen 23 C (Sonne)"); });
    at(4 * 3600e3, function () { plant.ti = 21; console.log("[SIM] Innen 21 C"); });
    at(5 * 3600e3, function () { plant.ti = 19.5; console.log("[SIM] Innen 19.5 C"); }); }
  if (SZ === "vl_fehlt") { plant.ta = -10; plant.ti = 17; delete A.periph["temperature:102"];
    at(3600e3, function () { A.periph["temperature:102"] = { addr: "40:97:238:112:0:0:0:58" }; console.log("[SIM] VL-Fuehler wieder am Add-on"); }); }
  if (SZ === "jitter") { plant.ta = -10; plant.ti = 17;
    A.latenz = function (m) { return m === "Switch.Set" ? 30 + Math.random() * 670 : 30 + Math.random() * 200; }; }
  if (SZ === "virt_aus") { plant.ta = -5; A.timeStr = "10:00"; A.kvs.wg_cfg = '{"vk":false}';
    A.vc = { "number:200": 21, "number:201": 16, "text:200": "06:00", "text:201": "22:00", "enum:200": "aus",
             "number:202": 0, "number:203": 0, "text:202": "" }; }
  if (SZ === "ntc") { plant.ta = -8; plant.ti = 17;
    at(3600e3, function () { A.ntcAb = true; console.log("[SIM] NTC-Leitung unterbrochen"); });
    at(5400e3, function () { A.ntcAb = false; plant.ta = -6; console.log("[SIM] NTC wieder da"); }); }
  // ---- Szenarien mit Fussbodenmodell
  function bodenInit(tf, ti, ta, uhrMin) {
    plant.modell = "boden"; plant.tf = tf; plant.ti = ti; plant.ta = ta; plant.zl = 40;
    plant.vlWasser = tf; plant.rlWasser = tf; plant.vlSens = tf; plant.rl = tf; plant.valveS = 0;
    plant.uhrStart = uhrMin;
  }
  if (SZ === "kennlinie") { bodenInit(22, 15, 1, 600); BM.tot = 0.35; A.kvs.wg_cfg = '{"kennlinie":1,"steil":1.0}'; }
  if (SZ === "bk_kurve") { bodenInit(19, 13, 1, 240); A.kvs.wg_cfg = '{"steil":1.2}'; }
  if (SZ === "bk_boden") { bodenInit(19, 13, 1, 240); A.kvs.wg_cfg = '{"steil":1.2,"boden":1}'; }
  if (SZ === "bk_kurve_tot") { bodenInit(19, 13, 1, 240); BM.tot = 0.35; A.kvs.wg_cfg = '{"steil":1.2}'; }
  if (SZ === "bk_boden_tot") { bodenInit(19, 13, 1, 240); BM.tot = 0.35; A.kvs.wg_cfg = '{"steil":1.2,"boden":1}'; }
  // Frostschutz: Betriebsart Aus bei -10 C (Raum kuehlt aus) bzw. Innen zu warm bei 1 C (nur Kontrolle)
  if (SZ === "frost_aus") { bodenInit(9, 8, -10, 600); A.vc = { "enum:200": "aus" }; }
  if (SZ === "frost_warm") { bodenInit(26, 19, -3, 1320); A.kvs.wg_cfg = '{"boden":1}'; }
  if (SZ === "frost_warm_k") { bodenInit(26, 19, -3, 1320); A.kvs.wg_cfg = '{"steil":1.2}'; }
  if (process.env.WG_CFG) A.kvs.wg_cfg = process.env.WG_CFG;
  if (process.env.SONNE) { at(parseFloat(process.env.SONNE) * 3600e3, function () { BM.sonne = 1500; console.log("[SIM] Sonne 1500 W"); });
                           at((parseFloat(process.env.SONNE) + 4) * 3600e3, function () { BM.sonne = 0; console.log("[SIM] Sonne weg"); }); }
  if (SZ === "stoerung") { plant.ta = -5;
    // Kesseltemperatur schwankt
    at(5400e3, function () { plant.zl = 55; console.log("[SIM] ZL -> 55"); });
    at(7200e3, function () { plant.zl = 70; console.log("[SIM] ZL -> 70"); }); }
}

// ------------------------------------------------------------ Lauf
setup();
at(B.delay || 0, function () { B.start(); });
at(200, function () { A.start(); });
// Anlagen-Schritt alle 1 s
var lastBoden = -1e12, bodenStat = [];
function uhr() {
  var m = Math.floor(plant.uhrStart + T / 60000) % 1440;
  return (m < 600 ? "0" : "") + Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
}
function bodenMonitor() {
  if (plant.modell !== "boden") return;
  if (plant.uhrStart !== undefined) A.timeStr = uhr();
  bodenStat.push({ t: T, uhr: A.timeStr, ti: plant.ti });
  if (T - lastBoden >= 1800e3) {
    lastBoden = T;
    console.log(hhmm(T) + " [BODEN] Uhr " + A.timeStr + " | Innen " + plant.ti.toFixed(2) + " | Estrich " + plant.tf.toFixed(1) +
      " | VL " + plant.vlWasser.toFixed(1) + " RL " + plant.rl.toFixed(1) + " | Mischer real " + (plant.valveS / 1.2).toFixed(0) +
      " % (wirksam " + (mischAnteil() * 100).toFixed(0) + " %) | Pumpe " + (A.sw[1] ? "EIN" : "AUS"));
  }
}
(function stepLoop() { at(T + 1000, function () { plantStep(1); monitor(); bodenMonitor(); stepLoop(); }); })();

var END = HOURS * 3600e3;
while (evq.length) {
  evq.sort(function (a, b) { return a.t - b.t || a.n - b.n; });
  var e = evq.shift();
  if (e.t > END) break;
  T = e.t;
  e.fn();
}
console.log("\n==== Ende " + SZ + " nach " + HOURS + " h ====");
if (plant.modell === "boden" && bodenStat.length) {
  // Komfortzeit 08:00-22:00 (2 h nach Komfortbeginn), je Tag min/max Innen
  var tage = {};
  bodenStat.forEach(function (s) {
    if (!s.uhr || s.uhr < "08:00" || s.uhr >= "22:00") return;
    var tag = Math.floor((s.t / 60000 + plant.uhrStart) / 1440);
    if (!tage[tag]) tage[tag] = { min: 99, max: -99, sum: 0, n: 0 };
    var d = tage[tag]; d.min = Math.min(d.min, s.ti); d.max = Math.max(d.max, s.ti); d.sum += s.ti; d.n++;
  });
  Object.keys(tage).forEach(function (k) {
    var d = tage[k];
    console.log("Tag " + k + " Komfortzeit 08-22 Uhr: Innen min " + d.min.toFixed(2) + " max " + d.max.toFixed(2) + " Mittel " + (d.sum / d.n).toFixed(2));
  });
}
console.log("Ventil real " + (plant.valveS / 1.2).toFixed(1) + " %, VL " + plant.vlSens.toFixed(1));
console.log("max Timer A/B: " + A.maxTimers + "/" + B.maxTimers + ", max Calls A/B: " + A.maxCalls + "/" + B.maxCalls);
if (A.vcSets) console.log("Anzeige-Schreibvorgaenge: " + A.vcSets);
console.log(PROBLEMS.length ? "PROBLEME:\n" + PROBLEMS.join("\n") : "keine Laufzeit-Probleme");
