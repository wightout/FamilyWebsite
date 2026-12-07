"use strict";
// Tests for the three-field strip in js/core.js. Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");

const C = require("../js/core.js");

const utc = (s) => Date.parse(s);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = utc("2026-12-07T22:10:00Z"); // early afternoon at the home fields, about 2.5 hours of sun left
const rep = (raw, time, source) => ({ raw, timeMs: time === null ? null : utc(time), source: source || "iem" });
const iemWith = (reports) => ({ ok: true, reports: Object.assign({ KPOC: null, KCCB: null, KRAL: null, KONT: null }, reports) });

const POC = rep("KPOC 072153Z 27008KT 10SM CLR 20/05 A3009", "2026-12-07T21:53:00Z");
const ONT = rep("KONT 072153Z 25006KT 10SM FEW200 21/04 A3008", "2026-12-07T21:53:00Z");
const tile = (station, iem, nws, extra) => C.glanceTile(Object.assign({ station, iem, nws: nws || {}, now: NOW }, extra || {}));

test("strip tile: a current report shows the category chip and the wind", () => {
  const t = tile("KPOC", iemWith({ KPOC: POC }));
  assert.equal(t.icao, "KPOC");
  assert.equal(t.short, "Brackett");
  assert.equal(t.state, "current");
  assert.equal(t.chip, "VFR");
  assert.equal(t.line, null);
  assert.equal(t.wind, "270 at 8 kt");
  assert.match(t.daylightText, /^Sunset in 2h 3\dm$/);
  assert.match(t.label, /^Brackett, VFR, wind 270 at 8 knots, sunset in 2 hours 3\d minutes$/);
});

test("strip tile: first load says Checking and shows no wind", () => {
  const t = tile("KPOC", undefined, undefined, { pending: true });
  assert.equal(t.state, "loading");
  assert.equal(t.chip, null);
  assert.equal(t.line, "Checking");
  assert.equal(t.wind, null);
  assert.match(t.daylightText, /^Sunset in/);
  assert.match(t.label, /^Brackett, checking, sunset in /);
});

test("strip tile: a refresh in flight keeps the report already on hand", () => {
  const t = tile("KPOC", iemWith({ KPOC: POC }), {}, { pending: true });
  assert.equal(t.state, "current");
  assert.equal(t.chip, "VFR");
});

test("strip tile: an old report loses the chip, says how old, keeps the wind", () => {
  const t = tile("KPOC", iemWith({ KPOC: POC }), {}, { now: POC.timeMs + 130 * MIN });
  assert.equal(t.state, "old");
  assert.equal(t.chip, null);
  assert.equal(t.line, "Old report, 2h 10m");
  assert.equal(t.wind, "270 at 8 kt");
  assert.match(t.label, /^Brackett, old report 2 hours 10 minutes, wind 270 at 8 knots, /);
});

test("strip tile: Cable shows Ontario's wind and says so, with no chip", () => {
  const t = tile("KCCB", iemWith({ KONT: ONT }));
  assert.equal(t.short, "Cable");
  assert.equal(t.state, "standin");
  assert.equal(t.chip, null);
  assert.equal(t.line, "Showing Ontario");
  assert.equal(t.wind, "250 at 6 kt");
  assert.match(t.label, /^Cable, showing Ontario, wind 250 at 6 knots, sunset in /);
});

test("strip tile: Cable with an old Ontario report says both things", () => {
  const t = tile("KCCB", iemWith({ KONT: ONT }), {}, { now: ONT.timeMs + 2 * HOUR });
  assert.equal(t.state, "standin");
  assert.equal(t.line, "Showing Ontario, old report 2h");
  assert.match(t.label, /^Cable, showing Ontario, old report 2 hours, wind 250 at 6 knots/);
});

test("strip tile: a source answered but had nothing says No report", () => {
  const t = tile("KRAL", iemWith({}), { KRAL: { ok: true, report: null } });
  assert.equal(t.state, "none");
  assert.equal(t.chip, null);
  assert.equal(t.line, "No report");
  assert.equal(t.wind, null);
  assert.match(t.label, /^Riverside, no report, sunset in /);
});

test("strip tile: no source answering says Weather unavailable", () => {
  const t = tile("KRAL", { ok: false }, { KRAL: { ok: false } });
  assert.equal(t.state, "unavailable");
  assert.equal(t.line, "Weather unavailable");
  assert.equal(t.wind, null);
  assert.match(t.label, /^Riverside, weather unavailable, sunset in /);
});

test("strip tile: the daylight line is there even with no weather at all", () => {
  const t = tile("KRAL", { ok: false }, { KRAL: { ok: false } }, { now: utc("2026-12-08T01:45:00Z") });
  assert.match(t.daylightText, /^Sunrise in 1[23]h/);
});

test("strip tile: calm, variable and gusting winds", () => {
  const at = "2026-12-07T21:53:00Z";
  const calm = tile("KPOC", iemWith({ KPOC: rep("KPOC 072153Z 00000KT 10SM CLR 20/05 A3009", at) }));
  assert.equal(calm.wind, "Calm");
  assert.match(calm.label, /, wind calm, /);
  const vrb = tile("KPOC", iemWith({ KPOC: rep("KPOC 072153Z VRB04KT 10SM CLR 20/05 A3009", at) }));
  assert.equal(vrb.wind, "Variable at 4 kt");
  assert.match(vrb.label, /, wind variable at 4 knots, /);
  const gust = tile("KPOC", iemWith({ KPOC: rep("KPOC 072153Z 03012G22KT 10SM CLR 20/05 A3009", at) }));
  assert.equal(gust.wind, "030 at 12 kt, gusts 22");
  assert.match(gust.label, /, wind 030 at 12 knots gusting 22, /);
});

test("strip tile: a current report with no wind group shows the chip and no wind", () => {
  const t = tile("KPOC", iemWith({ KPOC: rep("KPOC 072153Z 10SM CLR 20/05 A3009", "2026-12-07T21:53:00Z") }));
  assert.equal(t.state, "current");
  assert.equal(t.chip, "VFR");
  assert.equal(t.wind, null);
  assert.match(t.label, /^Brackett, VFR, sunset in /);
});

test("strip tile: a low ceiling shows its own category", () => {
  const t = tile("KPOC", iemWith({ KPOC: rep("KPOC 072153Z 27008KT 2SM BR OVC008 12/11 A3009", "2026-12-07T21:53:00Z") }));
  assert.equal(t.chip, "IFR");
});

test("strip tile: an airport that is not on the list gives nothing", () => {
  assert.equal(C.glanceTile({ station: "KLAX", iem: iemWith({}), nws: {}, now: NOW }), null);
});

test("strip: one tile per home field, in menu order", () => {
  const tiles = C.glanceTiles({ iem: iemWith({ KPOC: POC, KONT: ONT }), nws: {}, now: NOW });
  assert.deepEqual(tiles.map((t) => t.icao), ["KPOC", "KCCB", "KRAL"]);
  assert.deepEqual(tiles.map((t) => t.state), ["current", "standin", "none"]);
});

test("strip: pending is taken per field", () => {
  const tiles = C.glanceTiles({ iem: undefined, nws: {}, now: NOW, pending: { KPOC: true, KCCB: true, KRAL: false } });
  assert.deepEqual(tiles.map((t) => t.state), ["loading", "loading", "unavailable"]);
});
