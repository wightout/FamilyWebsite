"use strict";
// Runs the real site build on a throwaway folder. Needs ImageMagick; skipped where it is not installed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const B = require("../scripts/build-site.js");
const G = require("../scripts/gallery-lib.js");

const tool = B.findTool();
const opts = { skip: tool ? false : "ImageMagick is not installed" };

const PAGE = "<html><body>\n      <div class=\"gallery-grid\">\n        <!-- GALLERY:START -->\n        <figure>stale</figure>\n        <!-- GALLERY:END -->\n      </div>\n</body></html>\n";

const seg = (marker, body) => {
  const len = body.length + 2;
  return Buffer.concat([Buffer.from([0xff, marker, len >> 8, len & 0xff]), body]);
};
// A camera-data block that says "this picture is stored on its side" (orientation 6) and names a date.
function exifBlock() {
  const date = Buffer.from("2026:03:14 10:22:01\0", "latin1");
  const tiff = Buffer.alloc(8 + 2 + 2 * 12 + 4);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);                      // two entries
  tiff.writeUInt16LE(0x0112, 10);                // Orientation
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(6, 18);
  tiff.writeUInt16LE(0x0132, 22);                // DateTime
  tiff.writeUInt16LE(2, 24);
  tiff.writeUInt32LE(date.length, 26);
  tiff.writeUInt32LE(tiff.length, 30);           // the text sits right after this table
  return seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, date]));
}

// A wide 800 x 600 JPEG with camera data and a text comment spliced in after the first two bytes.
function dirtyJpeg(dir, name) {
  const clean = path.join(dir, "clean-" + name);
  execFileSync(tool.bin, ["-size", "800x600", "gradient:red-blue", "-quality", "80", "jpg:" + clean]);
  const bytes = fs.readFileSync(clean);
  fs.rmSync(clean);
  const dirty = Buffer.concat([bytes.subarray(0, 2), exifBlock(), seg(0xfe, Buffer.from("taken at home", "latin1")), bytes.subarray(2)]);
  fs.writeFileSync(path.join(dir, name), dirty);
  return dirty;
}

function makeSite() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vr-build-"));
  for (const dir of ["images", "js", "data", "docs", "tests"]) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, "index.html"), PAGE);
  fs.writeFileSync(path.join(root, "styles.css"), "body{}");
  fs.writeFileSync(path.join(root, "README.md"), "not for the site");
  fs.writeFileSync(path.join(root, "js", "core.js"), "module.exports = { STATIONS: { KPOC: { name: 'Brackett Field' } } };");
  fs.writeFileSync(path.join(root, "data", "events.json"), "[]");
  fs.writeFileSync(path.join(root, "docs", "plan.md"), "private notes");
  fs.writeFileSync(path.join(root, "images", "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  return root;
}

test("build: photos come out small, upright and clean, and the original is not published", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  const original = dirtyJpeg(path.join(root, "images"), "2026-03-14_KPOC_warbird-selfie.jpg");
  assert.ok(G.cameraData(original).length >= 2, "the test photo should start out carrying camera data");

  const result = B.build({ root, out });
  assert.deepEqual(result.published, ["2026-03-14_KPOC_warbird-selfie.jpg"]);
  assert.deepEqual(result.skipped, []);

  const made = fs.readdirSync(path.join(out, "images")).sort();
  assert.deepEqual(made, ["2026-03-14-kpoc-warbird-selfie-1600.jpg", "2026-03-14-kpoc-warbird-selfie-600.jpg", "favicon.svg"]);
  for (const name of made.filter((n) => n.endsWith(".jpg"))) {
    assert.deepEqual(G.cameraData(fs.readFileSync(path.join(out, "images", name))), [], name);
  }
  // Stored on its side, so the upright copy is taller than it is wide: 450 x 600 from 800 x 600.
  const dims = execFileSync(tool.bin, [path.join(out, "images", made[1]), "-format", "%w %h", "info:"]).toString().trim();
  assert.equal(dims, "450 600");
  // Never enlarged: the 1600 copy of an 800 x 600 photo stays 600 x 800.
  assert.equal(execFileSync(tool.bin, [path.join(out, "images", made[0]), "-format", "%w %h", "info:"]).toString().trim(), "600 800");

  const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.match(page, /<img src="images\/2026-03-14-kpoc-warbird-selfie-600\.jpg" data-full="images\/2026-03-14-kpoc-warbird-selfie-1600\.jpg" width="450" height="600" loading="lazy" alt="Warbird Selfie\." \/>/);
  assert.match(page, /<figcaption>Warbird Selfie <span class="photo-detail">Mar 14, 2026 • Brackett Field<\/span><\/figcaption>/);
  assert.doesNotMatch(page, /stale/);

  // Only the site's own files are published.
  assert.deepEqual(fs.readdirSync(out).sort(), ["data", "images", "index.html", "js", "styles.css"]);
  assert.deepEqual(B.check({ out }), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test("build: a camera-named photo takes its caption and its place from the date inside it", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  dirtyJpeg(path.join(root, "images"), "IMG_4821.JPG");
  execFileSync(tool.bin, ["-size", "400x300", "xc:green", "jpg:" + path.join(root, "images", "apple-pie.jpg")]);
  B.build({ root, out });
  const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.match(page, /<figcaption>March 14, 2026<\/figcaption>/);
  assert.ok(page.indexOf("img-4821-600.jpg") < page.indexOf("apple-pie-600.jpg"), "the dated photo goes first");
  assert.doesNotMatch(page, /2026:03:14|10:22/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("build: one bad photo is left out and named, and the rest still publish", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  dirtyJpeg(path.join(root, "images"), "good-one.jpg");
  fs.writeFileSync(path.join(root, "images", "broken.jpg"), "this is not a picture");
  fs.writeFileSync(path.join(root, "images", "IMG_0001.HEIC"), "phone format");
  const result = B.build({ root, out });
  assert.deepEqual(result.published, ["good-one.jpg"]);
  assert.deepEqual(result.skipped.map((s) => s.file).sort(), ["IMG_0001.HEIC", "broken.jpg"]);
  assert.match(result.skipped.find((s) => s.file === "IMG_0001.HEIC").reason, /JPEG/);
  assert.deepEqual(fs.readdirSync(path.join(out, "images")).sort(), ["favicon.svg", "good-one-1600.jpg", "good-one-600.jpg"]);
  const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.doesNotMatch(page, /broken|HEIC/i);
  assert.deepEqual(B.check({ out }), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test("build: when no photo converts at all, it stops and publishes nothing", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  fs.writeFileSync(path.join(root, "images", "broken.jpg"), "this is not a picture");
  assert.throws(() => B.build({ root, out }), /None of the 1 photos/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("build: a folder with no photos gives an empty gallery and a working site", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  const result = B.build({ root, out });
  assert.deepEqual(result.published, []);
  assert.match(fs.readFileSync(path.join(out, "index.html"), "utf8"), /<!-- GALLERY:START -->\n        <!-- GALLERY:END -->/);
  assert.deepEqual(B.check({ out }), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test("check: catches an original that slipped through, camera data, and a missing picture", opts, () => {
  const root = makeSite();
  const out = path.join(root, "_site");
  dirtyJpeg(path.join(root, "images"), "good-one.jpg");
  B.build({ root, out });
  assert.deepEqual(B.check({ out }), []);

  fs.copyFileSync(path.join(root, "images", "good-one.jpg"), path.join(out, "images", "good-one.jpg"));
  let problems = B.check({ out });
  assert.ok(problems.some((p) => /good-one\.jpg: an original photo was copied through/.test(p)));
  assert.ok(problems.some((p) => /good-one\.jpg: carries .*EXIF/.test(p)));
  fs.rmSync(path.join(out, "images", "good-one.jpg"));

  fs.copyFileSync(path.join(root, "images", "good-one.jpg"), path.join(out, "images", "good-one-600.jpg"));
  problems = B.check({ out });
  assert.ok(problems.some((p) => /good-one-600\.jpg: carries .*EXIF/.test(p)), "a dirty file under a sized name is still caught");

  fs.rmSync(path.join(out, "images", "good-one-1600.jpg"));
  assert.ok(B.check({ out }).some((p) => /points at images\/good-one-1600\.jpg/.test(p)));
  assert.deepEqual(B.check({ out: path.join(root, "nowhere") }), ["_site has no index.html. Run the build first."]);
  fs.rmSync(root, { recursive: true, force: true });
});
