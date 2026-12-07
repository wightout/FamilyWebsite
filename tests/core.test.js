"use strict";
// Tests for js/core.js. Run with: npm test (no install step).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const C = require("../js/core.js");

const fx = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const fxJson = (name) => JSON.parse(fx(name));
const utc = (s) => Date.parse(s);
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/* ---------- report time from the raw text ---------- */

test("report time: resolves the day and time group against the anchor", () => {
  const t = C.resolveReportTime("KPOC 070347Z 00000KT 10SM CLR 12/01 A3009", utc("2026-12-07T03:47:00Z"));
  assert.equal(iso(t), "2026-12-07T03:47:00.000Z");
});

test("report time: METAR and SPECI prefixes give the same instant and the same text", () => {
  const plain = "KPOC 070347Z 00000KT 10SM CLR 12/01 A3009";
  const anchor = utc("2026-12-07T03:47:00Z");
  for (const prefix of ["METAR ", "SPECI "]) {
    assert.equal(C.resolveReportTime(prefix + plain, anchor), C.resolveReportTime(plain, anchor));
    assert.equal(C.normalizeRaw(prefix + plain), plain);
  }
  assert.equal(C.normalizeRaw("  KPOC   070347Z\n 00000KT  "), "KPOC 070347Z 00000KT");
});

test("report time: Cable's last report resolves to 25 October", () => {
  const t = C.resolveReportTime("KCCB 250750Z AUTO 06005KT 10SM CLR 16/09 A3003 RMK AO2", utc("2026-10-25T07:50:00Z"));
  assert.equal(iso(t), "2026-10-25T07:50:00.000Z");
});

test("report time: day 30 seen on the 1st is last month", () => {
  const t = C.resolveReportTime("KRAL 302353Z 00000KT 10SM CLR", utc("2026-12-01T00:20:00Z"));
  assert.equal(iso(t), "2026-11-30T23:53:00.000Z");
});

test("report time: day 31 seen on 1 January is last year", () => {
  const t = C.resolveReportTime("KRAL 312353Z 00000KT 10SM CLR", utc("2027-01-01T00:10:00Z"));
  assert.equal(iso(t), "2026-12-31T23:53:00.000Z");
});

test("report time: day 29 on 1 March is 29 February only in a leap year", () => {
  const leap = C.resolveReportTime("KRAL 292353Z 00000KT", utc("2028-03-01T00:10:00Z"));
  assert.equal(iso(leap), "2028-02-29T23:53:00.000Z");
  assert.equal(C.resolveReportTime("KRAL 292353Z 00000KT", utc("2027-03-01T00:10:00Z")), null);
});

test("report time: more than 3 days from the anchor is unknown", () => {
  assert.equal(C.resolveReportTime("KRAL 151253Z 00000KT", utc("2026-12-01T00:10:00Z")), null);
});

test("report time: 010000Z seen late on the 30th resolves forward", () => {
  const t = C.resolveReportTime("KRAL 010000Z 00000KT", utc("2026-11-30T23:55:00Z"));
  assert.equal(iso(t), "2026-12-01T00:00:00.000Z");
});

test("report time: no time group, empty input or no anchor is unknown", () => {
  const anchor = utc("2026-12-07T03:47:00Z");
  assert.equal(C.resolveReportTime("KPOC 00000KT 10SM CLR", anchor), null);
  assert.equal(C.resolveReportTime("", anchor), null);
  assert.equal(C.resolveReportTime(undefined, anchor), null);
  assert.equal(C.resolveReportTime("KPOC 070347Z 00000KT", undefined), null);
  assert.equal(C.resolveReportTime("KPOC 070347Z 00000KT", NaN), null);
  assert.equal(C.resolveReportTime("KPOC 079947Z 00000KT", anchor), null);
});

test("report time: the older of the text time and the record time wins", () => {
  const a = C.reportTime("KPOC 070347Z 00000KT 10SM CLR", "2026-12-07T04:40:00Z");
  assert.equal(iso(a), "2026-12-07T03:47:00.000Z");
  const b = C.reportTime("KPOC 070440Z 00000KT 10SM CLR", "2026-12-07T03:47:00Z");
  assert.equal(iso(b), "2026-12-07T03:47:00.000Z");
});

test("report time: unreadable text or record time is unknown", () => {
  assert.equal(C.reportTime("KPOC 00000KT", "2026-12-07T03:47:00Z"), null);
  assert.equal(C.reportTime("KPOC 070347Z 00000KT", "not a date"), null);
  assert.equal(C.reportTime("KPOC 070347Z 00000KT", undefined), null);
});

/* ---------- TAF valid-until ---------- */

test("TAF valid-until: 0702/0806 issued on the 7th ends on the 8th at 06Z", () => {
  const t = C.tafValidUntil("TAF AMD KONT 070212Z 0702/0806 05008KT P6SM FEW200", utc("2026-12-07T02:00:00Z"));
  assert.equal(iso(t), "2026-12-08T06:00:00.000Z");
});

test("TAF valid-until: crosses the month end, and hour 24 is the next day at 00Z", () => {
  const t = C.tafValidUntil("TAF KONT 311730Z 3118/0124 05008KT P6SM SKC", utc("2026-12-31T17:30:00Z"));
  assert.equal(iso(t), "2027-01-02T00:00:00.000Z");
});

test("TAF valid-until: no period group or no anchor is unknown", () => {
  assert.equal(C.tafValidUntil("TAF KONT 070212Z 05008KT", utc("2026-12-07T02:00:00Z")), null);
  assert.equal(C.tafValidUntil("TAF KONT 070212Z 0702/0806 05008KT", undefined), null);
  assert.equal(C.tafValidUntil("", utc("2026-12-07T02:00:00Z")), null);
});

/* ---------- METAR decode ---------- */

test("decode: 10SM CLR is 10 miles, clear, VFR", () => {
  const d = C.decodeMetar("KPOC 070347Z 00000KT 10SM CLR 12/01 A3009");
  assert.equal(d.visibilitySm, 10);
  assert.equal(d.visibility, "10 SM");
  assert.deepEqual(d.clouds, ["Clear"]);
  assert.equal(d.ceilingFt, null);
  assert.equal(d.category, "VFR");
  assert.equal(d.wind, "Calm");
  assert.equal(d.temp, "12°C (54°F)");
  assert.equal(d.altimeter, "30.09 inHg");
});

test("decode: 1/4SM FG VV002 is a quarter mile, 200 ft ceiling, LIFR", () => {
  const d = C.decodeMetar("KRAL 071253Z 00000KT 1/4SM FG VV002 09/09 A3010");
  assert.equal(d.visibilitySm, 0.25);
  assert.equal(d.visibility, "1/4 SM");
  assert.equal(d.ceilingFt, 200);
  assert.equal(d.ceiling, "200 ft");
  assert.equal(d.weather, "Fog");
  assert.equal(d.category, "LIFR");
});

test("decode: 1 1/2SM BR BKN008 is 1.5 miles, 800 ft ceiling, IFR", () => {
  const d = C.decodeMetar("KRAL 071253Z 27004KT 1 1/2SM BR BKN008 10/09 A3010");
  assert.equal(d.visibilitySm, 1.5);
  assert.equal(d.visibility, "1 1/2 SM");
  assert.equal(d.ceilingFt, 800);
  assert.equal(d.category, "IFR");
});

test("decode: M1/4SM is under a quarter mile, LIFR", () => {
  const d = C.decodeMetar("KRAL 071253Z 00000KT M1/4SM FG OVC001 09/09 A3010");
  assert.equal(d.visibility, "Less than 1/4 SM");
  assert.equal(d.category, "LIFR");
});

test("decode: P6SM is more than 6 miles, with the category set by the ceiling", () => {
  const high = C.decodeMetar("KONT 071253Z 05008KT P6SM FEW200");
  assert.equal(high.visibility, "More than 6 SM");
  assert.equal(high.category, "VFR");
  const low = C.decodeMetar("KONT 071253Z 05008KT P6SM OVC007");
  assert.equal(low.category, "IFR");
});

test("decode: BKN025CB is a 2,500 ft ceiling, MVFR; FEW and SCT make no ceiling", () => {
  const cb = C.decodeMetar("KRAL 071253Z 18010KT 10SM BKN025CB 15/10 A2990");
  assert.equal(cb.ceilingFt, 2500);
  assert.equal(cb.ceiling, "2,500 ft");
  assert.equal(cb.category, "MVFR");
  const none = C.decodeMetar("KRAL 071253Z 18010KT 10SM FEW010 SCT020 15/10 A2990");
  assert.equal(none.ceilingFt, null);
  assert.equal(none.category, "VFR");
  assert.equal(none.clouds.length, 2);
});

test("decode: the ceiling is the lowest broken or overcast layer", () => {
  const d = C.decodeMetar("KRAL 071253Z 18010KT 10SM BKN030 OVC008 15/10 A2990");
  assert.equal(d.ceilingFt, 800);
  assert.equal(d.category, "IFR");
});

test("decode: category boundaries", () => {
  const cat = (s) => C.decodeMetar("KRAL 071253Z 18010KT " + s).category;
  assert.equal(cat("3SM BR CLR"), "MVFR");
  assert.equal(cat("5SM HZ CLR"), "MVFR");
  assert.equal(cat("6SM CLR"), "VFR");
  assert.equal(cat("10SM BKN030"), "MVFR");
  assert.equal(cat("10SM BKN031"), "VFR");
  assert.equal(cat("10SM OVC010"), "MVFR");
  assert.equal(cat("10SM OVC005"), "IFR");
  assert.equal(cat("10SM OVC004"), "LIFR");
  assert.equal(cat("2SM BR CLR"), "IFR");
  assert.equal(cat("3/4SM BR CLR"), "LIFR");
});

test("decode: no visibility or no sky group gives no category, never VFR", () => {
  assert.equal(C.decodeMetar("KRAL 071253Z 18010KT 15/10 A2990").category, null);
  assert.equal(C.decodeMetar("KRAL 071253Z 18010KT 10SM 15/10 A2990").category, null);
  assert.equal(C.decodeMetar("KRAL 071253Z 18010KT CLR 15/10 A2990").category, null);
});

test("decode: gusts, variable wind and calm", () => {
  const g = C.decodeMetar("KONT 071253Z 05014G23KT 10SM CLR");
  assert.equal(g.wind, "050° at 14 kt gusting 23 kt");
  assert.equal(g.windDirDeg, 50);
  assert.equal(g.windKt, 14);
  assert.equal(g.gustKt, 23);
  const v = C.decodeMetar("KONT 071253Z VRB03KT 10SM CLR");
  assert.equal(v.wind, "Variable at 3 kt");
  assert.equal(v.windDirDeg, null);
  const c = C.decodeMetar("KONT 071253Z 00000KT 10SM CLR");
  assert.equal(c.wind, "Calm");
  assert.equal(c.windKt, 0);
});

test("decode: negative temperatures and the numeric fields", () => {
  const d = C.decodeMetar("KRAL 070353Z 05005KT 10SM CLR 13/M01 A3010 RMK AO2 SLP184 T01281006");
  assert.equal(d.tempC, 13);
  assert.equal(d.dewpointC, -1);
  assert.equal(d.dewpoint, "-1°C (30°F)");
  assert.equal(d.altimeterInHg, 30.10);
});

test("decode: nothing after RMK is read", () => {
  const d = C.decodeMetar("KPOC 070347Z 00000KT 10SM SCT250 12/01 A3009 RMK AO2 OVC005 1/4SM");
  assert.equal(d.ceilingFt, null);
  assert.equal(d.visibilitySm, 10);
  assert.equal(d.category, "VFR");
});

test("decode: the station name and time are never read as weather", () => {
  // "FZRA" would read as freezing rain if the name were decoded.
  const d = C.decodeMetar("FZRA 070347Z AUTO 00000KT 10SM CLR 12/01 A3009");
  assert.equal(d.weather, undefined);
});

test("card: Cable's own old report is shown when Ontario has nothing usable", () => {
  const own = rep("KCCB 070135Z AUTO 06005KT 10SM CLR 14/02 A3006 RMK AO2", "2026-12-07T01:35:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KCCB: own }), nws: { KONT: { ok: false } }, now: utc("2026-12-07T04:35:00Z") });
  assert.equal(v.state, "old");
  assert.equal(v.raw, own.raw);
  assert.equal(v.standIn, null);
});

test("addresses: the Iowa State request carries the four airports and nothing else", () => {
  assert.equal(C.URLS.iemCurrents(),
    "https://mesonet.agron.iastate.edu/api/1/currents.json?network=CA_ASOS&station=POC&station=CCB&station=RAL&station=ONT");
  assert.equal(C.URLS.nwsObservations("KRAL"), "https://api.weather.gov/stations/KRAL/observations?limit=30");
  assert.equal(C.URLS.iemTafList("KONT"), "https://mesonet.agron.iastate.edu/api/1/nws/taf.json?station=KONT");
  assert.equal(C.URLS.iemProductText("202612070212-KSGX-FTUS46-TAFONT-AAA"),
    "https://mesonet.agron.iastate.edu/api/1/nwstext/202612070212-KSGX-FTUS46-TAFONT-AAA");
  assert.equal(C.URLS.nwsTafList("KONT"), "https://api.weather.gov/products/types/TAF/locations/ONT");
  assert.equal(C.URLS.nwsProduct("e4f123b2-4314-42d4-914c-d23c9aed3728"),
    "https://api.weather.gov/products/e4f123b2-4314-42d4-914c-d23c9aed3728");
});

test("decode: several weather groups are all kept", () => {
  const d = C.decodeMetar("KRAL 071253Z 18010KT 2SM -RA BR OVC012 15/14 A2990");
  assert.equal(d.weather, "Light Rain, Mist");
});

test("decode: empty or unreadable input is null", () => {
  assert.equal(C.decodeMetar(""), null);
  assert.equal(C.decodeMetar(undefined), null);
  assert.equal(C.decodeMetar("hello"), null);
});

/* ---------- picking from the Iowa State reply ---------- */

test("IEM: picks Brackett's report by its 3-letter name", () => {
  const r = C.pickIem(fxJson("iem-currents.json"), "POC");
  assert.equal(r.raw, "KPOC 070347Z 00000KT 10SM CLR 12/01 A3009");
  assert.equal(r.recordTime, "2026-12-07T03:47:00Z");
});

test("IEM: Cable is not in the reply (the real 2026-12-07 case)", () => {
  assert.equal(C.pickIem(fxJson("iem-currents.json"), "CCB"), null);
});

test("IEM: no data list, or an empty raw, gives nothing", () => {
  assert.equal(C.pickIem({}, "POC"), null);
  assert.equal(C.pickIem(null, "POC"), null);
  assert.equal(C.pickIem({ data: [{ station: "POC", utc_valid: "2026-12-07T03:47:00Z", raw: "" }] }, "POC"), null);
  assert.equal(C.pickIem({ data: [{ station: "POC", utc_valid: "2026-12-07T03:47:00Z", raw: null }] }, "POC"), null);
});

test("IEM reply: a good reply is answered, with Cable empty", () => {
  const n = C.normalizeIem(fxJson("iem-currents.json"));
  assert.equal(n.ok, true);
  assert.equal(n.reports.KCCB, null);
  assert.equal(n.reports.KPOC.source, "iem");
  assert.equal(iso(n.reports.KPOC.timeMs), "2026-12-07T03:47:00.000Z");
  assert.equal(iso(n.reports.KONT.timeMs), "2026-12-07T03:53:00.000Z");
});

test("IEM reply: a missing body or the wrong shape is failed", () => {
  for (const bad of [null, undefined, "", "oops", 7, {}, { data: "x" }, { detail: [{ type: "extra_forbidden" }] }]) {
    assert.deepEqual(C.normalizeIem(bad), { ok: false });
  }
});

/* ---------- picking from the Weather Service reply ---------- */

test("NWS: picks the first entry that has raw text, with that entry's time", () => {
  const r = C.pickNws(fxJson("nws-obs-KRAL.json"));
  assert.match(r.raw, /^KRAL 070253Z/);
  assert.equal(r.recordTime, "2026-12-07T02:53:00+00:00");
});

test("NWS: no entries, or none with raw text, gives nothing", () => {
  assert.equal(C.pickNws({ features: [] }), null);
  assert.equal(C.pickNws({ features: [{ properties: { timestamp: "2026-12-07T04:10:00+00:00", rawMessage: "" } }] }), null);
  assert.equal(C.pickNws({ features: [{}] }), null);
  assert.equal(C.pickNws(null), null);
});

test("NWS reply: answered with a report, answered empty, or failed", () => {
  const good = C.normalizeNws(fxJson("nws-obs-KRAL.json"));
  assert.equal(good.ok, true);
  assert.equal(good.report.source, "nws");
  assert.equal(iso(good.report.timeMs), "2026-12-07T02:53:00.000Z");
  assert.deepEqual(C.normalizeNws({ features: [] }), { ok: true, report: null });
  for (const bad of [null, undefined, "oops", {}, { features: "x" }, { status: 404, title: "Not Found" }]) {
    assert.deepEqual(C.normalizeNws(bad), { ok: false });
  }
});

/* ---------- TAF text out of a product ---------- */

const TAF_AMD = "TAF AMD KONT 070212Z 0702/0806 05008KT P6SM FEW200\n  FM071200 05014G23KT P6SM FEW200";

test("TAF text: the saved amended product", () => {
  assert.equal(C.extractTaf(fx("iem-taf-text-ONT.txt"), "KONT"), TAF_AMD);
});

test("TAF text: a routine product starts TAF KONT, and COR is kept", () => {
  const routine = "000 \nFTUS46 KSGX 062320\nTAFONT\nTAF\nKONT 062320Z 0700/0806 27008KT P6SM SKC\n     FM070400 VRB03KT P6SM SKC=\n";
  assert.match(C.extractTaf(routine, "KONT"), /^TAF KONT 062320Z 0700\/0806/);
  const cor = "000 \nFTUS46 KSGX 062325 CCA\nTAFONT\nTAF COR\nKONT 062325Z 0700/0806 27008KT P6SM SKC=\n";
  assert.equal(C.extractTaf(cor, "KONT"), "TAF COR KONT 062325Z 0700/0806 27008KT P6SM SKC");
});

test("TAF text: control characters around the product change nothing", () => {
  const wrapped = "\u0001\r\r\n" + fx("iem-taf-text-ONT.txt").replace(/\n/g, "\r\r\n") + "\u0003";
  assert.equal(C.extractTaf(wrapped, "KONT"), TAF_AMD);
});

test("TAF text: only the station asked for, with TEMPO and PROB lines kept", () => {
  const two = [
    "000 ", "FTUS46 KSGX 062320", "TAFSGX", "TAF",
    "KSAN 062320Z 0700/0806 30008KT P6SM SKC",
    "     FM070800 VRB03KT 5SM BR OVC008=",
    "", "TAF",
    "KONT 062320Z 0700/0806 27008KT P6SM SKC",
    "     TEMPO 0710/0714 2SM BR",
    "     PROB30 0714/0716 1SM BR",
    "     BECMG 0716/0718 27010KT",
    "     FM071800 26012KT P6SM SKC=",
    ""
  ].join("\n");
  assert.equal(C.extractTaf(two, "KONT"), [
    "TAF KONT 062320Z 0700/0806 27008KT P6SM SKC",
    "  TEMPO 0710/0714 2SM BR",
    "  PROB30 0714/0716 1SM BR",
    "  BECMG 0716/0718 27010KT",
    "  FM071800 26012KT P6SM SKC"
  ].join("\n"));
  assert.match(C.extractTaf(two, "KSAN"), /^TAF KSAN/);
  assert.doesNotMatch(C.extractTaf(two, "KSAN"), /KONT/);
});

test("TAF text: a long line wrapped by the forecaster is joined back", () => {
  const wrapped = "000 \nFTUS46 KSGX 062320\nTAFONT\nTAF\nKONT 062320Z 0700/0806 27008KT P6SM\n     SKC\n     FM070400 VRB03KT P6SM SKC=\n";
  assert.equal(C.extractTaf(wrapped, "KONT"), "TAF KONT 062320Z 0700/0806 27008KT P6SM SKC\n  FM070400 VRB03KT P6SM SKC");
});

test("TAF text: no line for the station, or no text, gives nothing", () => {
  assert.equal(C.extractTaf(fx("iem-taf-text-ONT.txt"), "KSAN"), null);
  assert.equal(C.extractTaf("", "KONT"), null);
  assert.equal(C.extractTaf(undefined, "KONT"), null);
  assert.equal(C.extractTaf("000 \nFTUS46 KSGX 070212 AAA\nTAFONT\n", "KONT"), null);
});

test("TAF from a product: text, valid-until and source together", () => {
  const taf = C.tafFromProduct(fx("iem-taf-text-ONT.txt"), "KONT", utc("2026-12-07T02:12:00Z"), "iem");
  assert.equal(taf.ok, true);
  assert.equal(taf.text, TAF_AMD);
  assert.equal(iso(taf.validUntilMs), "2026-12-08T06:00:00.000Z");
  assert.equal(taf.source, "iem");
  assert.deepEqual(C.tafFromProduct("nothing here", "KONT", utc("2026-12-07T02:12:00Z"), "iem"), { ok: false });
});

/* ---------- newest TAF product ---------- */

test("newest IEM product: two rows sharing one id give that id once", () => {
  const p = C.newestIemTafProduct(fxJson("iem-taf-ONT.json"));
  assert.equal(p.productId, "202612070212-KSGX-FTUS46-TAFONT-AAA");
  assert.equal(iso(p.issueMs), "2026-12-07T02:12:00.000Z");
});

test("newest IEM product: a forecast and its amendment with the same issue time", () => {
  const rows = { data: [
    { product_id: "202612062320-KSGX-FTUS46-TAFONT", utc_taf_issue: "2026-12-07T00:00:00Z" },
    { product_id: "202612070212-KSGX-FTUS46-TAFONT-AAA", utc_taf_issue: "2026-12-07T00:00:00Z" },
    { product_id: "202612062320-KSGX-FTUS46-TAFONT", utc_taf_issue: "2026-12-07T00:00:00Z" }
  ] };
  assert.equal(C.newestIemTafProduct(rows).productId, "202612070212-KSGX-FTUS46-TAFONT-AAA");
});

test("newest IEM product: empty, wrong shape, or an id that is not a product id", () => {
  assert.equal(C.newestIemTafProduct({ data: [] }), null);
  assert.equal(C.newestIemTafProduct(null), null);
  assert.equal(C.newestIemTafProduct({}), null);
  assert.equal(C.newestIemTafProduct({ data: [{ product_id: "../../etc/passwd" }] }), null);
  assert.equal(C.newestIemTafProduct({ data: [{ product_id: "202612070212-KSGX-FTUS46-TAFONT?x=1" }] }), null);
});

test("newest NWS product: latest by issue time, whatever the list order", () => {
  const list = fxJson("nws-taf-list.json");
  const p = C.newestNwsTafProduct(list);
  assert.equal(p.id, "e4f123b2-4314-42d4-914c-d23c9aed3728");
  assert.equal(iso(p.issueMs), "2026-12-07T02:12:00.000Z");
  const reversed = { "@graph": list["@graph"].slice().reverse() };
  assert.equal(C.newestNwsTafProduct(reversed).id, "e4f123b2-4314-42d4-914c-d23c9aed3728");
});

test("newest NWS product: empty, wrong shape, or an id that is not an id", () => {
  assert.equal(C.newestNwsTafProduct({ "@graph": [] }), null);
  assert.equal(C.newestNwsTafProduct(null), null);
  assert.equal(C.newestNwsTafProduct({ "@graph": [{ id: "x/../y", issuanceTime: "2026-12-07T02:12:00+00:00" }] }), null);
});

/* ---------- newest of several candidates ---------- */

test("newest: the later report wins whichever order they come in", () => {
  const a = { raw: "A", timeMs: utc("2026-12-07T03:53:00Z"), source: "iem" };
  const b = { raw: "B", timeMs: utc("2026-12-07T02:53:00Z"), source: "nws" };
  assert.equal(C.newest([a, b]), a);
  assert.equal(C.newest([b, a]), a);
  assert.equal(C.newest([b, a]).source, "iem");
});

test("newest: empties are ignored, and all empty is nothing", () => {
  const a = { raw: "A", timeMs: utc("2026-12-07T03:53:00Z"), source: "iem" };
  assert.equal(C.newest([null, a]), a);
  assert.equal(C.newest([a, undefined]), a);
  assert.equal(C.newest([null, undefined]), null);
  assert.equal(C.newest([]), null);
});

test("newest: equal times go to the first listed, and a known time beats an unknown one", () => {
  const t = utc("2026-12-07T03:53:00Z");
  const a = { raw: "A", timeMs: t, source: "iem" };
  const b = { raw: "B", timeMs: t, source: "nws" };
  assert.equal(C.newest([a, b]), a);
  assert.equal(C.newest([b, a]), b);
  const unknown = { raw: "U", timeMs: null, source: "iem" };
  assert.equal(C.newest([unknown, b]), b);
  assert.equal(C.newest([unknown]), unknown);
});

/* ---------- ages ---------- */

test("age text", () => {
  assert.equal(C.formatAge(59 * 1000), "<1m");
  assert.equal(C.formatAge(5 * MIN), "5m");
  assert.equal(C.formatAge(65 * MIN), "1h 5m");
  assert.equal(C.formatAge(2 * HOUR), "2h");
  assert.equal(C.formatAge(47 * HOUR + 59 * MIN), "47h 59m");
  assert.equal(C.formatAge(50 * HOUR), "2d");
  assert.equal(C.formatAge(43 * 24 * HOUR), "43d");
  assert.equal(C.formatAge(-3 * MIN), "<1m");
  assert.equal(C.formatAge(null), "");
  assert.equal(C.formatAge(NaN), "");
});

test("METAR age class: current to 90 minutes, old to 24 hours, then none", () => {
  assert.equal(C.metarAgeClass(89 * MIN), "current");
  assert.equal(C.metarAgeClass(90 * MIN), "current");
  assert.equal(C.metarAgeClass(91 * MIN), "old");
  assert.equal(C.metarAgeClass(23 * HOUR + 59 * MIN), "old");
  assert.equal(C.metarAgeClass(24 * HOUR + MIN), "none");
  assert.equal(C.metarAgeClass(-3 * MIN), "current");
  assert.equal(C.metarAgeClass(null), "none");
  assert.equal(C.metarAgeClass(NaN), "none");
});

test("TAF age class: current until valid-until, then expired", () => {
  const until = utc("2026-12-08T06:00:00Z");
  assert.equal(C.tafAgeClass(until, until - MIN), "current");
  assert.equal(C.tafAgeClass(until, until + MIN), "expired");
  assert.equal(C.tafAgeClass(null, until - MIN), "expired");
});

/* ---------- which airports still need the backup source ---------- */

test("needs NWS: with the real reply at 04:35Z it is Cable only; at 06:00Z it is all four", () => {
  const iem = C.normalizeIem(fxJson("iem-currents.json"));
  assert.deepEqual(C.stationsNeedingNws(iem, utc("2026-12-07T04:35:00Z")), ["KCCB"]);
  assert.deepEqual(C.stationsNeedingNws(iem, utc("2026-12-07T06:00:00Z")), ["KPOC", "KCCB", "KRAL", "KONT"]);
});

test("needs NWS: a failed or missing IEM reply means all four", () => {
  assert.deepEqual(C.stationsNeedingNws({ ok: false }, utc("2026-12-07T04:35:00Z")), ["KPOC", "KCCB", "KRAL", "KONT"]);
  assert.deepEqual(C.stationsNeedingNws(undefined, utc("2026-12-07T04:35:00Z")), ["KPOC", "KCCB", "KRAL", "KONT"]);
});

/* ---------- the station table ---------- */

test("stations: Cable names Ontario as its stand-in, about 6 miles southeast", () => {
  assert.equal(C.STATIONS.KCCB.iem, "CCB");
  assert.deepEqual(C.STATIONS.KCCB.standIn, { icao: "KONT", name: "Ontario Airport", miles: 6, direction: "southeast" });
  assert.equal(C.STATIONS.KPOC.standIn, undefined);
  assert.equal(C.TAF_STATION, "KONT");
  assert.equal(C.SOURCES.iem, "Iowa State Mesonet");
  assert.equal(C.SOURCES.nws, "National Weather Service");
});

/* ---------- the weather card ---------- */

const NOW = utc("2026-12-07T04:35:00Z");
const rep = (raw, time, source) => ({ raw, timeMs: time === null ? null : utc(time), source: source || "iem" });
const iemWith = (reports) => ({ ok: true, reports: Object.assign({ KPOC: null, KCCB: null, KRAL: null, KONT: null }, reports) });
const ONT_NOW = rep("KONT 070353Z VRB03KT 10SM CLR 13/00 A3008 RMK AO2", "2026-12-07T03:53:00Z");
const POC_NOW = rep("KPOC 070347Z 00000KT 10SM CLR 12/01 A3009", "2026-12-07T03:47:00Z");

test("card: a current report", () => {
  const v = C.cardView({ station: "KPOC", iem: iemWith({ KPOC: POC_NOW }), nws: {}, now: NOW });
  assert.equal(v.state, "current");
  assert.equal(v.status, "ok");
  assert.equal(v.flag, "");
  assert.equal(v.message, null);
  assert.equal(v.raw, POC_NOW.raw);
  assert.equal(v.timeMs, POC_NOW.timeMs);
  assert.equal(v.ageMs, 48 * MIN);
  assert.equal(v.source, "iem");
  assert.equal(v.sourceName, "Iowa State Mesonet");
  assert.equal(v.chipAllowed, true);
  assert.equal(v.strip, "shown");
  assert.equal(v.stripLabel, null);
  assert.equal(v.standIn, null);
  assert.equal(v.decoded.category, "VFR");
});

test("card: 91 minutes on the same report is old, and 24 hours on it is no current report", () => {
  const input = { station: "KPOC", iem: iemWith({ KPOC: POC_NOW }), nws: {} };
  const old = C.cardView(Object.assign({}, input, { now: POC_NOW.timeMs + 91 * MIN }));
  assert.equal(old.state, "old");
  assert.equal(old.status, "stale");
  assert.equal(old.flag, "OLD");
  assert.equal(old.message, "old");
  assert.equal(old.raw, POC_NOW.raw);
  assert.equal(old.chipAllowed, false);
  assert.equal(old.strip, "dimmed");
  assert.notEqual(old.decoded, null);
  const none = C.cardView(Object.assign({}, input, { now: POC_NOW.timeMs + 24 * HOUR + MIN }));
  assert.equal(none.state, "none");
  assert.equal(none.status, "error");
  assert.equal(none.flag, "NO DATA");
  assert.equal(none.message, "none-last");
  assert.equal(none.lastTimeMs, POC_NOW.timeMs);
  assert.equal(none.raw, null);
  assert.equal(none.ageMs, null);
  assert.equal(none.chipAllowed, false);
  assert.equal(none.strip, "hidden");
  assert.equal(none.decoded, null);
});

test("card: a report whose time cannot be read is no current report", () => {
  const v = C.cardView({ station: "KRAL", iem: iemWith({ KRAL: rep("KRAL 00000KT 10SM CLR", null) }), nws: {}, now: NOW });
  assert.equal(v.state, "none");
  assert.equal(v.message, "none-unreadable");
  assert.equal(v.raw, null);
  assert.equal(v.strip, "hidden");
});

test("card: both sources answered with nothing is no current report, not unavailable", () => {
  const v = C.cardView({ station: "KRAL", iem: iemWith({}), nws: { KRAL: { ok: true, report: null } }, now: NOW });
  assert.equal(v.state, "none");
  assert.equal(v.message, "none-empty");
  assert.equal(v.flag, "NO DATA");
});

test("card: both sources failed is unavailable", () => {
  const v = C.cardView({ station: "KRAL", iem: { ok: false }, nws: { KRAL: { ok: false } }, now: NOW });
  assert.equal(v.state, "unavailable");
  assert.equal(v.status, "error");
  assert.equal(v.flag, "NO DATA");
  assert.equal(v.message, "unavailable");
  assert.equal(v.strip, "hidden");
  const notAsked = C.cardView({ station: "KRAL", iem: undefined, nws: undefined, now: NOW });
  assert.equal(notAsked.state, "unavailable");
});

test("card: IEM failed and NWS answered shows the NWS report with its own age", () => {
  const nwsRal = rep("KRAL 070253Z 04006KT 10SM CLR 14/M01 A3009 RMK AO2", "2026-12-07T02:53:00Z", "nws");
  const v = C.cardView({ station: "KRAL", iem: { ok: false }, nws: { KRAL: { ok: true, report: nwsRal } }, now: NOW });
  assert.equal(v.state, "old");
  assert.equal(v.sourceName, "National Weather Service");
  assert.equal(v.ageMs, 102 * MIN);
});

test("card: the newer of the two sources is shown", () => {
  const nwsPoc = rep("KPOC 070147Z 00000KT 10SM CLR 13/01 A3007", "2026-12-07T01:47:00Z", "nws");
  const v = C.cardView({ station: "KPOC", iem: iemWith({ KPOC: POC_NOW }), nws: { KPOC: { ok: true, report: nwsPoc } }, now: NOW });
  assert.equal(v.raw, POC_NOW.raw);
  assert.equal(v.source, "iem");
});

test("card: Cable with nothing of its own shows Ontario as the stand-in", () => {
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KONT: ONT_NOW }), nws: { KCCB: { ok: true, report: null } }, now: NOW });
  assert.equal(v.state, "standin");
  assert.equal(v.status, "ok");
  assert.equal(v.flag, "");
  assert.equal(v.message, "standin");
  assert.equal(v.raw, ONT_NOW.raw);
  assert.equal(v.timeMs, ONT_NOW.timeMs);
  assert.equal(v.chipAllowed, false);
  assert.equal(v.strip, "shown");
  assert.equal(v.stripLabel, "Ontario");
  assert.deepEqual(v.standIn, { icao: "KONT", name: "Ontario Airport", miles: 6, direction: "southeast" });
});

test("card: the stand-in follows Ontario's age", () => {
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KONT: ONT_NOW }), nws: {}, now: ONT_NOW.timeMs + 2 * HOUR });
  assert.equal(v.state, "standin");
  assert.equal(v.status, "stale");
  assert.equal(v.flag, "OLD");
  assert.equal(v.strip, "dimmed");
  assert.equal(v.stripLabel, "Ontario");
  assert.equal(v.chipAllowed, false);
});

test("card: Cable with its own current report needs no stand-in", () => {
  const own = rep("KCCB 070350Z AUTO 06005KT 10SM CLR 12/02 A3008 RMK AO2", "2026-12-07T03:50:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KCCB: own, KONT: ONT_NOW }), nws: {}, now: NOW });
  assert.equal(v.state, "current");
  assert.equal(v.raw, own.raw);
  assert.equal(v.standIn, null);
  assert.equal(v.stripLabel, null);
  assert.equal(v.chipAllowed, true);
});

test("card: Cable's own report 3 hours old loses to a current Ontario", () => {
  const own = rep("KCCB 070135Z AUTO 06005KT 10SM CLR 14/02 A3006 RMK AO2", "2026-12-07T01:35:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KCCB: own, KONT: ONT_NOW }), nws: {}, now: NOW });
  assert.equal(v.state, "standin");
  assert.equal(v.raw, ONT_NOW.raw);
});

test("card: Cable with nothing usable for Ontario either", () => {
  const oldOnt = rep("KONT 050353Z VRB03KT 10SM CLR 13/00 A3008", "2026-12-05T03:53:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KONT: oldOnt }), nws: { KONT: { ok: false } }, now: NOW });
  assert.equal(v.state, "standin-unavailable");
  assert.equal(v.status, "error");
  assert.equal(v.flag, "NO DATA");
  assert.equal(v.message, "standin-unavailable");
  assert.equal(v.raw, null);
  assert.equal(v.strip, "hidden");
  assert.equal(v.chipAllowed, false);
});

test("card: Cable with both sources answering empty is the stand-in path, not unavailable", () => {
  const v = C.cardView({ station: "KCCB", iem: iemWith({}), nws: { KCCB: { ok: true, report: null }, KONT: { ok: true, report: null } }, now: NOW });
  assert.equal(v.state, "standin-unavailable");
});

test("card: Cable with every source failed is unavailable", () => {
  const v = C.cardView({ station: "KCCB", iem: { ok: false }, nws: { KCCB: { ok: false }, KONT: { ok: false } }, now: NOW });
  assert.equal(v.state, "unavailable");
  assert.equal(v.message, "unavailable");
});

test("card: an airport the table does not know is unavailable, not a crash", () => {
  const v = C.cardView({ station: "KXXX", iem: iemWith({}), nws: {}, now: NOW });
  assert.equal(v.state, "unavailable");
});

/* ---------- the forecast block ---------- */

test("forecast: current before valid-until, expired after, unavailable when it failed", () => {
  const taf = C.tafFromProduct(fx("iem-taf-text-ONT.txt"), "KONT", utc("2026-12-07T02:12:00Z"), "iem");
  const cur = C.tafView({ taf, now: NOW });
  assert.equal(cur.state, "taf-current");
  assert.equal(cur.status, "ok");
  assert.equal(cur.flag, "");
  assert.equal(cur.text, TAF_AMD);
  assert.equal(cur.validUntilMs, taf.validUntilMs);
  assert.equal(cur.sourceName, "Iowa State Mesonet");
  const exp = C.tafView({ taf, now: taf.validUntilMs + MIN });
  assert.equal(exp.state, "taf-expired");
  assert.equal(exp.status, "error");
  assert.equal(exp.flag, "EXPIRED");
  assert.equal(exp.text, null);
  for (const bad of [{ ok: false }, undefined, null]) {
    const un = C.tafView({ taf: bad, now: NOW });
    assert.equal(un.state, "taf-unavailable");
    assert.equal(un.status, "error");
    assert.equal(un.flag, "NO DATA");
    assert.equal(un.text, null);
  }
});

/* ---------- cases added after review ---------- */

test("card: an older Ontario report never replaces a fresher report of Cable's own", () => {
  const own = rep("KCCB 070135Z AUTO 06005KT 10SM CLR 14/02 A3006 RMK AO2", "2026-12-07T01:35:00Z");
  const staleOnt = rep("KONT 060853Z VRB03KT 10SM CLR 13/00 A3008", "2026-12-06T08:53:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KCCB: own, KONT: staleOnt }), nws: {}, now: NOW });
  assert.equal(v.state, "old");
  assert.equal(v.raw, own.raw);
  assert.equal(v.standIn, null);
});

test("card: an old Ontario report that is newer than Cable's old one still stands in", () => {
  const own = rep("KCCB 062335Z AUTO 06005KT 10SM CLR 14/02 A3006 RMK AO2", "2026-12-06T23:35:00Z");
  const ont = rep("KONT 070253Z VRB03KT 10SM CLR 13/00 A3008", "2026-12-07T02:53:00Z");
  const v = C.cardView({ station: "KCCB", iem: iemWith({ KCCB: own, KONT: ont }), nws: {}, now: NOW });
  assert.equal(v.state, "standin");
  assert.equal(v.status, "stale");
  assert.equal(v.raw, ont.raw);
});

test("card: Cable is only called not reporting when a source actually answered for Cable", () => {
  const v = C.cardView({ station: "KCCB", iem: { ok: false }, nws: { KCCB: { ok: false }, KONT: { ok: true, report: null } }, now: NOW });
  assert.equal(v.state, "unavailable");
  assert.equal(v.message, "unavailable");
});

test("a report stamped well into the future is not current", () => {
  assert.equal(C.metarAgeClass(-20 * MIN), "none");
  assert.equal(C.metarAgeClass(-10 * MIN), "current");
  const ahead = rep("KPOC 071447Z 00000KT 10SM CLR 12/01 A3009", "2026-12-07T14:47:00Z");
  const v = C.cardView({ station: "KPOC", iem: iemWith({ KPOC: ahead }), nws: {}, now: NOW });
  assert.equal(v.state, "none");
  assert.equal(v.raw, null);
});

test("report time: a record time with no time zone on it is not trusted", () => {
  assert.equal(C.reportTime("KPOC 070347Z 00000KT 10SM CLR", "2026-12-07 03:47:00"), null);
  assert.equal(C.reportTime("KPOC 070347Z 00000KT 10SM CLR", "2026-12-07T03:47:00"), null);
  assert.notEqual(C.reportTime("KPOC 070347Z 00000KT 10SM CLR", "2026-12-07T03:47:00+00:00"), null);
});

test("NWS: the newest entry with raw text wins even if the list comes oldest first", () => {
  const body = fxJson("nws-obs-KRAL.json");
  const flipped = { features: body.features.slice().reverse() };
  assert.match(C.pickNws(flipped).raw, /^KRAL 070253Z/);
  assert.equal(C.pickNws(flipped).recordTime, "2026-12-07T02:53:00+00:00");
});

test("decode: funnel clouds, squalls and dust are not dropped", () => {
  const wxOf = (s) => C.decodeMetar("KRAL 071253Z 18030G45KT 2SM " + s + " BKN020 15/10 A2990").weather;
  assert.equal(wxOf("FC"), "Funnel Cloud");
  assert.equal(wxOf("+FC"), "Tornado or Waterspout");
  assert.equal(wxOf("SQ"), "Squalls");
  assert.equal(wxOf("DS"), "Dust Storm");
  assert.equal(wxOf("SS"), "Sandstorm");
  assert.equal(wxOf("-RA SQ"), "Light Rain, Squalls");
});

/* ---------- events ---------- */

const at = (y, m, d, hh, mm) => new Date(y, m - 1, d, hh || 0, mm || 0).getTime();   // local time
const ev = (id, date, extra) => Object.assign({ id: String(id), title: "Event " + id, date: date }, extra || {});

test("event date: the page's own format is read by hand", () => {
  assert.deepEqual(C.parseEventDate("Saturday, Mar 22, 2026"), { year: 2026, month: 3, day: 22 });
  assert.deepEqual(C.parseEventDate("Mar 22, 2026"), { year: 2026, month: 3, day: 22 });
  assert.deepEqual(C.parseEventDate("Sunday, September 6, 2026"), { year: 2026, month: 9, day: 6 });
  assert.deepEqual(C.parseEventDate("Sat, Sept. 5 2026"), { year: 2026, month: 9, day: 5 });
  assert.deepEqual(C.parseEventDate("2026-03-22"), { year: 2026, month: 3, day: 22 });
  assert.deepEqual(C.parseEventDate("3/22/2026"), { year: 2026, month: 3, day: 22 });
});

test("event date: junk, missing and impossible dates come back as nothing and never throw", () => {
  for (const bad of ["", "soon", "Saturday", "Mar 2026", "Feb 30, 2026", "Foo 12, 2026", "13/45/2026", null, undefined, 42, {}]) {
    assert.equal(C.parseEventDate(bad), null, String(bad));
  }
});

test("event past: an event is past only after the end of its own day", () => {
  const e = ev(1, "Saturday, Mar 22, 2026");
  assert.equal(C.eventIsPast(e, at(2026, 3, 22, 15, 0)), false);
  assert.equal(C.eventIsPast(e, at(2026, 3, 22, 23, 59)), false);
  assert.equal(C.eventIsPast(e, at(2026, 3, 23, 0, 1)), true);
  assert.equal(C.eventIsPast(e, at(2026, 3, 21, 9, 0)), false);
  assert.equal(C.eventIsPast(ev(2, "Sunday, Mar 21, 2026"), at(2026, 3, 22, 15, 0)), true);
  assert.equal(C.eventIsPast(ev(3, "Thursday, Dec 31, 2026"), at(2027, 1, 1, 0, 1)), true);
});

test("event past: an unreadable or missing date is treated as not past", () => {
  const now = at(2026, 12, 6, 12, 0);
  assert.equal(C.eventIsPast(ev(1, "sometime in spring"), now), false);
  assert.equal(C.eventIsPast({ id: "2", title: "No date" }, now), false);
  assert.equal(C.eventIsPast(null, now), false);
});

test("event split: upcoming soonest first, past most recent first, undated last", () => {
  const now = at(2026, 6, 15, 12, 0);
  const list = [
    ev("a", "Saturday, Mar 22, 2026"),
    ev("b", "Saturday, Jul 18, 2026"),
    ev("c", "to be announced"),
    ev("d", "Monday, Jun 15, 2026"),
    ev("e", "Sunday, Jun 14, 2026"),
    { id: "f", title: "No date at all" },
    ev("g", "Friday, Jul 3, 2026")
  ];
  const split = C.splitEvents(list, now);
  assert.deepEqual(split.upcoming.map((e) => e.id), ["d", "g", "b", "c", "f"]);
  assert.deepEqual(split.past.map((e) => e.id), ["e", "a"]);
  assert.equal(list[0].id, "a", "the list handed in is left alone");
});

test("event split: all past gives nothing upcoming, and a bad list gives two empty lists", () => {
  const spring = ["Saturday, Mar 22, 2026", "Sunday, Mar 29, 2026", "Friday, Apr 3, 2026", "Saturday, Apr 11, 2026"];
  const all = C.splitEvents(spring.map((d, i) => ev(i + 1, d)), at(2026, 12, 6, 12, 0));
  assert.equal(all.upcoming.length, 0);
  assert.deepEqual(all.past.map((e) => e.id), ["4", "3", "2", "1"]);
  for (const bad of [null, undefined, "x", {}]) {
    assert.deepEqual(C.splitEvents(bad, Date.now()), { upcoming: [], past: [] });
  }
});

test("event count: the hero line counts every upcoming event, this month or not", () => {
  const now = at(2026, 6, 15, 12, 0);
  const split = C.splitEvents([ev(1, "Jun 20, 2026"), ev(2, "Jun 27, 2026"), ev(3, "Jul 4, 2026"), ev(4, "Jun 1, 2026")], now);
  assert.equal(C.comingUpText(split.upcoming.length), "3 events");
  assert.equal(C.comingUpText(1), "1 event");
  assert.equal(C.comingUpText(0), "No upcoming events right now.");
  assert.equal(C.EMPTY_EVENTS, "No upcoming events right now.");
});

test("calendar file: an all-day event starts on its date and ends the next day", () => {
  const ics = C.buildIcs([ev(1, "Saturday, Mar 22, 2026", { title: "Hangar Talk, P-40; live", venue: "Planes of Fame", city: "Chino, CA", url: "https://example.org/e" })]);
  const lines = ics.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines[lines.length - 1], "END:VCALENDAR");
  assert.ok(lines.includes("DTSTART;VALUE=DATE:20260322"));
  assert.ok(lines.includes("DTEND;VALUE=DATE:20260323"));
  assert.ok(lines.includes("SUMMARY:Hangar Talk\\, P-40\\; live"));
  assert.ok(lines.includes("LOCATION:Planes of Fame\\, Chino\\, CA"));
  assert.ok(lines.includes("URL:https://example.org/e"));
  assert.ok(lines.includes("UID:velvetrunway-event-1@velvetrunway"));
});

test("calendar file: month and year ends roll over, and undated events are left out", () => {
  const ics = C.buildIcs([ev(1, "Thursday, Dec 31, 2026"), ev(2, "Feb 28, 2027"), ev(3, "Feb 29, 2028"), ev(4, "to be announced")]);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(ics, /DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301/);
  assert.match(ics, /DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
  assert.equal((C.buildIcs([]).match(/BEGIN:VEVENT/g) || []).length, 0);
  assert.equal((C.buildIcs(null).match(/BEGIN:VEVENT/g) || []).length, 0);
});

test("calendar file: an event with no id still gets a steady id of its own", () => {
  const a = C.buildIcs([{ title: "One", date: "Jul 4, 2026" }, { title: "Two", date: "Jul 4, 2026" }]);
  const uids = a.split("\r\n").filter((l) => l.startsWith("UID:"));
  assert.equal(uids.length, 2);
  assert.notEqual(uids[0], uids[1]);
  const again = C.buildIcs([{ title: "One", date: "Jul 4, 2026" }, { title: "Two", date: "Jul 4, 2026" }]);
  assert.deepEqual(again.split("\r\n").filter((l) => l.startsWith("UID:")), uids);
});

test("calendar file: backslashes and line breaks in text are escaped", () => {
  const ics = C.buildIcs([ev(1, "Mar 22, 2026", { title: "Ramp \\ apron", description: "Line one\nLine two; bring chairs" })]);
  const lines = ics.split("\r\n");
  assert.ok(lines.includes("SUMMARY:Ramp \\\\ apron"));
  assert.ok(lines.includes("DESCRIPTION:Line one\\nLine two\\; bring chairs"));
});

test("calendar file: every event carries a time stamp, taken from the time handed in", () => {
  const stamp = Date.UTC(2026, 11, 7, 5, 30, 9);
  const ics = C.buildIcs([ev(1, "Mar 22, 2026"), ev(2, "Mar 29, 2026")], stamp);
  assert.equal((ics.match(/\r\nDTSTAMP:20261207T053009Z\r\n/g) || []).length, 2);
  assert.match(C.buildIcs([ev(1, "Mar 22, 2026")]), /\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
});
