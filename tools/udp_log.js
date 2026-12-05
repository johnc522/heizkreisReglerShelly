// =====================================================================
// UDP-Log-Empfaenger fuer die Shellys (laeuft auf dem PC)
// Aufruf:  node tools\udp_log.js [port]        (Standard-Port 4444)
// Schreibt jede empfangene Zeile mit PC-Zeitstempel und Absender in
//   logs\udp_JJJJ-MM-TT.txt   (neue Datei je Tag)
// Beenden mit Strg+C. Laeuft ohne Zusatzpakete (nur Node.js).
// =====================================================================
"use strict";
var dgram = require("dgram");
var fs = require("fs");
var path = require("path");

var PORT = parseInt(process.argv[2] || "4444", 10);
var DIR = path.join(__dirname, "..", "logs");
if (!fs.existsSync(DIR)) fs.mkdirSync(DIR);

function zwei(n) { return (n < 10 ? "0" : "") + n; }
function datum(d) { return d.getFullYear() + "-" + zwei(d.getMonth() + 1) + "-" + zwei(d.getDate()); }
function zeit(d) { return zwei(d.getHours()) + ":" + zwei(d.getMinutes()) + ":" + zwei(d.getSeconds()); }

var namen = {};   // Absender-IP -> Kurzname (aus [WG-A] / [WG-B] erkannt)
var n = 0;

var sock = dgram.createSocket("udp4");
sock.on("message", function (msg, rinfo) {
  var d = new Date();
  var text = msg.toString("utf8").replace(/\r/g, "");
  var zeilen = text.split("\n");
  var datei = path.join(DIR, "udp_" + datum(d) + ".txt");
  var out = "";
  zeilen.forEach(function (z) {
    if (!z.trim()) return;
    var m = /\[(WG-[AB])\]/.exec(z);
    if (m) namen[rinfo.address] = m[1];
    out += datum(d) + " " + zeit(d) + " " + (namen[rinfo.address] || rinfo.address) + " " + z + "\n";
    n++;
  });
  if (out) fs.appendFileSync(datei, out);
});
sock.on("listening", function () {
  console.log("UDP-Log-Empfaenger laeuft auf Port " + PORT + ", schreibt nach " + DIR);
  console.log("Beenden mit Strg+C.");
});
sock.on("error", function (e) { console.error("Fehler: " + e.message); process.exit(1); });
sock.bind(PORT);

setInterval(function () { process.stdout.write("\rempfangene Zeilen: " + n + "   "); }, 10000);
