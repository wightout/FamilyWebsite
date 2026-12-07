"use strict";
// Tests for scripts/gallery-lib.js: photo names, captions, order, the gallery block and the camera-data check.
const test = require("node:test");
const assert = require("node:assert/strict");

const G = require("../scripts/gallery-lib.js");

/* ---------- which files are photos ---------- */

test("photos: jpg, jpeg, png and webp in any letter case", () => {
  for (const name of ["a.jpg", "a.JPG", "a.jpeg", "a.Png", "a.webp", "a.jfif", "a.JPE"]) assert.equal(G.isPhoto(name), true, name);
});

test("photos: other files are not photos", () => {
  for (const name of ["favicon.svg", "notes.txt", ".DS_Store", "a.heic", "a.gif", "noext"]) assert.equal(G.isPhoto(name), false, name);
});

test("photos: sized copies are never taken as originals", () => {
  assert.equal(G.isPhoto("warbird-600.jpg"), false);
  assert.equal(G.isPhoto("warbird-1600.jpg"), false);
  assert.equal(G.isPhoto("warbird-1600.JPG"), false);
  assert.equal(G.isPhoto("route-66.jpg"), true);
});

test("photos: a phone format the site cannot use gets a plain reason", () => {
  assert.match(G.unsupportedReason("IMG_4821.HEIC"), /JPEG/);
  assert.match(G.unsupportedReason("scan.tiff"), /JPEG/);
  assert.equal(G.unsupportedReason("favicon.svg"), null);
  assert.equal(G.unsupportedReason("a.jpg"), null);
  assert.equal(G.unsupportedReason(".DS_Store"), null);
});

/* ---------- reading a file name ---------- */

test("name: date, field and title", () => {
  const p = G.parsePhotoName("2026-03-14_KPOC_warbird-selfie.jpg");
  assert.deepEqual(p.date, { year: 2026, month: 3, day: 14 });
  assert.equal(p.field, "KPOC");
  assert.equal(p.title, "Warbird Selfie");
  assert.equal(p.slug, "2026-03-14-kpoc-warbird-selfie");
});

test("name: date and title, no field", () => {
  const p = G.parsePhotoName("2026-03-14_warbird-selfie.jpg");
  assert.deepEqual(p.date, { year: 2026, month: 3, day: 14 });
  assert.equal(p.field, null);
  assert.equal(p.title, "Warbird Selfie");
});

test("name: a plain name reads the way it always has", () => {
  const p = G.parsePhotoName("warbird-field-selfie.jpg");
  assert.equal(p.date, null);
  assert.equal(p.field, null);
  assert.equal(p.title, "Warbird Field Selfie");
  assert.equal(p.slug, "warbird-field-selfie");
});

test("name: an impossible date is treated as part of the title", () => {
  const p = G.parsePhotoName("2026-13-40_air-show.jpg");
  assert.equal(p.date, null);
  assert.equal(p.title, "2026 13 40 Air Show");
});

test("name: a lower-case word after the date is title, not a field", () => {
  const p = G.parsePhotoName("2026-03-14_kids_at_the_ramp.JPG");
  assert.equal(p.field, null);
  assert.equal(p.title, "Kids At The Ramp");
});

test("name: straight-off-the-camera names have no title", () => {
  for (const name of ["IMG_4821.JPG", "DSC01234.jpg", "PXL_20260314_182233.jpg", "20260314_101500.jpg", "image.png"]) {
    assert.equal(G.parsePhotoName(name).title, null, name);
  }
});

test("name: the slug is safe for a web address whatever the name was", () => {
  assert.equal(G.parsePhotoName("Mom & Dad's <Trip> (1).JPG").slug, "mom-dad-s-trip-1");
  assert.equal(G.parsePhotoName("___.jpg").slug, "photo");
});

test("slugs: two files that would share a name get told apart", () => {
  assert.deepEqual(G.uniqueSlugs(["trip", "trip", "air-show", "trip"]), ["trip", "trip-2", "air-show", "trip-3"]);
  // A made-up name must not land on a name another photo already has.
  for (const list of [["a-2", "a", "a"], ["a", "a", "a-2"], ["a", "a-2", "a", "a-2", "a-2-2"]]) {
    const out = G.uniqueSlugs(list);
    assert.equal(new Set(out).size, list.length, JSON.stringify(out));
    list.forEach((slug, i) => assert.ok(out[i].startsWith(slug), JSON.stringify(out)));
  }
});

/* ---------- the photo's own date ---------- */

test("camera date: reads the usual stamp", () => {
  assert.deepEqual(G.parseCameraDate("2026:03:14 10:22:01"), { year: 2026, month: 3, day: 14 });
  assert.deepEqual(G.parseCameraDate("2026-03-14T10:22:01"), { year: 2026, month: 3, day: 14 });
});

test("camera date: junk gives nothing", () => {
  for (const v of ["", null, undefined, "0000:00:00 00:00:00", "not a date", "2026:13:40 00:00:00"]) {
    assert.equal(G.parseCameraDate(v), null, String(v));
  }
});

/* ---------- captions ---------- */

const NAMES = { KPOC: "Brackett Field" };

test("caption: title, then date and field on a second line", () => {
  const c = G.photoCaption(G.parsePhotoName("2026-03-14_KPOC_warbird-selfie.jpg"), null, NAMES);
  assert.deepEqual(c, { title: "Warbird Selfie", detail: "Mar 14, 2026 • Brackett Field", alt: "Warbird Selfie." });
});

test("caption: a field the site does not know shows its identifier", () => {
  const c = G.photoCaption(G.parsePhotoName("2026-07-04_KOSH_air-show.jpg"), null, NAMES);
  assert.equal(c.detail, "Jul 4, 2026 • KOSH");
});

test("caption: a plain name with no date has no second line", () => {
  const c = G.photoCaption(G.parsePhotoName("warbird-field-selfie.jpg"), null, NAMES);
  assert.deepEqual(c, { title: "Warbird Field Selfie", detail: null, alt: "Warbird Field Selfie." });
});

test("caption: a plain name picks up the photo's own date", () => {
  const c = G.photoCaption(G.parsePhotoName("warbird-field-selfie.jpg"), { year: 2025, month: 11, day: 2 }, NAMES);
  assert.equal(c.detail, "Nov 2, 2025");
});

test("caption: the date in the name wins over the photo's own date", () => {
  const c = G.photoCaption(G.parsePhotoName("2026-03-14_ramp.jpg"), { year: 2020, month: 1, day: 1 }, NAMES);
  assert.equal(c.detail, "Mar 14, 2026");
});

test("caption: a camera name is replaced by the date, or by plain words when there is none", () => {
  const dated = G.photoCaption(G.parsePhotoName("IMG_4821.JPG"), { year: 2026, month: 3, day: 14 }, NAMES);
  assert.deepEqual(dated, { title: "March 14, 2026", detail: null, alt: "Family photo from March 14, 2026." });
  const bare = G.photoCaption(G.parsePhotoName("IMG_4821.JPG"), null, NAMES);
  assert.deepEqual(bare, { title: "Family photo", detail: null, alt: "Family photo." });
});

/* ---------- order ---------- */

test("order: dated photos newest first, then the rest by name", () => {
  const list = [
    { file: "zebra.jpg", date: null },
    { file: "2026-01-05_a.jpg", date: { year: 2026, month: 1, day: 5 } },
    { file: "apple.jpg", date: null },
    { file: "IMG_1.jpg", date: { year: 2026, month: 6, day: 1 } },
    { file: "2025-12-25_b.jpg", date: { year: 2025, month: 12, day: 25 } }
  ];
  assert.deepEqual(G.sortPhotos(list).map((p) => p.file),
    ["IMG_1.jpg", "2026-01-05_a.jpg", "2025-12-25_b.jpg", "apple.jpg", "zebra.jpg"]);
});

test("order: the same day falls back to the name, and the list handed in is left alone", () => {
  const d = { year: 2026, month: 3, day: 14 };
  const list = [{ file: "b.jpg", date: d }, { file: "a.jpg", date: d }];
  assert.deepEqual(G.sortPhotos(list).map((p) => p.file), ["a.jpg", "b.jpg"]);
  assert.deepEqual(list.map((p) => p.file), ["b.jpg", "a.jpg"]);
});

/* ---------- the gallery block ---------- */

test("figure: the committed page form, one plain picture", () => {
  const html = G.buildFigure({ src: "images/warbird-field-selfie.jpg", title: "Warbird Field Selfie", detail: null, alt: "Warbird Field Selfie." });
  assert.equal(html, [
    '        <figure class="gallery-tile">',
    '          <img src="images/warbird-field-selfie.jpg" alt="Warbird Field Selfie." />',
    "          <figcaption>Warbird Field Selfie</figcaption>",
    "        </figure>"
  ].join("\n"));
});

test("figure: the published form points the tile at the small copy and the viewer at the large one", () => {
  const html = G.buildFigure({ src: "images/a-600.jpg", full: "images/a-1600.jpg", width: 600, height: 450,
    title: "Warbird Selfie", detail: "Mar 14, 2026 • Brackett Field", alt: "Warbird Selfie." });
  assert.match(html, /<img src="images\/a-600\.jpg" data-full="images\/a-1600\.jpg" width="600" height="450" loading="lazy" alt="Warbird Selfie\." \/>/);
  assert.match(html, /<figcaption>Warbird Selfie <span class="photo-detail">Mar 14, 2026 • Brackett Field<\/span><\/figcaption>/);
});

test("figure: odd characters in a name cannot break the page", () => {
  const html = G.buildFigure({ src: 'images/x".jpg', title: "Mom & Dad <3", detail: null, alt: 'Say "hi".' });
  assert.match(html, /src="images\/x&quot;\.jpg"/);
  assert.match(html, /alt="Say &quot;hi&quot;\."/);
  assert.match(html, /<figcaption>Mom &amp; Dad &lt;3<\/figcaption>/);
});

const PAGE = "<main>\n      <div class=\"gallery-grid\">\n        <!-- GALLERY:START -->\n        <figure>old</figure>\n        <!-- GALLERY:END -->\n      </div>\n</main>\n";

test("gallery block: replaced between its markers and nothing else changes", () => {
  const out = G.injectGallery(PAGE, ["        <figure>one</figure>", "        <figure>two</figure>"]);
  assert.equal(out, "<main>\n      <div class=\"gallery-grid\">\n        <!-- GALLERY:START -->\n        <figure>one</figure>\n        <figure>two</figure>\n        <!-- GALLERY:END -->\n      </div>\n</main>\n");
});

test("gallery block: no photos leaves an empty, valid block", () => {
  const out = G.injectGallery(PAGE, []);
  assert.equal(out, "<main>\n      <div class=\"gallery-grid\">\n        <!-- GALLERY:START -->\n        <!-- GALLERY:END -->\n      </div>\n</main>\n");
});

test("gallery block: running it twice changes nothing the second time", () => {
  const once = G.injectGallery(PAGE, ["        <figure>one</figure>"]);
  assert.equal(G.injectGallery(once, ["        <figure>one</figure>"]), once);
});

test("gallery block: a page without the markers is an error, not a silent pass", () => {
  assert.throws(() => G.injectGallery("<main></main>", []), /markers/);
  assert.throws(() => G.injectGallery("<!-- GALLERY:END --><!-- GALLERY:START -->", []), /markers/);
});

/* ---------- the camera-data check ---------- */

const seg = (marker, body) => {
  const len = body.length + 2;
  return Buffer.concat([Buffer.from([0xff, marker, len >> 8, len & 0xff]), body]);
};
const SOI = Buffer.from([0xff, 0xd8]);
const JFIF = seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"));
const ICC = seg(0xe2, Buffer.concat([Buffer.from("ICC_PROFILE\0\x01\x01", "latin1"), Buffer.alloc(20)]));
const SCAN = Buffer.concat([seg(0xdb, Buffer.alloc(65)), seg(0xda, Buffer.alloc(6)), Buffer.from([0x12, 0x34, 0xff, 0xd9])]);
const jpeg = (...parts) => Buffer.concat([SOI, ...parts, SCAN]);

test("camera data: a clean JPEG with a colour profile passes", () => {
  assert.deepEqual(G.cameraData(jpeg(JFIF, ICC)), []);
  assert.deepEqual(G.cameraData(jpeg(JFIF)), []);
});

test("camera data: EXIF is caught", () => {
  const found = G.cameraData(jpeg(JFIF, seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), Buffer.alloc(30)]))));
  assert.equal(found.length, 1);
  assert.match(found[0], /EXIF/);
});

test("camera data: XMP, Photoshop data, a second-picture block and a comment are caught", () => {
  assert.match(G.cameraData(jpeg(JFIF, seg(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x/>", "latin1"))))[0], /XMP/);
  assert.match(G.cameraData(jpeg(JFIF, seg(0xed, Buffer.from("Photoshop 3.0\x008BIM", "latin1"))))[0], /Photoshop/);
  assert.equal(G.cameraData(jpeg(JFIF, seg(0xe2, Buffer.from("MPF\0", "latin1")))).length, 1);
  assert.match(G.cameraData(jpeg(JFIF, seg(0xfe, Buffer.from("shot at home", "latin1"))))[0], /comment/);
});

test("camera data: picture bytes are walked properly, so stuffed bytes and restart marks do not trip it", () => {
  const scan = Buffer.concat([seg(0xdb, Buffer.alloc(65)), seg(0xda, Buffer.alloc(6)),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xff, 0xd1, 0x78, 0xff, 0xd9])]);
  assert.deepEqual(G.cameraData(Buffer.concat([SOI, JFIF, scan])), []);
});

test("camera data: a block tucked in after the picture data starts is still caught", () => {
  const exif = seg(0xe1, Buffer.concat([Buffer.from("Exif", "latin1"), Buffer.alloc(2), Buffer.alloc(8)]));
  const twoScans = Buffer.concat([SOI, JFIF, seg(0xda, Buffer.alloc(6)), Buffer.from([0x12, 0x34]), exif,
    seg(0xda, Buffer.alloc(6)), Buffer.from([0x56, 0xff, 0xd9])]);
  assert.match(G.cameraData(twoScans).join(" | "), /EXIF/);
});

test("camera data: anything stored after the end of the picture is caught", () => {
  const withTrailer = Buffer.concat([jpeg(JFIF), Buffer.from("phone extras, maybe a second picture", "latin1")]);
  assert.match(G.cameraData(withTrailer).join(" | "), /after the end of the picture/);
  assert.match(G.cameraData(Buffer.concat([jpeg(JFIF), jpeg(JFIF)])).join(" | "), /after the end of the picture/);
});

test("camera data: a first block that is not the plain JFIF header is caught", () => {
  assert.match(G.cameraData(jpeg(seg(0xe0, Buffer.from("JFXX\0thumbnail", "latin1"))))[0], /APP0/);
});

test("camera data: a JPEG whose picture data never ends is cut short, not passed", () => {
  assert.match(G.cameraData(Buffer.concat([SOI, JFIF, seg(0xda, Buffer.alloc(6)), Buffer.from([0x12, 0x34])])).join(" | "), /cut short/);
});

const pngChunk = (type, body) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
};
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (...chunks) => Buffer.concat([PNG_SIG, pngChunk("IHDR", Buffer.alloc(13)), ...chunks, pngChunk("IDAT", Buffer.alloc(8)), pngChunk("IEND", Buffer.alloc(0))]);

test("camera data: PNG is clean without it and caught with it", () => {
  assert.deepEqual(G.cameraData(png()), []);
  assert.deepEqual(G.cameraData(png(pngChunk("tEXt", Buffer.from("Software\0ImageMagick", "latin1")))), []);
  assert.match(G.cameraData(png(pngChunk("eXIf", Buffer.alloc(12))))[0], /EXIF/);
  assert.match(G.cameraData(png(pngChunk("iTXt", Buffer.from("XML:com.adobe.xmp\0\0\0\0\0<x/>", "latin1"))))[0], /XMP/);
  assert.match(G.cameraData(png(pngChunk("zTXt", Buffer.from("Raw profile type exif\0\0abc", "latin1"))))[0], /EXIF/);
  assert.match(G.cameraData(png(pngChunk("tEXt", Buffer.from("Comment\0taken at home", "latin1"))))[0], /text note \(Comment\)/);
  assert.match(G.cameraData(png(pngChunk("iTXt", Buffer.from("GPSLatitude\0\0\0\0\x0034.1", "latin1"))))[0], /text note/);
});

const webp = (...chunks) => {
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), ...chunks]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from("RIFF", "latin1"), size, body]);
};
const riff = (type, body) => {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(type, "latin1"), len, body, Buffer.alloc(body.length % 2)]);
};

test("camera data: WebP is clean without it and caught with it", () => {
  assert.deepEqual(G.cameraData(webp(riff("VP8 ", Buffer.alloc(10)))), []);
  assert.match(G.cameraData(webp(riff("VP8X", Buffer.alloc(10)), riff("EXIF", Buffer.alloc(7)), riff("VP8 ", Buffer.alloc(10))))[0], /EXIF/);
  assert.match(G.cameraData(webp(riff("VP8X", Buffer.alloc(10)), riff("XMP ", Buffer.alloc(8))))[0], /XMP/);
  const cut = webp(riff("VP8 ", Buffer.alloc(10)));
  cut.writeUInt32LE(5000, 16); // the one block claims to be longer than the file
  assert.match(G.cameraData(cut).join(" | "), /cut short/);
});

test("picture kind: read from the first bytes, whatever the file is called", () => {
  assert.equal(G.pictureKind(jpeg(JFIF)), "jpeg");
  assert.equal(G.pictureKind(png()), "png");
  assert.equal(G.pictureKind(webp(riff("VP8 ", Buffer.alloc(10)))), "webp");
  assert.equal(G.pictureKind(Buffer.from("GIF89a......", "latin1")), "gif");
  assert.equal(G.pictureKind(Buffer.from("II*\0........", "latin1")), "tiff");
  assert.equal(G.pictureKind(Buffer.from("MM\0*........", "latin1")), "tiff");
  assert.equal(G.pictureKind(Buffer.from("\0\0\0\0ftypheic\0\0\0\0", "latin1")), "phone");
  assert.equal(G.pictureKind(Buffer.from("\0\0\0\0ftypqt  \0\0\0\0", "latin1")), "phone");
  assert.equal(G.pictureKind(Buffer.from("BM\0\0\0\0\0\0\0\0\0\0\0\0", "latin1")), "bmp");
  for (const text of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "body{}", "[]", "", "BMW is a car"]) {
    assert.equal(G.pictureKind(Buffer.from(text)), null, text);
  }
});

test("decoder: picked from the file ending, so a file is only ever read as what its name says", () => {
  assert.equal(G.coderFor("a.jpg"), "jpeg");
  assert.equal(G.coderFor("a.JPEG"), "jpeg");
  assert.equal(G.coderFor("a.jfif"), "jpeg");
  assert.equal(G.coderFor("a.png"), "png");
  assert.equal(G.coderFor("a.WebP"), "webp");
  assert.equal(G.coderFor("a.heic"), null);
});

test("file types: a sized name is called out, and an unknown type gets a plain reason", () => {
  assert.match(G.unsupportedReason("trip-600.jpg"), /rename/i);
  assert.match(G.unsupportedReason("scan.pjpeg"), /not published/i);
  assert.match(G.unsupportedReason("notes.txt"), /not published/i);
  assert.equal(G.unsupportedReason("favicon.svg"), null);
  assert.equal(G.passesThrough("favicon.svg"), true);
  assert.equal(G.passesThrough("favicon.ico"), false);
  assert.equal(G.passesThrough("a.jpg"), false);
});

test("camera data: a file that is not a picture, or is cut short, is reported and never passed", () => {
  assert.match(G.cameraData(Buffer.from("hello"))[0], /not a JPEG, PNG or WebP/);
  assert.match(G.cameraData(Buffer.concat([SOI, JFIF]))[0], /cut short/);
  assert.match(G.cameraData(Buffer.alloc(0))[0], /not a JPEG, PNG or WebP/);
});

/* ---------- the note for a photo that could not be published ---------- */

test("run summary: one plain line per photo left out", () => {
  const text = G.skippedSummary([{ file: "IMG_1.HEIC", reason: "HEIC photos are not supported. Export it as JPEG." }]);
  assert.match(text, /Not published: IMG_1\.HEIC \(HEIC photos are not supported\. Export it as JPEG\.\)/);
  assert.equal(G.skippedSummary([]), "");
});
