"use strict";
// The family sheet: which addresses the page will read, reading the spreadsheet (.csv file) text,
// and turning its rows into events and logbook entries.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../js/core.js");

const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const ID = "2PACX-1vSAMPLEsampleSAMPLEsample0123456789_-abc";
const PUB = "https://docs.google.com/spreadsheets/d/e/" + ID + "/pub";

/* ---------- which address the page will read ---------- */

test("sheet address: the published-tab form passes", () => {
  assert.equal(C.sheetAddress(PUB + "?gid=0&single=true&output=csv"), PUB + "?gid=0&single=true&output=csv");
  assert.equal(C.sheetAddress("  " + PUB + "?output=csv  "), PUB + "?output=csv");
});

test("sheet address: anything else is treated as not set", () => {
  const bad = [
    "", null, undefined, 42, {},
    "http://docs.google.com/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://docs.google.com.example.org/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://example.org@docs.google.com/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://user:pw@docs.google.com/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://docs.google.com:8443/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://sheets.google.com/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0",
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/export?format=csv",
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/gviz/tq?tqx=out:csv",
    PUB,
    PUB + "?output=html",
    PUB + "?output=tsv",
    PUB + "html?output=csv",
    PUB + "/../../../../forms/x?output=csv",
    "https://docs.google.com/spreadsheets/d/e/short/pub?output=csv",
    "javascript:alert(1)",
    "docs.google.com/spreadsheets/d/e/" + ID + "/pub?output=csv",
    "not an address"
  ];
  for (const text of bad) assert.equal(C.sheetAddress(text), null, String(text));
});

test("form address: only the public fill-in form passes, never the edit address", () => {
  const form = "https://docs.google.com/forms/d/e/1FAIpQLSsampleSAMPLEsample0123456789_-abcdefgh/viewform";
  assert.equal(C.formAddress(form), form);
  assert.equal(C.formAddress(form + "?usp=sf_link"), form + "?usp=sf_link");
  for (const text of ["", null, form.replace("https:", "http:"), form.replace("/viewform", "/edit"),
    "https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit",
    "https://forms.gle/abc123", "https://docs.google.com.example.org/forms/d/e/x/viewform",
    "https://x@docs.google.com/forms/d/e/1FAIpQLSsampleSAMPLEsample0123456789_-abcdefgh/viewform"]) {
    assert.equal(C.formAddress(text), null, String(text));
  }
});

/* ---------- the reader ---------- */

test("reader: plain rows", () => {
  assert.deepEqual(C.parseCsv("a,b,c\n1,2,3\n"), [["a", "b", "c"], ["1", "2", "3"]]);
  assert.deepEqual(C.parseCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]], "no line end on the last row");
});

test("reader: quotes hold commas, doubled quotes and line breaks", () => {
  assert.deepEqual(C.parseCsv('name,note\n"Smith, J","said ""hi"""\n"two\nlines",x\n'),
    [["name", "note"], ["Smith, J", 'said "hi"'], ["two\nlines", "x"]]);
  assert.deepEqual(C.parseCsv('a,"",c\n'), [["a", "", "c"]]);
});

test("reader: Windows line ends, a byte order mark and blank lines", () => {
  assert.deepEqual(C.parseCsv("﻿a,b\r\n1,2\r\n\r\n3,4\r\n\r\n"), [["a", "b"], ["1", "2"], ["3", "4"]]);
  assert.deepEqual(C.parseCsv('a\r\n"x\r\ny"\r\n'), [["a"], ["x\r\ny"]]);
});

test("reader: empty text, a header alone, and junk types", () => {
  assert.deepEqual(C.parseCsv(""), []);
  assert.deepEqual(C.parseCsv("\n\n"), []);
  assert.deepEqual(C.parseCsv("title,date\n"), [["title", "date"]]);
  assert.deepEqual(C.parseCsv(null), []);
  assert.deepEqual(C.parseCsv(42), []);
});

test("reader: a quote left open reads to the end and does not hang or throw", () => {
  assert.deepEqual(C.parseCsv('a,b\n"open,2\n3,4'), [["a", "b"], ["open,2\n3,4"]]);
});

/* ---------- rows into events ---------- */

test("events: named columns are read, in any order and any case", () => {
  const got = C.eventsFromSheet("DATE , Tags,title,  City\n2027-01-16,\"Fly-in, Family\",Sample Fly-In,La Verne\n");
  assert.equal(got.ok, true);
  assert.deepEqual(got.events, [{ id: "sheet-1", title: "Sample Fly-In", date: "2027-01-16", time: "", venue: "", city: "La Verne",
    description: "", url: "", tags: ["Fly-in", "Family"] }]);
});

test("events: the sample sheet comes out in the page's shape, and other columns are never read", () => {
  const got = C.eventsFromSheet(fixture("sheet-events.csv"));
  assert.equal(got.ok, true);
  assert.equal(got.events.length, 3, "the row with no title is dropped");
  const first = got.events[0];
  assert.equal(first.title, "Sample Pancake Fly-In");
  assert.equal(first.date, "Saturday, Jan 16, 2027");
  assert.equal(first.time, "8:00 AM");
  assert.equal(first.venue, "Sample Field");
  assert.equal(first.city, "La Verne, CA");
  assert.equal(first.url, "https://example.org/fly-in");
  assert.deepEqual(first.tags, ["Fly-in", "Family"]);
  assert.deepEqual(Object.keys(first).sort(), ["city", "date", "description", "id", "tags", "time", "title", "url", "venue"]);
  assert.doesNotMatch(JSON.stringify(got.events), /example\.org"?,?"?someone|someone@|other@|12\/1\/2026|TRUE/);
});

test("events: a link that is not https is dropped, and text stays text", () => {
  const events = C.eventsFromSheet(fixture("sheet-events.csv")).events;
  assert.equal(events[1].url, "");
  assert.equal(events[1].description, 'She said "bring a jacket" and meant it. Doors at six.');
  assert.equal(events[2].description, '=HYPERLINK("https://example.org")', "a formula typed as text is shown as text");
});

test("events: a date that cannot be read keeps the event, and the page sorts it last", () => {
  const events = C.eventsFromSheet(fixture("sheet-events.csv")).events;
  assert.equal(events[2].title, "Sample Date To Be Announced");
  assert.equal(C.parseEventDate(events[2].date), null);
  const split = C.splitEvents(events, Date.UTC(2026, 11, 7));
  assert.equal(split.upcoming[split.upcoming.length - 1].title, "Sample Date To Be Announced");
});

test("events: over-long text is cut and tags are capped", () => {
  const tags = Array.from({ length: 20 }, (_, i) => "tag" + i).join(",");
  const got = C.eventsFromSheet("title,date,description,tags\n" + "T".repeat(500) + ",2027-01-01," + "D".repeat(5000) + ",\"" + tags + "\"\n");
  assert.ok(got.events[0].title.length <= 120);
  assert.ok(got.events[0].description.length <= 600);
  assert.equal(got.events[0].tags.length, 6);
});

test("events: no more than 200 rows are taken", () => {
  let text = "title,date\n";
  for (let i = 0; i < 500; i += 1) text += "Event " + i + ",2027-01-01\n";
  assert.equal(C.eventsFromSheet(text).events.length, 200);
});

test("events: a reply that is not the sheet counts as a failed load, never as an empty list", () => {
  const failed = (text, why) => {
    const got = C.eventsFromSheet(text);
    assert.equal(got.ok, false, why);
    assert.deepEqual(got.events, [], why);
    assert.equal(typeof got.reason, "string", why);
  };
  failed("", "empty reply");
  failed(null, "nothing");
  failed("<!DOCTYPE html><html><body>Sign in</body></html>", "a sign-in page");
  failed("  <html>", "html with leading space");
  failed("title,date\n", "header alone");
  failed("title,date\n,\n,2027-01-01\n", "rows but no titles");
  failed("name,when\nSample,2027-01-01\n", "none of the expected headers");
  failed("title,venue\nSample,Field\n", "no date column");
  failed("title,date\n#REF!,\n", "an error cell");
  failed("title,date\nSample,#N/A\n", "an error cell in a read column");
  failed("title,date\nLoading...,\n", "the sheet was still working it out");
});

test("events: an error cell in a column the page does not read is ignored", () => {
  assert.equal(C.eventsFromSheet("title,date,notes\nSample,2027-01-01,#REF!\n").ok, true);
});

/* ---------- rows into logbook entries ---------- */

test("logbook: the sample sheet comes out in the page's shape", () => {
  const got = C.logbookFromSheet(fixture("sheet-logbook.csv"));
  assert.equal(got.ok, true);
  assert.equal(got.entries.length, 2, "the row with no name is dropped");
  assert.deepEqual(got.entries[0], { id: "sheet-1", name: "Sample Valley Lap", date: "Dec 1, 2026", location: "La Verne",
    aircraft: "Cessna 172", duration: "44 min", memory: "Smooth air, clear mountains." });
  assert.equal(got.entries[1].memory, "<script>alert(1)</script> stayed text");
});

test("logbook: failed loads are told apart from real lists, same as events", () => {
  for (const text of ["", "<html>", "name,date\n", "title,date\nSample,2027-01-01\n", "name,date\n#NAME?,x\n"]) {
    const got = C.logbookFromSheet(text);
    assert.equal(got.ok, false, text);
    assert.deepEqual(got.entries, []);
  }
});

test("logbook: over-long text is cut", () => {
  const got = C.logbookFromSheet("name,date,memory\n" + "N".repeat(400) + ",2026-01-01," + "M".repeat(4000) + "\n");
  assert.ok(got.entries[0].name.length <= 120);
  assert.ok(got.entries[0].memory.length <= 600);
});

test("events: a quote left open in the sheet text is a failed load, not a mangled list", () => {
  const got = C.eventsFromSheet('title,date\nA,2026-12-01\n"B,2026-12-02\nC,2026-12-03');
  assert.equal(got.ok, false);
  assert.deepEqual(got.events, []);
  assert.equal(C.logbookFromSheet('name,date\n"A,2026-12-01\n').ok, false);
});

test("events: a time stuck on the end of the date is taken off, so the date can be read", () => {
  const got = C.eventsFromSheet("title,date\nA,12/05/2026 19:00:00\nB,2026-12-05 7:00 PM\nC,\"Saturday, Dec 5, 2026\"\nD,1/2/2027 9:05\n");
  assert.deepEqual(got.events.map((e) => e.date), ["12/05/2026", "2026-12-05", "Saturday, Dec 5, 2026", "1/2/2027"]);
  got.events.forEach((e) => assert.ok(C.parseEventDate(e.date), e.date));
  assert.equal(C.logbookFromSheet("name,date\nA,12/05/2026 19:00:00\n").entries[0].date, "12/05/2026");
});
