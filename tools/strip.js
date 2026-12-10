// Erzeugt eine kommentarfreie Upload-Fassung eines Shelly-Scripts.
// Aufruf: node tools/strip.js master_A.js   ->  upload/master_A.js
// Grund: Der Shelly kuerzt sehr grosse Scripts beim Speichern, und mJS haelt den
// Quelltext im RAM. Kommentare, Einrueckung und Leerzeilen kosten also Speicher.
var fs = require("fs"), path = require("path");
var src = process.argv[2];
if (!src) { console.error("Aufruf: node tools/strip.js <script.js>"); process.exit(1); }
var s = fs.readFileSync(src, "utf8").replace(/\r\n/g, "\n");
var out = "", i = 0, q = null;
while (i < s.length) {
  var c = s[i], n = s[i + 1];
  if (q) {                                   // in String
    out += c;
    if (c === "\\") { out += n; i += 2; continue; }
    if (c === q) q = null;
    i++; continue;
  }
  if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
  if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
  if (c === "/" && n === "*") { i = s.indexOf("*/", i + 2); i = i < 0 ? s.length : i + 2; continue; }
  out += c; i++;
}
var lines = out.split("\n"), res = [];
for (var k = 0; k < lines.length; k++) {
  var l = lines[k].replace(/\s+$/, "").replace(/^\s+/, "");
  if (l !== "") res.push(l);
}
var dst = path.join(path.dirname(src), "upload", path.basename(src));
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, res.join("\n") + "\n");
console.log(src + ": " + s.length + " -> " + fs.statSync(dst).size + " Bytes, " + dst);
