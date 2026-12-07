"use strict";
// Lunch runs: how far and which way from Brackett, and what the cards are allowed to show.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/core.js");
const SAMPLE = require("./fixtures/airports-sample.json");

const POC = C.STATIONS.KPOC;
const HOME = { lat: POC.lat, lon: POC.lon, short: POC.short };

/* ---------- distance and direction ---------- */

// Reference figures worked out a second way (vectors, not the page's formula), from the FAA positions.
const LEGS = [
  ["Chino", 33.9747793, -117.6364828, 10.08, "southeast"],
  ["Corona", 33.8976541, -117.6024398, 14.68, "southeast"],
  ["Fullerton", 33.8720142, -117.9797842, 16.47, "southwest"],
  ["Flabob", 33.9887875, -117.4099097, 19.51, "east"],
  ["Catalina", 33.4049972, -118.4157694, 51.98, "southwest"],
  ["Santa Barbara", 34.4261917, -119.8414928, 104.16, "west"]
];

test("distance: Brackett to each field matches the reference to a tenth of a mile", () => {
  for (const [name, lat, lon, nm, compass] of LEGS) {
    const leg = C.distanceBearing(POC.lat, POC.lon, lat, lon);
    assert.ok(Math.abs(leg.nm - nm) < 0.1, name + " " + leg.nm);
    assert.equal(leg.compass, compass, name);
  }
});

test("distance: the same point is zero, and there and back is the same distance", () => {
  assert.equal(C.distanceBearing(34, -117, 34, -117).nm, 0);
  const out = C.distanceBearing(POC.lat, POC.lon, 33.4049972, -118.4157694);
  const back = C.distanceBearing(33.4049972, -118.4157694, POC.lat, POC.lon);
  assert.ok(Math.abs(out.nm - back.nm) < 1e-9);
  assert.equal(back.compass, "northeast");
});

test("distance: one degree of latitude is 60 nautical miles", () => {
  assert.ok(Math.abs(C.distanceBearing(34, -117, 35, -117).nm - 60.04) < 0.05);
});

test("direction: the eight compass words, and the slice edges", () => {
  const word = (deg) => C.compassWord(deg);
  assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315].map(word),
    ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]);
  assert.equal(word(22.4), "north");
  assert.equal(word(22.5), "northeast");
  assert.equal(word(337.4), "northwest");
  assert.equal(word(337.5), "north");
  assert.equal(word(359.9), "north");
  assert.equal(word(360), "north");
  assert.equal(word(-90), "west");
  assert.equal(word(NaN), "");
});

test("direction: a leg that crosses north reads north either side of it", () => {
  assert.equal(C.distanceBearing(34, -117, 35, -117.01).compass, "north");
  assert.equal(C.distanceBearing(34, -117, 35, -116.99).compass, "north");
  assert.equal(C.distanceBearing(34, -117, 33, -117).compass, "south");
  assert.equal(C.distanceBearing(34, -117, 34, -116).compass, "east");
  assert.equal(C.distanceBearing(34, -117, 34, -118).compass, "west");
});

test("distance: junk in gives null, never a made-up number", () => {
  assert.equal(C.distanceBearing(34, -117, null, -117), null);
  assert.equal(C.distanceBearing("34", -117, 33, -117), null);
  assert.equal(C.distanceBearing(34, -117, 91, -117), null);
  assert.equal(C.distanceBearing(34, -117, 33, 181), null);
  assert.equal(C.distanceBearing(NaN, -117, 33, -117), null);
});

/* ---------- links ---------- */

test("links: only a plain https address gets through", () => {
  assert.equal(C.httpsLink("https://example.org/cafe"), "https://example.org/cafe");
  assert.equal(C.httpsLink("  https://example.org/a?b=1  "), "https://example.org/a?b=1");
  for (const bad of ["http://example.org", "javascript:alert(1)", "data:text/html,hi", "//example.org", "example.org",
    "https://user:pass@example.org", "https://localhost/x", "", null, undefined, 42, {}, "https://" + "a".repeat(400) + ".org",
    "https://1.2.3.4/menu", "https://127.1", "https://[::1]/", "https://localhost.", "https://.com", "https://example.org:8443/x"]) {
    assert.equal(C.httpsLink(bad), null, String(bad));
  }
});

/* ---------- the cards ---------- */

test("lunch runs: nearest first, with the field with no position last", () => {
  const cards = C.lunchRuns(SAMPLE, HOME);
  assert.deepEqual(cards.map((c) => c.code), ["KPOC", "KCNO", "KAVX", "XXXX"]);
});

test("lunch runs: an airport with no name, or with nowhere to eat, is left out", () => {
  const names = C.lunchRuns(SAMPLE, HOME).map((c) => c.name);
  assert.ok(!names.includes(""));
  assert.ok(!names.includes("Nothing To Eat Field"));
});

test("lunch runs: the line under the name says how far and which way from Brackett", () => {
  const byCode = {};
  C.lunchRuns(SAMPLE, HOME).forEach((c) => { byCode[c.code] = c; });
  assert.equal(byCode.KCNO.where, "10 nautical miles southeast of Brackett");
  assert.equal(byCode.KAVX.where, "52 nautical miles southwest of Brackett");
  assert.equal(byCode.KPOC.where, "At Brackett");
  assert.equal(byCode.XXXX.where, null, "no position, so no distance line and no guess");
});

test("lunch runs: one nautical mile is singular", () => {
  const one = C.lunchRuns([{ name: "Close Field", lat: HOME.lat + 1 / 60, lon: HOME.lon, restaurants: [{ name: "Cafe" }] }], HOME);
  assert.equal(one[0].where, "1 nautical mile north of Brackett");
});

test("lunch runs: restaurants keep their name and note; a nameless one is dropped", () => {
  const byCode = {};
  C.lunchRuns(SAMPLE, HOME).forEach((c) => { byCode[c.code] = c; });
  assert.deepEqual(byCode.KCNO.restaurants.map((r) => r.name), ["Sample Hangar Cafe", "Second Sample Diner"]);
  assert.equal(byCode.KCNO.restaurants[0].note, "Made-up entry for tests.");
  assert.deepEqual(byCode.XXXX.restaurants.map((r) => r.name), ["Sample Cafe With No Position"]);
});

test("lunch runs: links are https or nothing, and each says where it goes", () => {
  const byCode = {};
  C.lunchRuns(SAMPLE, HOME).forEach((c) => { byCode[c.code] = c; });
  assert.equal(byCode.KCNO.link, "https://example.org/chino");
  assert.equal(byCode.KCNO.linkText, "Chino Airport website");
  assert.equal(byCode.KCNO.restaurants[0].link, "https://example.org/sample-hangar-cafe");
  assert.equal(byCode.KCNO.restaurants[0].linkText, "Sample Hangar Cafe website");
  assert.equal(byCode.KCNO.restaurants[1].link, null);
  assert.equal(byCode.KPOC.restaurants[0].link, null, "http is dropped");
  assert.equal(byCode.KPOC.link, null);
  assert.equal(byCode.XXXX.link, null, "javascript: is dropped");
  assert.equal(byCode.XXXX.restaurants[0].link, null);
});

test("lunch runs: a restaurant link that is just the airport's page is shown once, as the airport's", () => {
  const avx = C.lunchRuns(SAMPLE, HOME).find((c) => c.code === "KAVX");
  assert.equal(avx.link, "https://example.org/catalina");
  assert.equal(avx.restaurants[0].link, null);
});

test("lunch runs: over-long text is cut, and odd types never reach the page", () => {
  const cards = C.lunchRuns([{
    code: "<b>", name: "N".repeat(300), city: 7, lat: "34", lon: " -115.5 ",
    restaurants: [{ name: "R".repeat(300), description: "D".repeat(900) }, { name: { toString: () => "x" } }, "just a string", null]
  }], HOME);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].name.length <= 80);
  assert.equal(cards[0].code, "");
  assert.equal(cards[0].city, "");
  assert.equal(cards[0].where, "114 nautical miles east of Brackett", "numbers typed in quotes still count");
  assert.equal(cards[0].restaurants.length, 1);
  assert.ok(cards[0].restaurants[0].name.length <= 80);
  assert.ok(cards[0].restaurants[0].note.length <= 200);
});

test("lunch runs: an empty or missing list gives no cards", () => {
  assert.deepEqual(C.lunchRuns([], HOME), []);
  assert.deepEqual(C.lunchRuns(null, HOME), []);
  assert.deepEqual(C.lunchRuns({ not: "a list" }, HOME), []);
  assert.deepEqual(C.lunchRuns("[]", HOME), []);
});

test("lunch runs: with no home position the cards still show, without distances", () => {
  const cards = C.lunchRuns(SAMPLE, null);
  assert.equal(cards.length, 4);
  assert.ok(cards.every((c) => c.where === null));
});

test("lunch runs: a position that is not a plain number gives no distance, not a wrong one", () => {
  for (const bad of ["34N", "", "abc", "1e2", null, true, [34], "34,1"]) {
    const cards = C.lunchRuns([{ name: "Odd Field", lat: bad, lon: -117, restaurants: [{ name: "Cafe" }] }], HOME);
    assert.equal(cards[0].where, null, JSON.stringify(bad));
  }
});

test("lunch runs: restaurants that are not a list mean no card, and the saved list is left as it was", () => {
  assert.deepEqual(C.lunchRuns([{ name: "Field", restaurants: "Cafe" }, { name: "Field", restaurants: { name: "Cafe" } }, 7, null, [1]], HOME), []);
  const before = JSON.stringify(SAMPLE);
  C.lunchRuns(SAMPLE, HOME);
  assert.equal(JSON.stringify(SAMPLE), before);
});
