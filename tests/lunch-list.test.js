"use strict";
// Checks the saved lunch-run list itself (data/lunch-runs.json), using the same cleaning the page uses.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/core.js");
const LIST = require("../data/lunch-runs.json");

const POC = C.STATIONS.KPOC;
const HOME = { lat: POC.lat, lon: POC.lon, short: POC.short };

test("lunch list: there is something on it", () => {
  assert.ok(Array.isArray(LIST) && LIST.length > 0);
});

test("lunch list: every saved field becomes a card, none dropped by the cleaning", () => {
  const cards = C.lunchRuns(LIST, HOME);
  assert.equal(cards.length, LIST.length);
  assert.deepEqual(cards.map((c) => c.code).sort(), LIST.map((e) => e.code).sort());
  assert.equal(new Set(LIST.map((e) => e.code)).size, LIST.length, "no field listed twice");
});

test("lunch list: every card has a working-shape link and a distance line", () => {
  C.lunchRuns(LIST, HOME).forEach((card) => {
    assert.ok(card.link, card.name + " has an https link");
    assert.ok(card.where, card.name + " has a distance line");
    assert.ok(card.city, card.name + " has a city");
  });
});

test("lunch list: Brackett comes first and nothing is further than a lunch run", () => {
  const cards = C.lunchRuns(LIST, HOME);
  assert.equal(cards[0].where, "At Brackett");
  cards.forEach((card) => assert.ok(card.nm <= 60, card.name + " is within 60 nautical miles"));
});

test("lunch list: every restaurant link in the file survives the cleaning", () => {
  const cards = C.lunchRuns(LIST, HOME);
  LIST.forEach((entry) => {
    const card = cards.find((c) => c.code === entry.code);
    entry.restaurants.forEach((r, i) => {
      assert.equal(card.restaurants[i].name, r.name, "name is not cut short");
      if (r.link && r.link !== entry.link) assert.ok(card.restaurants[i].link, r.name + " link is kept");
    });
  });
});

test("lunch list: notes are short, whole and plainly worded", () => {
  C.lunchRuns(LIST, HOME).forEach((card) => {
    card.restaurants.forEach((r) => {
      assert.ok(!/…$/.test(r.note), r.name + " note is not cut off");
      assert.ok(!/[—]/.test(r.note + r.name + card.name), "no long dashes");
    });
  });
});
