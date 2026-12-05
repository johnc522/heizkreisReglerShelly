// =====================================================================
// Wintergarten-Heizung - EINMALIG auf Shelly A ausfuehren:
// stellt die KVS-Eintraege fuer den Produktivbetrieb ein.
//  1. Tischtest-Key "wg_sim" loeschen
//  2. Werte aus PROD in "wg_cfg" eintragen (vorhandene andere Werte bleiben)
//  3. Ergebnis anzeigen
// Danach Script stoppen und loeschen (NICHT "Run on startup").
// master_A.js uebernimmt die Werte innerhalb von 5 min, ohne Neustart.
// =====================================================================

// Produktiv-Werte: nur Abweichungen vom Standard (Block DEF in master_A.js)
var PROD = {
  // Die Produktivwerte (vl_max 38, hb_s 600, int_s 60, ki 0.1, NTC-Kalibrierung)
  // stehen inzwischen als Standard im Block DEF von master_A.js.
  // Hier nur noch eintragen, was davon abweichen soll, z.B.:
  // lauf_s: 120  // nur eintragen, wenn die gemessene Motorlaufzeit abweicht
  // endl_tol: 3  // nach Beobachtung: Abstand VL/RL bei geschlossenem Mischer + 1 K
  // dlog_s: 60   // minuetliche Datenzeile fuer die Auswertung
};

// Auf null setzen = Wert aus wg_cfg entfernen (gilt dann wieder der Standard)
var ENTFERNEN = [];

function fertig() {
  Shelly.call("KVS.GetMany", {}, function (res, err) {
    if (err !== 0 || !res) { print("KVS.GetMany Fehler " + err); return; }
    var items = res.items, k, n = 0;
    print("---- KVS jetzt ----");
    for (k in items) {
      // je nach Firmware: Objekt {key: {value}} oder Liste [{key, value}]
      if (items[k] && items[k].key !== undefined) print(items[k].key + " = " + items[k].value);
      else print(k + " = " + (items[k] ? items[k].value : ""));
      n++;
    }
    if (n === 0) print("(leer)");
    print("Fertig. Dieses Script jetzt stoppen und loeschen.");
  });
}

function schreibeCfg() {
  Shelly.call("KVS.Get", { key: "wg_cfg" }, function (res, err) {
    var c = {}, k, i, s;
    if (err === 0 && res && typeof res.value === "string") {
      try { c = JSON.parse(res.value); } catch (e) { c = {}; print("wg_cfg war kein gueltiges JSON -> neu angelegt"); }
      if (c === null || typeof c !== "object") c = {};
    }
    for (k in PROD) c[k] = PROD[k];
    for (i = 0; i < ENTFERNEN.length; i++) delete c[ENTFERNEN[i]];
    s = JSON.stringify(c);
    if (s.length > 250) { print("FEHLER: wg_cfg zu lang (" + s.length + " Zeichen), nichts geschrieben"); return; }
    Shelly.call("KVS.Set", { key: "wg_cfg", value: s }, function (r, e) {
      print(e === 0 ? "wg_cfg gesetzt: " + s : "FEHLER KVS.Set wg_cfg: " + e);
      fertig();
    });
  });
}

Shelly.call("KVS.Delete", { key: "wg_sim" }, function (res, err) {
  print(err === 0 ? "wg_sim geloescht (Tischtest aus)" : "wg_sim war nicht vorhanden");
  schreibeCfg();
});
