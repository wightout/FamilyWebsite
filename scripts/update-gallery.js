"use strict";
// Rewrites the gallery block in the committed index.html from the files in images/, for a local preview.
// The published site does not use this: scripts/build-site.js builds its own copy of the page with sized photos.
//   npm run update-gallery

const fs = require("fs");
const path = require("path");
const G = require("./gallery-lib.js");

function run(root) {
  const imagesDir = path.join(root, "images");
  const pagePath = path.join(root, "index.html");
  if (!fs.existsSync(imagesDir)) throw new Error("Images folder not found.");
  let names = {};
  try {
    const stations = require(path.join(root, "js", "core.js")).STATIONS || {};
    Object.keys(stations).forEach((icao) => { names[icao] = stations[icao].name; });
  } catch (e) { names = {}; }

  const photos = fs.readdirSync(imagesDir).filter(G.isPhoto).map((file) => {
    const parsed = G.parsePhotoName(file);
    return { file: file, parsed: parsed, date: parsed.date };
  });
  const figures = G.sortPhotos(photos).map((photo) => {
    const caption = G.photoCaption(photo.parsed, null, names);
    return G.buildFigure({ src: "images/" + photo.file, title: caption.title, detail: caption.detail, alt: caption.alt });
  });
  fs.writeFileSync(pagePath, G.injectGallery(fs.readFileSync(pagePath, "utf8"), figures), "utf8");
  return figures.length;
}

if (require.main === module) {
  try {
    console.log("Gallery block rewritten: " + run(path.join(__dirname, "..")) + " photos.");
  } catch (e) {
    console.error(e.message || e);
    process.exit(1);
  }
}

module.exports = { run };
