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

## Lunch runs

Airports with somewhere to eat live in `data/lunch-runs.json`. While that list is empty the "Lunch Runs" block does not show at all. Each entry looks like this:

```json
{
  "code": "KCNO",
  "name": "Chino Airport",
  "city": "Chino, CA",
  "lat": 33.9748,
  "lon": -117.6365,
  "link": "https://example.org/airport",
  "restaurants": [
    { "name": "Cafe name", "link": "https://example.org/cafe", "description": "One line about it." }
  ]
}
```

The page works out the distance and direction from Brackett from `lat` and `lon` (use the FAA airport record) and lists the nearest field first. Leave them out, or type something that is not a plain number, and the card still shows, without a distance. Links must start with `https://` or they are dropped. An airport with no name, or with no named place to eat, is left out.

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

## Publishing

Every push to `main` publishes the whole folder to GitHub Pages (`.github/workflows/static.yml`). Anything committed here is public.

## Automation

| Workflow | Runs | What it does |
|---|---|---|
| `static.yml` | On every push to `main` | Publishes the site |
| `update-gallery.yml` | When a file under `images/` changes | Sorts the gallery tiles by newest photo |

## License

MIT
