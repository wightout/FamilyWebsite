"use strict";
// Tests for the sun times and daylight countdown in js/core.js. Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const C = require("../js/core.js");

const utc = (s) => Date.parse(s);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const POC = C.STATIONS.KPOC;
const RAL = C.STATIONS.KRAL;
const reference = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "sun-reference.json"), "utf8"));

const near = (actual, expectedIso, label) => {
  assert.equal(typeof actual, "number", label + " should be a time");
  const off = Math.abs(actual - utc(expectedIso));
  assert.ok(off <= 2 * MIN, label + " is " + Math.round(off / 1000) + " s away from " + expectedIso);
};

/* ---------- home field positions ---------- */

test("stations: the three home fields carry a position and a short name", () => {
  assert.equal(C.STATIONS.KPOC.short, "Brackett");
  assert.equal(C.STATIONS.KCCB.short, "Cable");
  assert.equal(C.STATIONS.KRAL.short, "Riverside");
  for (const icao of C.HOME_FIELDS) {
    const s = C.STATIONS[icao];
    assert.ok(s.lat > 33.9 && s.lat < 34.2, icao + " latitude");
    assert.ok(s.lon < -117.4 && s.lon > -117.8, icao + " longitude");
  }
  assert.deepEqual(C.HOME_FIELDS, ["KPOC", "KCCB", "KRAL"]);
});

/* ---------- sun times ---------- */

for (const c of reference.cases) {
  test("sun times: " + c.icao + " on " + c.date + " match the saved reference within 2 minutes", () => {
    const t = C.sunTimes(c.lat, c.lon, utc(c.date + "T20:00:00Z"));
    near(t.dawnMs, c.dawn, "dawn");
    near(t.sunriseMs, c.sunrise, "sunrise");
    near(t.sunsetMs, c.sunset, "sunset");
    near(t.duskMs, c.dusk, "dusk");
  });
}

test("sun times: the day is picked by the field's longitude, not by the UTC date", () => {
  // 00:30Z on 8 December is 4:30 in the afternoon of the 7th at Brackett.
  const t = C.sunTimes(POC.lat, POC.lon, utc("2026-12-08T00:30:00Z"));
  near(t.sunsetMs, "2026-12-08T00:41:40Z", "sunset");
  near(t.sunriseMs, "2026-12-07T14:43:45Z", "sunrise");
});

test("sun times: just after the field's own midnight the day has moved on", () => {
  // 08:00Z on 8 December is a few minutes past midnight at Brackett.
  const t = C.sunTimes(POC.lat, POC.lon, utc("2026-12-08T08:00:00Z"));
  assert.ok(t.sunriseMs > utc("2026-12-08T14:43:00Z") && t.sunriseMs < utc("2026-12-08T14:47:00Z"));
  assert.ok(t.sunsetMs > utc("2026-12-09T00:39:00Z") && t.sunsetMs < utc("2026-12-09T00:44:00Z"));
});

test("sun times: the order is always dawn, sunrise, sunset, dusk", () => {
  for (const day of ["2026-01-15", "2026-04-15", "2026-07-15", "2026-10-15"]) {
    const t = C.sunTimes(RAL.lat, RAL.lon, utc(day + "T20:00:00Z"));
    assert.ok(t.dawnMs < t.sunriseMs && t.sunriseMs < t.sunsetMs && t.sunsetMs < t.duskMs, day);
  }
});

test("sun times: where the sun never sets the times are empty, not wrong", () => {
  const t = C.sunTimes(80, 0, utc("2026-06-21T12:00:00Z"));
  assert.equal(t.sunriseMs, null);
  assert.equal(t.sunsetMs, null);
});

test("sun times: junk in gives empty times", () => {
  const t = C.sunTimes(undefined, POC.lon, utc("2026-06-21T12:00:00Z"));
  assert.deepEqual(t, { dawnMs: null, sunriseMs: null, sunsetMs: null, duskMs: null });
  assert.deepEqual(C.sunTimes(POC.lat, POC.lon, NaN), { dawnMs: null, sunriseMs: null, sunsetMs: null, duskMs: null });
});

/* ---------- daylight ---------- */

test("daylight: mid afternoon is day, counting to sunset", () => {
  const d = C.daylight(POC.lat, POC.lon, utc("2026-12-07T22:00:00Z"));
  assert.equal(d.phase, "day");
  near(d.untilMs, "2026-12-08T00:41:40Z", "sunset");
});

test("daylight: ten minutes after sunset is dusk, counting to dark", () => {
  const d = C.daylight(POC.lat, POC.lon, utc("2026-12-08T00:52:00Z"));
  assert.equal(d.phase, "dusk");
  near(d.untilMs, "2026-12-08T01:09:09Z", "dusk");
});

test("daylight: an hour after sunset is night, counting to tomorrow's sunrise", () => {
  const d = C.daylight(POC.lat, POC.lon, utc("2026-12-08T01:45:00Z"));
  assert.equal(d.phase, "night");
  assert.ok(d.untilMs > utc("2026-12-08T14:43:00Z") && d.untilMs < utc("2026-12-08T14:47:00Z"));
});

test("daylight: just past the field's midnight is night, counting to that morning's sunrise", () => {
  const d = C.daylight(POC.lat, POC.lon, utc("2026-12-08T08:00:00Z"));
  assert.equal(d.phase, "night");
  assert.ok(d.untilMs > utc("2026-12-08T14:43:00Z") && d.untilMs < utc("2026-12-08T14:47:00Z"));
});

test("daylight: just before sunrise is night with minutes to go", () => {
  const d = C.daylight(POC.lat, POC.lon, utc("2026-12-07T14:30:00Z"));
  assert.equal(d.phase, "night");
  near(d.untilMs, "2026-12-07T14:43:45Z", "sunrise");
});

test("daylight: the countdown is never behind the clock at any hour of the day", () => {
  const start = utc("2026-06-21T00:00:00Z");
  for (let i = 0; i < 24 * 4; i++) {
    const now = start + i * 15 * MIN;
    const d = C.daylight(RAL.lat, RAL.lon, now);
    assert.ok(d.untilMs > now, "at " + new Date(now).toISOString());
    assert.ok(d.untilMs - now < 15 * HOUR, "at " + new Date(now).toISOString());
  }
});

test("daylight: no answer where the sun does not rise or set", () => {
  assert.equal(C.daylight(80, 0, utc("2026-06-21T12:00:00Z")), null);
});

/* ---------- countdown wording ---------- */

test("countdown: short form", () => {
  assert.equal(C.countdown(134 * MIN), "2h 14m");
  assert.equal(C.countdown(2 * HOUR), "2h");
  assert.equal(C.countdown(20 * MIN), "20m");
  assert.equal(C.countdown(30 * 1000), "under 1m");
  assert.equal(C.countdown(0), "under 1m");
  assert.equal(C.countdown(-5 * MIN), "under 1m");
  assert.equal(C.countdown(null), "");
  assert.equal(C.countdown(NaN), "");
});

test("countdown: spoken form", () => {
  assert.equal(C.countdownWords(134 * MIN), "2 hours 14 minutes");
  assert.equal(C.countdownWords(61 * MIN), "1 hour 1 minute");
  assert.equal(C.countdownWords(2 * HOUR), "2 hours");
  assert.equal(C.countdownWords(20 * MIN), "20 minutes");
  assert.equal(C.countdownWords(30 * 1000), "less than a minute");
  assert.equal(C.countdownWords(undefined), "");
});

test("daylight text: one short line and one spoken line per phase", () => {
  const day = C.daylightText(POC.lat, POC.lon, utc("2026-12-07T22:00:00Z"));
  assert.match(day.text, /^Sunset in 2h 4[0-3]m$/);
  assert.match(day.words, /^sunset in 2 hours 4[0-3] minutes$/);
  const dusk = C.daylightText(POC.lat, POC.lon, utc("2026-12-08T00:52:00Z"));
  assert.match(dusk.text, /^Dark in 1[5-9]m$/);
  assert.match(dusk.words, /^dark in 1[5-9] minutes$/);
  const night = C.daylightText(POC.lat, POC.lon, utc("2026-12-08T01:45:00Z"));
  assert.match(night.text, /^Sunrise in 1[23]h/);
  assert.equal(C.daylightText(80, 0, utc("2026-06-21T12:00:00Z")), null);
});

/* ---------- which day the Sun section shows ---------- */

test("sun times ahead: in daylight and at dusk it is today's times", () => {
  for (const at of ["2026-12-07T22:00:00Z", "2026-12-08T00:52:00Z", "2026-12-07T14:30:00Z"]) {
    assert.deepEqual(C.sunTimesAhead(POC.lat, POC.lon, utc(at)), C.sunTimes(POC.lat, POC.lon, utc(at)), at);
  }
});

test("sun times ahead: once it is dark it is tomorrow's times, the same sunrise the strip counts down to", () => {
  const now = utc("2026-12-08T01:45:00Z");
  const t = C.sunTimesAhead(POC.lat, POC.lon, now);
  assert.ok(t.sunriseMs > utc("2026-12-08T14:43:00Z") && t.sunriseMs < utc("2026-12-08T14:47:00Z"));
  assert.ok(t.sunsetMs > utc("2026-12-09T00:39:00Z") && t.sunsetMs < utc("2026-12-09T00:44:00Z"));
  assert.equal(t.sunriseMs, C.daylight(POC.lat, POC.lon, now).untilMs);
});

test("sun times ahead: every time shown is still to come, or belongs to the day in progress", () => {
  const start = utc("2026-12-07T08:00:00Z");
  for (let i = 0; i < 24 * 4; i++) {
    const now = start + i * 15 * MIN;
    const t = C.sunTimesAhead(RAL.lat, RAL.lon, now);
    assert.ok((t.duskMs || t.sunsetMs) > now, "at " + new Date(now).toISOString());
  }
});

test("sun times ahead: empty where the sun does not rise or set", () => {
  assert.equal(C.sunTimesAhead(80, 0, utc("2026-06-21T12:00:00Z")).sunriseMs, null);
});

/* ---------- added after review ---------- */

test("sun times: east of Greenwich the day is still the field's own", () => {
  // Tokyo at noon local on the June solstice: sunrise about 4:26 and sunset about 7:00 in the evening, local.
  const t = C.sunTimes(35.68, 139.69, utc("2026-06-21T03:00:00Z"));
  assert.ok(t.sunriseMs > utc("2026-06-20T19:22:00Z") && t.sunriseMs < utc("2026-06-20T19:30:00Z"), new Date(t.sunriseMs).toISOString());
  assert.ok(t.sunsetMs > utc("2026-06-21T09:56:00Z") && t.sunsetMs < utc("2026-06-21T10:04:00Z"), new Date(t.sunsetMs).toISOString());
});

test("daylight: where the sun sets but it never gets dark, sunset leads straight to the next sunrise", () => {
  const noon = utc("2026-05-20T12:00:00Z");
  const t = C.sunTimes(64, 0, noon);
  assert.equal(typeof t.sunsetMs, "number");
  assert.equal(t.duskMs, null);
  const after = t.sunsetMs + 5 * MIN;
  const d = C.daylight(64, 0, after);
  assert.equal(d.phase, "night");
  assert.ok(d.untilMs > after && d.untilMs - after < 8 * HOUR);
  assert.equal(C.sunTimesAhead(64, 0, after).sunriseMs, d.untilMs);
});
