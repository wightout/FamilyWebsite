# Velvet Runway: The Enriquez Family

Aviation-themed family website with live airport weather, a photo gallery, a flight logbook and family events.

## How it is built

- Plain HTML, CSS and JavaScript. No frameworks and no build step.
- `index.html` is the whole page. `styles.css` is the look.
- `js/core.js` holds the rules the page runs on: reading, timing, choosing and decoding weather reports, sorting events into upcoming and past, and building the calendar file. The page and the tests both use it.

## Where the weather comes from

The page does not depend on any scheduled job. Each visitor's browser asks for the weather when the page opens, and again every 5 minutes while the tab is in view:

1. METAR reports for Brackett (KPOC), Cable (KCCB), Riverside (KRAL) and Ontario (KONT) come from the Iowa Environmental Mesonet at Iowa State University.
2. For any airport with nothing current there, the National Weather Service (`api.weather.gov`) is the backup. The newer report wins.
3. The Ontario forecast (TAF) comes from the same two sources. None of the three home fields has a forecast of its own.

What the weather card shows:

- A report up to 90 minutes old is current. Older than that gets an OLD flag. Older than 24 hours is not shown.
- As of December 2026 Cable's weather station is not reporting, so Ontario (about 6 miles southeast) stands in and is labelled.
- Brackett only reports while its tower is open, so it shows OLD overnight.

A visitor's browser contacts those two weather hosts directly. No keys and no accounts. Sun times are worked out on the page from each field's position, with no request to anyone.

## Events

Events live in `data/events.json`. Write the date as `Saturday, Mar 22, 2026` (the weekday is optional). The page sorts them itself: an event moves to "Past events" the day after it happens, and when nothing is coming up the page says so. "Share the Calendar" downloads a calendar file (.ics) of the upcoming ones only.

## Running it on your computer

The page loads its data files over the network, so opening `index.html` straight from the disk does not work. Start a small web server in this folder:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Tests

```bash
npm test
```

Needs Node 18 or newer. Nothing to install.

## Photos

Put a photo in `images/` and push it to `main`. It shows up in the gallery by itself, a few minutes later.

- JPEG, PNG and WebP work. An iPhone HEIC photo does not: export it as JPEG first. A photo the site cannot use is left out and named in the run summary on GitHub. Everything else still publishes.
- Name the file to set its caption. `2026-03-14_KPOC_warbird-selfie.jpg` reads "Warbird Selfie" with "Mar 14, 2026 • Brackett Field" under it. The date and the field are optional: `warbird-selfie.jpg` works too.
- A name straight off the camera, such as `IMG_4821.jpg`, is captioned with the date the photo was taken.
- Newest photo first. Photos with no date go last, by name.
- The site never serves the file you pushed. It serves two smaller copies, turned upright, with everything the camera wrote into the file removed (location, date, phone model). The colour profile stays.
- The file you pushed is still in this public repo as it was. Strip location from a photo before you push it if that matters.

## Publishing

Every push to `main` builds a `_site` folder and publishes that to GitHub Pages (`.github/workflows/static.yml`). The folder holds the page, the stylesheet, `js/`, `data/`, `icons/` and the sized photos. Nothing else in the repo is served, but the repo itself is public, so anything committed here can be read on GitHub.

To build it on your computer (needs ImageMagick):

```bash
npm run build
npm run check
```

`npm run check` fails if any picture in `_site` still carries camera data, or if an original photo was copied through. The same check runs before every publish, and on every pull request without publishing.

## Automation

| Workflow | Runs | What it does |
|---|---|---|
| `static.yml` | On every push to `main` | Runs the tests, builds `_site`, checks it, publishes it |
| `static.yml` | On every pull request | Runs the tests, builds `_site` and checks it. Publishes nothing |

## License

MIT
