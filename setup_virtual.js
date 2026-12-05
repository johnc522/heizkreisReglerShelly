// =====================================================================
// Wintergarten-Heizung - auf Shelly A ausfuehren (einmalig bzw. nach Aenderungen):
//  1. legt die virtuellen Komponenten fuer Bedienung und Anzeige an
//     (bereits vorhandene werden uebersprungen, Werte bleiben erhalten)
//  2. legt die Gruppe "Wintergarten" (group:200) an
//  3. ordnet alle Komponenten der Gruppe zu (-> Hauptseite / App)
// Kann gefahrlos mehrfach ausgefuehrt werden.
// Danach Script stoppen und loeschen (NICHT "Run on startup").
// =====================================================================
var L = [
  { type: "enum", id: 200, config: { name: "Betriebsart", options: ["auto", "komfort", "absenkung", "aus"],
      default_value: "auto", persisted: true,
      meta: { ui: { view: "dropdown", titles: { auto: "Automatik (Zeiten)", komfort: "Komfort dauernd",
                                                 absenkung: "Absenkung dauernd", aus: "Aus (nur Frostschutz)" } } } } },
  { type: "number", id: 200, config: { name: "Raum Komfort", min: 5, max: 22, default_value: 16,
      persisted: true, meta: { ui: { view: "field", unit: "C", step: 0.5 } } } },
  { type: "number", id: 201, config: { name: "Raum Absenkung", min: 5, max: 22, default_value: 13,
      persisted: true, meta: { ui: { view: "field", unit: "C", step: 0.5 } } } },
  { type: "text", id: 200, config: { name: "Beginn Komfort (HH:MM)", max_len: 5, default_value: "06:00",
      persisted: true, meta: { ui: { view: "field" } } } },
  { type: "text", id: 201, config: { name: "Beginn Absenkung (HH:MM)", max_len: 5, default_value: "22:00",
      persisted: true, meta: { ui: { view: "field" } } } },
  { type: "text", id: 202, config: { name: "Zustand", max_len: 60, default_value: "",
      persisted: false, meta: { ui: { view: "label" } } } },
  { type: "number", id: 204, config: { name: "Aussen", min: -50, max: 60, default_value: 0,
      persisted: false, meta: { ui: { view: "label", unit: "C" } } } },
  { type: "number", id: 202, config: { name: "Vorlauf-Soll", min: 0, max: 100, default_value: 0,
      persisted: false, meta: { ui: { view: "label", unit: "C" } } } },
  { type: "number", id: 203, config: { name: "Mischer-Position", min: 0, max: 100, default_value: 0,
      persisted: false, meta: { ui: { view: "label", unit: "%" } } } }
];
var GRUPPE = { type: "group", id: 200, config: { name: "Wintergarten" } };

var i = 0, neu = 0, da = 0, fehler = 0;

function key(c) { return c.type + ":" + c.id; }

// 1. Komponenten nacheinander anlegen (vorhandene ueberspringen)
function weiter() {
  if (i >= L.length) { gruppe(); return; }
  var c = L[i];
  i++;
  if (Shelly.getComponentStatus(key(c))) {
    print(key(c) + " '" + c.config.name + "' -> schon vorhanden");
    da++;
    weiter();
    return;
  }
  Shelly.call("Virtual.Add", c, function (res, err, msg) {
    if (err === 0) neu++; else fehler++;
    print(key(c) + " '" + c.config.name + "' -> " + (err === 0 ? "angelegt" : "FEHLER " + err + " " + msg));
    weiter();
  });
}

// 2. Gruppe anlegen (falls noch nicht vorhanden)
function gruppe() {
  if (Shelly.getComponentStatus(key(GRUPPE))) { print("group:200 'Wintergarten' -> schon vorhanden"); zuordnen(); return; }
  Shelly.call("Virtual.Add", GRUPPE, function (res, err, msg) {
    print("group:200 'Wintergarten' -> " + (err === 0 ? "angelegt" : "FEHLER " + err + " " + msg));
    zuordnen();
  });
}

// 3. alle vorhandenen Komponenten der Gruppe zuordnen
function zuordnen() {
  var liste = [], k;
  for (k = 0; k < L.length; k++) if (Shelly.getComponentStatus(key(L[k]))) liste.push(key(L[k]));
  Shelly.call("Group.Set", { id: 200, value: liste }, function (res, err, msg) {
    print(err === 0 ? "Gruppe: " + liste.length + " Komponenten zugeordnet" : "FEHLER Group.Set: " + err + " " + msg);
    print("Fertig: " + neu + " angelegt, " + da + " schon vorhanden, " + fehler + " Fehler. Script jetzt stoppen und loeschen.");
  });
}

weiter();
