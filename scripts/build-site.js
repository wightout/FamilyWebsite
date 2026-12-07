"use strict";
// Builds the folder that gets published (_site).
//
//   node scripts/build-site.js           build _site from the repo
//   node scripts/build-site.js --check   prove that nothing in _site carries camera data
//
// Every photo in images/ is published as two JPEG copies: 600 pixels for the gallery tile and 1600 for the
// viewer. Both are turned upright and stripped of everything the camera wrote into the file (location,
// date, phone model). The colour profile stays. The original file is never copied to _site.
// A photo that cannot be converted is left out and named in the run summary. The rest still publish.
// Needs ImageMagick ("magick", or "convert" on older installs).

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const G = require("./gallery-lib.js");

const QUALITY = "82";
const COPY_DIRS = ["js", "data", "icons"];
const COPY_FILE_EXTS = new Set([".html", ".css"]);

function findTool() {
  for (const name of ["magick", "convert"]) {
    try {
      const out = execFileSync(name, ["-version"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
      if (/ImageMagick/.test(out)) return { bin: name, version: out.split("\n")[0] };
    } catch (e) { /* try the next name */ }
  }
  return null;
}

function run(bin, args) {
  return execFileSync(bin, args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
}

// How ImageMagick is told to open a photo: with the one decoder that matches the file's ending, first frame only.
function sourceArg(file) {
  return G.coderFor(file) + ":" + file + "[0]";
}

// The date the camera stamped on the photo, read before the copy is stripped. Used for the caption and the order.
function readCameraDate(bin, file) {
  try {
    const out = run(bin, [sourceArg(file), "-format", "%[EXIF:DateTimeOriginal]\n%[EXIF:DateTime]\n", "info:"]);
    for (const line of out.split("\n")) {
      const date = G.parseCameraDate(line);
      if (date) return date;
    }
  } catch (e) { /* no date is fine */ }
  return null;
}

function writeSized(bin, source, target, size) {
  run(bin, [
    sourceArg(source),
    "-auto-orient",                         // turn it upright while the camera's note on which way is up is still there
    "-resize", size + "x" + size + ">",     // shrink only, never enlarge
    "-background", "white", "-alpha", "remove", "-alpha", "off",
    "+profile", "!icc,*",                   // drop every embedded block except the colour profile
    "+set", "comment",
    "-interlace", "Plane",
    "-quality", QUALITY,
    "jpg:" + target
  ]);
  const found = G.cameraData(fs.readFileSync(target));
  if (found.length) throw new Error("the copy still carries " + found.join(", "));
  const dims = run(bin, [target, "-format", "%w %h", "info:"]).trim().split(" ").map(Number);
  return { width: dims[0], height: dims[1] };
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(a, b);
    else if (entry.isFile()) fs.copyFileSync(a, b);
  }
}

function fieldNames(root) {
  try {
    const core = require(path.join(root, "js", "core.js"));
    const names = {};
    Object.keys(core.STATIONS || {}).forEach((icao) => { names[icao] = core.STATIONS[icao].name; });
    return names;
  } catch (e) {
    return {};
  }
}

// options: { root, out, log }. Returns { published: [...files], skipped: [{ file, reason }] }.
function build(options) {
  const root = options.root;
  const out = options.out;
  const log = options.log || function () {};
  const tool = findTool();
  if (!tool) throw new Error("ImageMagick was not found. Nothing was built, so nothing unsafe can be published.");
  log("Image tool: " + tool.version);

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, "images"), { recursive: true });

  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && COPY_FILE_EXTS.has(path.extname(entry.name).toLowerCase())) {
      fs.copyFileSync(path.join(root, entry.name), path.join(out, entry.name));
    }
  }
  for (const dir of COPY_DIRS) {
    if (fs.existsSync(path.join(root, dir))) copyTree(path.join(root, dir), path.join(out, dir));
  }

  const imagesDir = path.join(root, "images");
  const names = fs.existsSync(imagesDir)
    ? fs.readdirSync(imagesDir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name)
    : [];
  const skipped = [];
  const photos = [];
  let pictures = 0; // files meant to be pictures, usable or not
  for (const name of names) {
    if (G.passesThrough(name)) {
      fs.copyFileSync(path.join(imagesDir, name), path.join(out, "images", name)); // the favicon
      continue;
    }
    if (G.looksLikePicture(name)) pictures += 1;
    const reason = G.unsupportedReason(name);
    if (reason) { skipped.push({ file: name, reason: reason }); continue; } // never copied as it is
    const parsed = G.parsePhotoName(name);
    const cameraDate = readCameraDate(tool.bin, path.join(imagesDir, name));
    photos.push({ file: name, parsed: parsed, cameraDate: cameraDate, date: parsed.date || cameraDate });
  }

  const ordered = G.sortPhotos(photos);
  const slugs = G.uniqueSlugs(ordered.map((p) => p.parsed.slug));
  const known = fieldNames(root);
  const figures = [];
  const published = [];
  ordered.forEach((photo, i) => {
    const source = path.join(imagesDir, photo.file);
    const made = [];
    try {
      const sizes = {};
      for (const size of G.SIZES) {
        const target = path.join(out, "images", slugs[i] + "-" + size + ".jpg");
        made.push(target);
        sizes[size] = writeSized(tool.bin, source, target, size);
      }
      const caption = G.photoCaption(photo.parsed, photo.cameraDate, known);
      figures.push(G.buildFigure({
        src: "images/" + slugs[i] + "-" + G.SIZES[0] + ".jpg",
        full: "images/" + slugs[i] + "-" + G.SIZES[1] + ".jpg",
        width: sizes[G.SIZES[0]].width, height: sizes[G.SIZES[0]].height,
        title: caption.title, detail: caption.detail, alt: caption.alt
      }));
      published.push(photo.file);
    } catch (e) {
      made.forEach((file) => fs.rmSync(file, { force: true })); // never leave half a photo behind
      const text = String((e.stderr && e.stderr.toString()) || e.message || e).trim().split("\n")[0]
        .split(root + path.sep).join(""); // name the file, not the folder the build ran in
      skipped.push({ file: photo.file, reason: "could not be converted: " + text.slice(0, 160) });
    }
  });

  // An empty images folder is a fair choice. Pictures in it and none publishable is a fault: stop.
  if (pictures && !published.length) {
    const first = skipped.find((item) => G.looksLikePicture(item.file));
    throw new Error("None of the " + pictures + " photos could be published. Nothing was built. First problem: " + first.file + ": " + first.reason);
  }

  const pagePath = path.join(out, "index.html");
  if (!fs.existsSync(pagePath)) throw new Error("index.html was not found.");
  fs.writeFileSync(pagePath, G.injectGallery(fs.readFileSync(pagePath, "utf8"), figures), "utf8");

  log("Photos published: " + published.length);
  skipped.forEach((s) => log("Not published: " + s.file + " (" + s.reason + ")"));
  return { published: published, skipped: skipped };
}

function walk(dir, list) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, list);
    else if (entry.isFile()) list.push(full);
  }
  return list;
}

// Returns a list of problems. Empty means _site is safe to publish.
function check(options) {
  const out = options.out;
  const problems = [];
  if (!fs.existsSync(path.join(out, "index.html"))) return ["_site has no index.html. Run the build first."];
  // Every file is judged by what is in it, not by its name or where it sits.
  const named = /\.(jpe?g|jfif|jpe|png|webp)$/i;
  const readable = ["jpeg", "png", "webp"];
  for (const file of walk(out, [])) {
    const rel = path.relative(out, file).split(path.sep).join("/");
    const bytes = fs.readFileSync(file);
    const kind = G.pictureKind(bytes);
    if (!kind && !named.test(rel)) continue;
    if (kind && readable.indexOf(kind) === -1) {
      problems.push(rel + ": is a picture or video of a kind that cannot be checked for camera data");
      continue;
    }
    if (rel.startsWith("images/") && !G.isSizedCopy(rel)) problems.push(rel + ": an original photo was copied through untouched");
    const found = G.cameraData(bytes);
    if (found.length) problems.push(rel + ": carries " + found.join(", "));
  }
  // Every picture the gallery points at must be there.
  const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const start = page.indexOf(G.START);
  const end = page.indexOf(G.END);
  if (start === -1 || end === -1) problems.push("index.html: gallery markers are missing");
  else {
    const block = page.slice(start, end);
    const refs = block.match(/(?:src|data-full)="[^"]+"/g) || [];
    refs.forEach((ref) => {
      const target = ref.slice(ref.indexOf('"') + 1, -1).replace(/&amp;/g, "&");
      if (!fs.existsSync(path.join(out, target))) problems.push("index.html: points at " + target + ", which was not built");
    });
  }
  return problems;
}

function main() {
  const root = path.join(__dirname, "..");
  const out = path.join(root, "_site");
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (process.argv.includes("--check")) {
    const problems = check({ out: out });
    if (problems.length) {
      console.error("Not safe to publish:");
      problems.forEach((p) => console.error("  " + p));
      process.exit(1);
    }
    console.log("Checked _site: no picture carries camera data, no original was copied through.");
    return;
  }
  const result = build({ root: root, out: out, log: console.log });
  const summary = G.skippedSummary(result.skipped);
  if (summary && summaryFile) fs.appendFileSync(summaryFile, summary);
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(e.message || e);
    process.exit(1);
  }
}

module.exports = { build, check, findTool };
