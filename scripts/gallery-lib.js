"use strict";
// Shared gallery logic: reading photo file names, captions, order, the gallery block in the page,
// and the check that a published picture carries no camera data. Plain functions, no file access.
// Used by scripts/update-gallery.js (local preview) and scripts/build-site.js (what gets published).

const START = "<!-- GALLERY:START -->";
const END = "<!-- GALLERY:END -->";
// Photo endings the site accepts, and the one decoder each is read with. A file is only ever read as what
// its name says, so a file dressed up under the wrong ending fails to convert and is left out.
const CODERS = { ".jpg": "jpeg", ".jpeg": "jpeg", ".jfif": "jpeg", ".jpe": "jpeg", ".png": "png", ".webp": "webp" };
// The only files in images/ that are published as they are.
const PASS_THROUGH = new Set([".svg"]);
const SIZED_NAME = "Its name ends in -600 or -1600, which the site keeps for its own copies. Rename it.";
const NOT_PUBLISHED = "This file type is not published. Photos need to be JPEG, PNG or WebP.";
// Picture formats people do push, which the site cannot turn into a web photo.
const UNSUPPORTED = {
  ".heic": "HEIC photos are not supported. Export it as JPEG.",
  ".heif": "HEIC photos are not supported. Export it as JPEG.",
  ".tif": "This file type is not supported. Export it as JPEG.",
  ".tiff": "This file type is not supported. Export it as JPEG.",
  ".gif": "This file type is not supported. Export it as JPEG.",
  ".bmp": "This file type is not supported. Export it as JPEG.",
  ".avif": "This file type is not supported. Export it as JPEG.",
  ".dng": "This file type is not supported. Export it as JPEG."
};
const SIZES = [600, 1600]; // the tile and the full-size viewer
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function extOf(filename) {
  const dot = String(filename).lastIndexOf(".");
  return dot > 0 ? String(filename).slice(dot).toLowerCase() : "";
}

function stemOf(filename) {
  const dot = String(filename).lastIndexOf(".");
  return dot > 0 ? String(filename).slice(0, dot) : String(filename);
}

function isSizedCopy(filename) {
  return new RegExp("-(" + SIZES.join("|") + ")\\.jpe?g$", "i").test(filename);
}

function coderFor(filename) {
  return CODERS[extOf(filename)] || null;
}

function isPhoto(filename) {
  return Boolean(coderFor(filename)) && !isSizedCopy(filename);
}

function passesThrough(filename) {
  return PASS_THROUGH.has(extOf(filename));
}

// True for a file that is meant to be a picture, whether or not the site can use it.
function looksLikePicture(filename) {
  const ext = extOf(filename);
  return Boolean(CODERS[ext] || UNSUPPORTED[ext]);
}

// Why a file in images/ will not be published, or null when it will be (a photo, or the favicon).
function unsupportedReason(filename) {
  const name = String(filename);
  if (name.startsWith(".") || passesThrough(name)) return null;
  if (UNSUPPORTED[extOf(name)]) return UNSUPPORTED[extOf(name)];
  if (isSizedCopy(name)) return SIZED_NAME;
  return isPhoto(name) ? null : NOT_PUBLISHED;
}

function titleCase(value) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function validDate(year, month, day) {
  if (!(year >= 1900 && year <= 2100) || !(month >= 1 && month <= 12) || !(day >= 1)) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Names a camera or phone gives a file: IMG_4821, DSC01234, PXL_20260314_182233, 20260314_101500, image.
function isCameraName(stem) {
  return /^(img|dsc|dscn|dscf|pxl|mvimg|image|photo|pic|gopr|dji)?[ _-]*\d[\d _-]*$/i.test(stem) ||
    /^(img|image|photo|pic)$/i.test(stem);
}

// "2026-03-14_KPOC_warbird-selfie.jpg" gives a date, a field and a title.
// "2026-03-14_warbird-selfie.jpg" gives a date and a title. Any other name is all title, as before.
function parsePhotoName(filename) {
  const stem = stemOf(filename);
  let date = null;
  let field = null;
  let rest = stem;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:_([A-Z][A-Z0-9]{2,3})(?=_|$))?(?:[ _-]+(.*))?$/.exec(stem);
  if (m && validDate(Number(m[1]), Number(m[2]), Number(m[3]))) {
    date = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    field = m[4] || null;
    rest = m[5] || "";
  }
  const words = rest.replace(/[_-]+/g, " ").trim();
  return {
    file: filename,
    slug: stem.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "photo",
    date: date,
    field: field,
    title: !words || isCameraName(rest) ? null : titleCase(words)
  };
}

// Gives every photo its own output name. A repeat gets -2, -3 and so on, skipping any name already taken.
function uniqueSlugs(slugs) {
  const taken = new Set();
  return slugs.map((slug) => {
    let name = slug;
    for (let n = 2; taken.has(name); n += 1) name = slug + "-" + n;
    taken.add(name);
    return name;
  });
}

// The date a camera writes into a photo: "2026:03:14 10:22:01".
function parseCameraDate(value) {
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})(?!\d)/.exec(String(value || "").trim());
  if (!m || !validDate(Number(m[1]), Number(m[2]), Number(m[3]))) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function shortDate(d) { return MONTHS_SHORT[d.month - 1] + " " + d.day + ", " + d.year; }
function longDate(d) { return MONTHS_LONG[d.month - 1] + " " + d.day + ", " + d.year; }

// parsed: a parsePhotoName() result. cameraDate: the photo's own date, read before it is stripped, or null.
// fieldNames: { KPOC: "Brackett Field", ... }. A field that is not in it shows its identifier.
function photoCaption(parsed, cameraDate, fieldNames) {
  const date = parsed.date || cameraDate || null;
  const fieldLabel = parsed.field ? ((fieldNames && fieldNames[parsed.field]) || parsed.field) : null;
  if (parsed.title) {
    return {
      title: parsed.title,
      detail: [date ? shortDate(date) : null, fieldLabel].filter(Boolean).join(" • ") || null,
      alt: parsed.title + "."
    };
  }
  if (date) return { title: longDate(date), detail: fieldLabel, alt: "Family photo from " + longDate(date) + "." };
  return { title: "Family photo", detail: fieldLabel, alt: "Family photo." };
}

function dayKey(d) { return d.year * 10000 + d.month * 100 + d.day; }

// Dated photos newest first, then the undated ones by name. Each item: { file, date }.
function sortPhotos(list) {
  return list.slice().sort((a, b) => {
    if (a.date && b.date) return dayKey(b.date) - dayKey(a.date) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.file < b.file ? -1 : a.file > b.file ? 1 : 0;
  });
}

function esc(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// photo: { src, alt, title, detail } and, for the published page, { full, width, height }.
function buildFigure(photo) {
  const attrs = ['src="' + esc(photo.src) + '"'];
  if (photo.full) {
    attrs.push('data-full="' + esc(photo.full) + '"');
    if (photo.width && photo.height) attrs.push('width="' + photo.width + '"', 'height="' + photo.height + '"');
    attrs.push('loading="lazy"');
  }
  attrs.push('alt="' + esc(photo.alt) + '"');
  const detail = photo.detail ? ' <span class="photo-detail">' + esc(photo.detail) + "</span>" : "";
  return [
    '        <figure class="gallery-tile">',
    "          <img " + attrs.join(" ") + " />",
    "          <figcaption>" + esc(photo.title) + detail + "</figcaption>",
    "        </figure>"
  ].join("\n");
}

// Replace what sits between the two markers. figures is a list of buildFigure() results.
function injectGallery(html, figures) {
  const startIndex = html.indexOf(START);
  const endIndex = html.indexOf(END);
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    throw new Error("Gallery markers not found in the page.");
  }
  return html.slice(0, startIndex + START.length) + "\n" +
    figures.map((figure) => figure + "\n").join("") + "        " + html.slice(endIndex);
}

/* ---------- the camera-data check ---------- */

function ascii(buf, from, length) { return buf.toString("latin1", from, Math.min(buf.length, from + length)); }

// Only a short list of header blocks is allowed in a published JPEG: the JFIF header, a colour profile
// and Adobe's colour marker. Anything else that can carry words or numbers about the photo is reported.
// Walks the whole file, block by block, through the picture data to the end mark.
function jpegFindings(buf) {
  const found = [];
  let at = 2;
  while (at + 2 <= buf.length) {
    if (buf[at] !== 0xff) return found.concat("the file is damaged");
    const marker = buf[at + 1];
    if (marker === 0xff) { at += 1; continue; }               // fill byte
    if (marker === 0xd9) {                                    // the end of the picture
      if (at + 2 < buf.length) found.push("data stored after the end of the picture");
      return found;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; } // marks with no body
    if (at + 4 > buf.length) break;
    const length = buf.readUInt16BE(at + 2);
    if (length < 2) return found.concat("the file is damaged");
    const body = at + 4;
    if (marker === 0xe1) {
      if (ascii(buf, body, 6) === "Exif\0\0") found.push("EXIF camera data");
      else if (ascii(buf, body, 28).indexOf("ns.adobe.com/x") !== -1) found.push("XMP data");
      else found.push("an unknown data block (APP1)");
    } else if (marker === 0xed) {
      found.push("Photoshop or IPTC data");
    } else if (marker === 0xfe) {
      found.push("a text comment");
    } else if (marker >= 0xe0 && marker <= 0xef) {
      const ok = (marker === 0xe0 && ascii(buf, body, 5) === "JFIF\0") ||
        (marker === 0xe2 && ascii(buf, body, 12) === "ICC_PROFILE\0") ||
        (marker === 0xee && ascii(buf, body, 5) === "Adobe");
      if (!ok) found.push("an extra data block (APP" + (marker - 0xe0) + ")");
    }
    at += 2 + length;
    if (marker === 0xda) {
      // Picture data. It runs to the next real mark: FF 00 is a stuffed byte and FF D0 to D7 are restart marks.
      while (at < buf.length) {
        if (buf[at] !== 0xff) { at += 1; continue; }
        const next = buf[at + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { at += 2; continue; }
        if (next === 0xff) { at += 1; continue; }
        break;
      }
    }
  }
  return found.concat("the file is cut short");
}

function pngFindings(buf) {
  const found = [];
  let at = 8;
  while (at + 8 <= buf.length) {
    const length = buf.readUInt32BE(at);
    const type = ascii(buf, at + 4, 4);
    if (type === "IEND") {
      if (at + 12 < buf.length) found.push("data stored after the end of the picture");
      return found.filter(Boolean);
    }
    if (type === "eXIf") found.push("EXIF camera data");
    if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      const keyword = ascii(buf, at + 8, Math.min(length, 80)).split("\0")[0];
      if (keyword === "XML:com.adobe.xmp") found.push("XMP data");
      else if (/^Raw profile type/i.test(keyword)) {
        found.push(/exif|app1/i.test(keyword) ? "EXIF camera data" : /icc|icm/i.test(keyword) ? null : "a stored profile (" + keyword + ")");
      } else if (keyword !== "Software") {
        found.push("a text note (" + keyword.replace(/[^ -~]/g, "?").slice(0, 40) + ")");
      }
    }
    at += 12 + length;
  }
  return found.filter(Boolean).concat("the file is cut short");
}

function webpFindings(buf) {
  const found = [];
  let at = 12;
  while (at + 8 <= buf.length) {
    const type = ascii(buf, at, 4);
    const length = buf.readUInt32LE(at + 4);
    if (type === "EXIF") found.push("EXIF camera data");
    if (type === "XMP ") found.push("XMP data");
    if (at + 8 + length > buf.length) return found.concat("the file is cut short");
    at += 8 + length + (length % 2);
  }
  return found;
}

// What kind of picture a file really is, judged by its first bytes and not by its name. Null for anything
// that is not a picture. "phone" covers HEIC, AVIF and phone video, which all start the same way.
function pictureKind(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && ascii(buf, 1, 3) === "PNG") return "png";
  if (buf.length >= 12 && ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 4) === "WEBP") return "webp";
  if (buf.length >= 6 && ascii(buf, 0, 4) === "GIF8") return "gif";
  if (buf.length >= 4 && (ascii(buf, 0, 4) === "II*\0" || ascii(buf, 0, 4) === "MM\0*")) return "tiff";
  if (buf.length >= 12 && ascii(buf, 4, 4) === "ftyp") return "phone";
  if (buf.length >= 14 && ascii(buf, 0, 2) === "BM" && buf.readUInt32LE(6) === 0) return "bmp";
  return null;
}

// What a picture file carries that should not be published. An empty list means it is clean.
// A file that cannot be read as a JPEG, PNG or WebP is reported, never passed.
function cameraData(buf) {
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpegFindings(buf);
  if (buf.length >= 8 && ascii(buf, 1, 3) === "PNG" && buf[0] === 0x89) return pngFindings(buf).filter(Boolean);
  if (buf.length >= 12 && ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 4) === "WEBP") return webpFindings(buf);
  return ["not a JPEG, PNG or WebP picture"];
}

function skippedSummary(skipped) {
  if (!skipped || !skipped.length) return "";
  return "### Photos not published\n\n" +
    skipped.map((s) => "- Not published: " + s.file + " (" + s.reason + ")").join("\n") + "\n";
}

module.exports = {
  START, END, SIZES,
  isPhoto, isSizedCopy, unsupportedReason, parsePhotoName, uniqueSlugs, parseCameraDate,
  photoCaption, sortPhotos, buildFigure, injectGallery, cameraData, skippedSummary,
  coderFor, passesThrough, looksLikePicture, pictureKind
};
