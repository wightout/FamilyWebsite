"use strict";
// Tests for runway wind and density altitude in js/core.js. Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");

const C = require("../js/core.js");

const utc = (s) => Date.parse(s);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const rep = (raw, time, source) => ({ raw, timeMs: time === null ? null : utc(time), source: source || "iem" });
const iemWith = (reports) => ({ ok: true, reports: Object.assign({ KPOC: null, KCCB: null, KRAL: null, KONT: null }, reports) });
const EW = { ends: ["9", "27"], trueDeg: 90 };

/* ---------- the field table ---------- */

test("fields: elevation and true runway headings from the FAA record", () => {
  assert.equal(C.STATIONS.KPOC.elevationFt, 1014);
  assert.deepEqual(C.STATIONS.KPOC.runways, [{ ends: ["8L and 8R", "26L and 26R"], trueDeg: 93 }]);
  assert.equal(C.STATIONS.KCCB.elevationFt, 1444);
  assert.deepEqual(C.STATIONS.KCCB.runways, [{ ends: ["6", "24"], trueDeg: 69 }]);
  assert.equal(C.STATIONS.KRAL.elevationFt, 819);
  assert.deepEqual(C.STATIONS.KRAL.runways, [{ ends: ["9", "27"], trueDeg: 103 }, { ends: ["16", "34"], trueDeg: 179 }]);
});

/* ---------- headwind and crosswind ---------- */

test("wind components: straight down the runway is all headwind", () => {
  assert.deepEqual(C.windComponents(90, 10, 90), { endIndex: 0, headKt: 10, crossKt: 0, side: null });
});

test("wind components: the end that gives a headwind is the one picked", () => {
  assert.deepEqual(C.windComponents(270, 10, 90), { endIndex: 1, headKt: 10, crossKt: 0, side: null });
  assert.deepEqual(C.windComponents(180, 12, 179), { endIndex: 0, headKt: 12, crossKt: 0, side: null });
});

test("wind components: dead across is all crosswind with no headwind", () => {
  const north = C.windComponents(360, 10, 90);
  assert.equal(north.headKt, 0);
  assert.equal(north.crossKt, 10);
  assert.equal(north.side, "left");
  const south = C.windComponents(180, 10, 90);
  assert.equal(south.headKt, 0);
  assert.equal(south.crossKt, 10);
  assert.equal(south.side, "right");
});

test("wind components: 30 degrees off at 20 knots is 17 on the nose and 10 across", () => {
  assert.deepEqual(C.windComponents(300, 20, 270), { endIndex: 0, headKt: 17, crossKt: 10, side: "right" });
  assert.deepEqual(C.windComponents(240, 20, 270), { endIndex: 0, headKt: 17, crossKt: 10, side: "left" });
});

test("wind components: headings either side of north", () => {
  // Riverside 16/34 runs 179 and 359 true.
  assert.deepEqual(C.windComponents(10, 10, 179), { endIndex: 1, headKt: 10, crossKt: 2, side: "right" });
  assert.deepEqual(C.windComponents(350, 10, 179), { endIndex: 1, headKt: 10, crossKt: 2, side: "left" });
  assert.deepEqual(C.windComponents(360, 10, 10), { endIndex: 0, headKt: 10, crossKt: 2, side: "left" });
  assert.deepEqual(C.windComponents(20, 10, 350), { endIndex: 0, headKt: 9, crossKt: 5, side: "right" });
});

test("wind components: there is never a tailwind", () => {
  for (let dir = 10; dir <= 360; dir += 10) {
    for (const rwy of [69, 93, 103, 179]) {
      const w = C.windComponents(dir, 15, rwy);
      assert.ok(w.headKt >= 0, dir + " on " + rwy);
      assert.ok(w.crossKt >= 0 && w.crossKt <= 15, dir + " on " + rwy);
    }
  }
});

test("wind components: junk in gives nothing", () => {
  assert.equal(C.windComponents(null, 10, 90), null);
  assert.equal(C.windComponents(270, undefined, 90), null);
  assert.equal(C.windComponents(270, 10, NaN), null);
});

/* ---------- the lines the page prints ---------- */

test("runway lines: headwind and crosswind with the side", () => {
  const lines = C.runwayWindLines({ windDirDeg: 300, windKt: 20, gustKt: null }, [{ ends: ["27", "9"], trueDeg: 270 }]);
  assert.deepEqual(lines, ["Runway 27: headwind 17 kt, crosswind 10 kt from the right"]);
});

test("runway lines: a gust adds a second figure to each, so the crosswind is not understated", () => {
  const lines = C.runwayWindLines({ windDirDeg: 300, windKt: 20, gustKt: 30 }, [{ ends: ["27", "9"], trueDeg: 270 }]);
  assert.deepEqual(lines, ["Runway 27: headwind 17 kt (gusting 26), crosswind 10 kt (gusting 15) from the right"]);
});

test("runway lines: straight down the runway says no crosswind", () => {
  assert.deepEqual(C.runwayWindLines({ windDirDeg: 270, windKt: 10, gustKt: null }, [EW]), ["Runway 27: headwind 10 kt, no crosswind"]);
});

test("runway lines: Brackett's parallel pair is one line, not two", () => {
  const lines = C.runwayWindLines({ windDirDeg: 250, windKt: 12, gustKt: null }, C.STATIONS.KPOC.runways);
  assert.deepEqual(lines, ["Runways 26L and 26R: headwind 11 kt, crosswind 5 kt from the left"]);
});

test("runway lines: Riverside gets one line per runway", () => {
  const lines = C.runwayWindLines({ windDirDeg: 300, windKt: 10, gustKt: null }, C.STATIONS.KRAL.runways);
  assert.deepEqual(lines, [
    "Runway 27: headwind 10 kt, crosswind 3 kt from the right",
    "Runway 34: headwind 5 kt, crosswind 9 kt from the left"
  ]);
});

test("runway lines: calm and variable winds get one plain sentence", () => {
  assert.deepEqual(C.runwayWindLines({ windDirDeg: 0, windKt: 0, gustKt: null }, C.STATIONS.KRAL.runways), ["Calm wind. No crosswind."]);
  assert.deepEqual(C.runwayWindLines({ windDirDeg: null, windKt: 4, gustKt: null }, [EW]), ["Variable wind. Up to 4 kt from any side."]);
  assert.deepEqual(C.runwayWindLines({ windDirDeg: null, windKt: 4, gustKt: 14 }, [EW]), ["Variable wind. Up to 14 kt from any side."]);
});

test("runway lines: no wind in the report, or no runways, gives no lines", () => {
  assert.deepEqual(C.runwayWindLines({ visibilitySm: 10 }, [EW]), []);
  assert.deepEqual(C.runwayWindLines(null, [EW]), []);
  assert.deepEqual(C.runwayWindLines({ windDirDeg: 270, windKt: 10 }, undefined), []);
});

/* ---------- density altitude ---------- */

test("density altitude: a standard day at sea level is zero", () => {
  assert.equal(C.densityAltitude(0, 29.92, 15), 0);
});

test("density altitude: a hot day at Brackett", () => {
  // 1,014 ft, 30.09, 35 C: pressure altitude 844, standard 13.3 C, 3,444 ft.
  assert.equal(C.densityAltitude(1014, 30.09, 35), 3400);
});

test("density altitude: a cold high-pressure day is below the field", () => {
  const da = C.densityAltitude(1014, 30.20, 0);
  assert.equal(da, -900);
  assert.ok(da < 1014);
});

test("density altitude: a missing figure gives nothing", () => {
  assert.equal(C.densityAltitude(1014, undefined, 20), null);
  assert.equal(C.densityAltitude(1014, 30.09, null), null);
  assert.equal(C.densityAltitude(undefined, 30.09, 20), null);
});

/* ---------- what the card prints under the report ---------- */

const NOW = utc("2026-12-07T02:10:00Z");
const POC = rep("KPOC 070153Z 27008KT 10SM CLR 20/05 A3009", "2026-12-07T01:53:00Z");
const ONT = rep("KONT 070153Z 25006KT 10SM FEW200 21/04 A3008", "2026-12-07T01:53:00Z");

test("runway notes: a current report of the field's own gives the lines, the report time and the caution", () => {
  const n = C.runwayNotes({ station: "KPOC", iem: iemWith({ KPOC: POC }), nws: {}, now: NOW });
  assert.equal(n.state, "shown");
  assert.deepEqual(n.lines, ["Runways 26L and 26R: headwind 8 kt, no crosswind"]);
  assert.equal(n.density, "Density altitude about 1,600 ft");
  assert.equal(n.basis, "Worked out from the 0153Z report. Wind direction is true, not magnetic.");
  assert.equal(n.caution, "Planning aid. Check official sources before flight.");
});

test("runway notes: no number for magnetic variation appears anywhere", () => {
  const n = C.runwayNotes({ station: "KRAL", iem: iemWith({ KRAL: rep("KRAL 070153Z 30010G18KT 10SM CLR 20/05 A3009", "2026-12-07T01:53:00Z") }), nws: {}, now: NOW });
  const all = n.lines.concat([n.density, n.basis, n.caution]).join(" ");
  assert.doesNotMatch(all, /variation|\d+\s*(degrees|°)\s*(east|west|E|W)\b/i);
  assert.equal(n.lines.length, 2);
  assert.match(n.lines[0], /^Runway 27: headwind 10 kt \(gusting 17\), crosswind 3 kt \(gusting 5\) from the right$/);
});

test("runway notes: Cable never borrows Ontario's numbers and says so", () => {
  const n = C.runwayNotes({ station: "KCCB", iem: iemWith({ KONT: ONT }), nws: {}, now: NOW });
  assert.equal(n.state, "withheld");
  assert.equal(n.message, "Runway wind and density altitude are not worked out from Ontario's report.");
  assert.equal(n.lines, undefined);
});

test("runway notes: an old report gets a sentence, not numbers", () => {
  const n = C.runwayNotes({ station: "KPOC", iem: iemWith({ KPOC: POC }), nws: {}, now: POC.timeMs + 3 * HOUR });
  assert.equal(n.state, "withheld");
  assert.equal(n.message, "Runway wind and density altitude need a current report.");
});

test("runway notes: nothing at all when there is no report, or the field has no runway table", () => {
  assert.equal(C.runwayNotes({ station: "KRAL", iem: iemWith({}), nws: {}, now: NOW }), null);
  assert.equal(C.runwayNotes({ station: "KRAL", iem: { ok: false }, nws: {}, now: NOW }), null);
  assert.equal(C.runwayNotes({ station: "KONT", iem: iemWith({ KONT: ONT }), nws: {}, now: NOW }), null);
  assert.equal(C.runwayNotes({ station: "KLAX", iem: iemWith({}), nws: {}, now: NOW }), null);
});

test("runway notes: wind only, when temperature or altimeter is missing", () => {
  const n = C.runwayNotes({ station: "KPOC", iem: iemWith({ KPOC: rep("KPOC 070153Z 27008KT 10SM CLR", "2026-12-07T01:53:00Z") }), nws: {}, now: NOW });
  assert.equal(n.state, "shown");
  assert.equal(n.lines.length, 1);
  assert.equal(n.density, null);
});

test("runway notes: density altitude only, when the report has no wind group", () => {
  const n = C.runwayNotes({ station: "KPOC", iem: iemWith({ KPOC: rep("KPOC 070153Z 10SM CLR 35/05 A3009", "2026-12-07T01:53:00Z") }), nws: {}, now: NOW });
  assert.deepEqual(n.lines, []);
  assert.equal(n.density, "Density altitude about 3,400 ft");
  assert.equal(n.basis, "Worked out from the 0153Z report.");
});

/* ---------- added after review ---------- */

test("wind components: the figures match the better of the two ends, worked the long way", () => {
  for (let dir = 10; dir <= 360; dir += 10) {
    for (const rwy of [69, 93, 103, 179]) {
      const w = C.windComponents(dir, 15, rwy);
      const headOn = (heading) => 15 * Math.cos((dir - heading) * Math.PI / 180);
      const best = Math.max(headOn(rwy), headOn(rwy + 180));
      assert.equal(w.headKt, Math.round(best), dir + " on " + rwy);
      assert.equal(w.endIndex, headOn(rwy) >= headOn(rwy + 180) - 1e-9 ? 0 : 1, dir + " on " + rwy);
      assert.ok(Math.abs(Math.hypot(w.headKt, w.crossKt) - 15) <= 1, dir + " on " + rwy);
    }
  }
});

test("runway lines: when only the gust has a crosswind, the line says so without a zero", () => {
  const lines = C.runwayWindLines({ windDirDeg: 270, windKt: 10, gustKt: 25 }, [{ ends: ["27", "9"], trueDeg: 268 }]);
  assert.deepEqual(lines, ["Runway 27: headwind 10 kt (gusting 25), crosswind gusting 1 kt from the right"]);
});
