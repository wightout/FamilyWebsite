"use strict";
// What the page must not print about where the family lives.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const PAGE = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf-8");

test("privacy: the page does not print a home ZIP code", () => {
  assert.ok(!/\bzip\b/i.test(PAGE), "the word ZIP is not on the page");
  assert.ok(!/\b917\d\d\b/.test(PAGE), "no local five-digit ZIP code is on the page");
});

test("privacy: the area is named by the valley instead", () => {
  assert.ok(/Pomona Valley/.test(PAGE));
});
