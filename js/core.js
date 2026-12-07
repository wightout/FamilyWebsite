/* Velvet Runway shared logic: weather, sun times, runway wind, lunch runs and events.
   Plain functions only: no page access and no network.
   In a browser this file defines one global, VRCore. Under Node it is a module (see tests/core.test.js). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.VRCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MIN = 60 * 1000;
  var HOUR = 60 * MIN;
  var DAY = 24 * HOUR;
  var CURRENT_MS = 90 * MIN;   // a METAR this old or newer is current
  var OLD_MS = DAY;            // past this it is not shown at all
  var NEAR_MS = 3 * DAY;       // a time group must land this close to its anchor
  var AHEAD_MS = 15 * MIN;     // a report stamped further ahead of the clock than this is not believed

  var SOURCES = {
    iem: "Iowa State Mesonet",
    nws: "National Weather Service"
  };

  // Ontario is not on the airport menu. It stands in for Cable and supplies the forecast.
  // Position, elevation and runway headings are from each field's FAA airport record (effective 26 November 2026).
  // trueDeg is the TRUE heading of the first end in "ends", typed in from the record. It is never worked out
  // from the runway number, which is magnetic and rounded. METAR wind is true, so the two can be compared.
  // Brackett's two runways are parallel, so they share one entry.
  var STATIONS = {
    KPOC: { icao: "KPOC", iem: "POC", name: "Brackett Field", short: "Brackett",
            lat: 34.0917, lon: -117.7818, elevationFt: 1014,
            runways: [{ ends: ["8L and 8R", "26L and 26R"], trueDeg: 93 }] },
    KCCB: { icao: "KCCB", iem: "CCB", name: "Cable Airport", short: "Cable",
            lat: 34.1116, lon: -117.6874, elevationFt: 1444,
            runways: [{ ends: ["6", "24"], trueDeg: 69 }],
            standIn: { icao: "KONT", name: "Ontario Airport", miles: 6, direction: "southeast" } },
    KRAL: { icao: "KRAL", iem: "RAL", name: "Riverside Municipal", short: "Riverside",
            lat: 33.9519, lon: -117.4451, elevationFt: 819,
            runways: [{ ends: ["9", "27"], trueDeg: 103 }, { ends: ["16", "34"], trueDeg: 179 }] },
    KONT: { icao: "KONT", iem: "ONT", name: "Ontario Airport", short: "Ontario" }
  };
  var STATION_ORDER = ["KPOC", "KCCB", "KRAL", "KONT"];
  var HOME_FIELDS = ["KPOC", "KCCB", "KRAL"]; // the airport menu, in order
  var TAF_STATION = "KONT";

  var IEM = "https://mesonet.agron.iastate.edu";
  var NWS = "https://api.weather.gov";
  // Iowa State rejects query names it does not know, so nothing extra is ever added to these.
  var URLS = {
    iemCurrents: function () {
      return IEM + "/api/1/currents.json?network=CA_ASOS" +
        STATION_ORDER.map(function (k) { return "&station=" + STATIONS[k].iem; }).join("");
    },
    nwsObservations: function (icao) { return NWS + "/stations/" + encodeURIComponent(icao) + "/observations?limit=30"; },
    iemTafList: function (icao) { return IEM + "/api/1/nws/taf.json?station=" + encodeURIComponent(icao); },
    iemProductText: function (productId) { return IEM + "/api/1/nwstext/" + encodeURIComponent(productId); },
    nwsTafList: function (icao) { return NWS + "/products/types/TAF/locations/" + encodeURIComponent(String(icao).replace(/^K/, "")); },
    nwsProduct: function (id) { return NWS + "/products/" + encodeURIComponent(id); }
  };

  function isNum(v) { return typeof v === "number" && isFinite(v); }

  /* ---------- text and time ---------- */

  function normalizeRaw(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/\s+/g, " ").trim().replace(/^(METAR|SPECI)\s+/, "").replace(/\s*=$/, "");
  }

  // The instant nearest the anchor that has this day of month, hour and minute.
  // Looks in the anchor's month and the months either side. Null if none lands within 3 days.
  function nearestInstant(day, hour, minute, anchorMs) {
    if (!isNum(anchorMs)) return null;
    if (day < 1 || day > 31 || hour > 24 || minute > 59) return null;
    var a = new Date(anchorMs);
    var best = null;
    for (var step = -1; step <= 1; step++) {
      var first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + step, 1));
      var y = first.getUTCFullYear();
      var m = first.getUTCMonth();
      if (new Date(Date.UTC(y, m, day)).getUTCMonth() !== m) continue; // no such day in that month
      var t = Date.UTC(y, m, day, hour, minute);
      if (best === null || Math.abs(t - anchorMs) < Math.abs(best - anchorMs)) best = t;
    }
    if (best === null || Math.abs(best - anchorMs) > NEAR_MS) return null;
    return best;
  }

  function resolveReportTime(raw, anchorMs) {
    var m = /(?:^|\s)(\d{2})(\d{2})(\d{2})Z(?=\s|$)/.exec(normalizeRaw(raw));
    if (!m) return null;
    var hour = Number(m[2]);
    if (hour > 23) return null;
    return nearestInstant(Number(m[1]), hour, Number(m[3]), anchorMs);
  }

  // A report is timed by the older of what its text says and what the source stamped on it.
  function reportTime(raw, recordTime) {
    // A stamp with no time zone on it would be read in the visitor's own zone, so it is not trusted.
    var zoned = typeof recordTime === "string" && /(Z|[+-]\d{2}:?\d{2})$/.test(recordTime.trim());
    var recordMs = zoned ? Date.parse(recordTime) : NaN;
    if (!isNum(recordMs)) return null;
    var textMs = resolveReportTime(raw, recordMs);
    if (textMs === null) return null;
    return Math.min(textMs, recordMs);
  }

  function tafValidUntil(tafText, anchorMs) {
    var m = /(?:^|\s)(\d{2})(\d{2})\/(\d{2})(\d{2})(?=\s|$)/.exec(typeof tafText === "string" ? tafText : "");
    if (!m) return null;
    return nearestInstant(Number(m[3]), Number(m[4]), 0, anchorMs); // hour 24 rolls to 00Z next day
  }

  /* ---------- METAR decode ---------- */

  var SKY_LABELS = { FEW: "Few", SCT: "Scattered", BKN: "Broken", OVC: "Overcast", VV: "Vertical visibility" };
  var WX_CODES = {
    MI: "Shallow", PR: "Partial", BC: "Patches of", DR: "Drifting", BL: "Blowing", SH: "Showers", TS: "Thunderstorm", FZ: "Freezing",
    DZ: "Drizzle", RA: "Rain", SN: "Snow", SG: "Snow Grains", IC: "Ice Crystals", PL: "Ice Pellets", GR: "Hail", GS: "Small Hail", UP: "Unknown Precipitation",
    BR: "Mist", FG: "Fog", FU: "Smoke", VA: "Volcanic Ash", DU: "Dust", SA: "Sand", HZ: "Haze", PY: "Spray",
    PO: "Dust Whirls", SQ: "Squalls", FC: "Funnel Cloud", SS: "Sandstorm", DS: "Dust Storm"
  };
  var WX_RE = /^([+-]?)(VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?(DZ|RA|SN|SG|IC|PL|GR|GS|UP)?(BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)?$/;

  function feet(n) { return n.toLocaleString("en-US") + " ft"; }
  function degF(c) { return Math.round(c * 9 / 5 + 32); }

  function flightCategory(visSm, ceilingFt, skyKnown) {
    if (!isNum(visSm) || !skyKnown) return null;
    var ceil = isNum(ceilingFt) ? ceilingFt : Infinity;
    if (visSm < 1 || ceil < 500) return "LIFR";
    if (visSm < 3 || ceil < 1000) return "IFR";
    if (visSm <= 5 || ceil <= 3000) return "MVFR";
    return "VFR";
  }

  function decodeMetar(raw) {
    var text = normalizeRaw(raw);
    if (!text) return null;
    var parts = text.split(" ");
    var rmk = parts.indexOf("RMK");
    if (rmk !== -1) parts = parts.slice(0, rmk);
    // Start after the time group so the airport name can never be read as weather.
    var start = 0;
    for (var i = 0; i < parts.length; i++) {
      if (/^\d{6}Z$/.test(parts[i])) { start = i + 1; break; }
    }

    var d = { visibilitySm: null, ceilingFt: null, category: null };
    var found = 0;
    var skyKnown = false;
    var wx = [];

    for (var j = start; j < parts.length; j++) {
      var p = parts[j];
      var m;

      m = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$/.exec(p);
      if (m) {
        d.windDirDeg = m[1] === "VRB" ? null : Number(m[1]);
        d.windKt = Number(m[2]);
        d.gustKt = m[3] ? Number(m[3]) : null;
        if (d.windKt === 0 && !d.gustKt) d.wind = "Calm";
        else d.wind = (m[1] === "VRB" ? "Variable" : m[1] + "°") + " at " + d.windKt + " kt" + (d.gustKt ? " gusting " + d.gustKt + " kt" : "");
        found++;
        continue;
      }

      // Visibility: 10SM, 1/4SM, M1/4SM, P6SM, or two tokens such as "1 1/2SM".
      if (/^\d$/.test(p) && /^\d\/\d{1,2}SM$/.test(parts[j + 1] || "")) {
        var frac = /^(\d)\/(\d{1,2})SM$/.exec(parts[j + 1]);
        if (Number(frac[2]) > 0) {
          d.visibilitySm = Number(p) + Number(frac[1]) / Number(frac[2]);
          d.visibility = p + " " + frac[1] + "/" + frac[2] + " SM";
          found++;
        }
        j++;
        continue;
      }
      m = /^([MP])?(\d{1,3})(?:\/(\d{1,2}))?SM$/.exec(p);
      if (m) {
        if (m[3] && Number(m[3]) === 0) continue;
        var amount = m[3] ? m[2] + "/" + m[3] : String(Number(m[2]));
        d.visibilitySm = m[3] ? Number(m[2]) / Number(m[3]) : Number(m[2]);
        d.visibility = (m[1] === "M" ? "Less than " : m[1] === "P" ? "More than " : "") + amount + " SM";
        found++;
        continue;
      }

      if (/^(CLR|SKC|NSC|NCD)$/.test(p)) {
        d.clouds = ["Clear"];
        skyKnown = true;
        found++;
        continue;
      }
      m = /^(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?$/.exec(p);
      if (m) {
        var ft = Number(m[2]) * 100;
        if (!d.clouds || d.clouds[0] === "Clear") d.clouds = [];
        d.clouds.push(SKY_LABELS[m[1]] + (m[1] === "VV" ? " " : " at ") + feet(ft) +
          (m[3] === "CB" ? " (cumulonimbus)" : m[3] === "TCU" ? " (towering cumulus)" : ""));
        if ((m[1] === "BKN" || m[1] === "OVC" || m[1] === "VV") && (d.ceilingFt === null || ft < d.ceilingFt)) {
          d.ceilingFt = ft;
          d.ceiling = feet(ft);
        }
        skyKnown = true;
        found++;
        continue;
      }

      m = /^(M?\d{2})\/(M?\d{2})?$/.exec(p);
      if (m) {
        d.tempC = Number(m[1].replace("M", "-"));
        d.temp = d.tempC + "°C (" + degF(d.tempC) + "°F)";
        if (m[2]) {
          d.dewpointC = Number(m[2].replace("M", "-"));
          d.dewpoint = d.dewpointC + "°C (" + degF(d.dewpointC) + "°F)";
        }
        found++;
        continue;
      }

      m = /^A(\d{4})$/.exec(p);
      if (m) {
        d.altimeterInHg = Number(m[1]) / 100;
        d.altimeter = d.altimeterInHg.toFixed(2) + " inHg";
        found++;
        continue;
      }

      m = WX_RE.exec(p);
      if (m && (m[3] || m[4] || m[5])) {
        if (p === "+FC") {
          wx.push("Tornado or Waterspout"); // what a heavy funnel cloud means in a METAR
        } else {
          var words = [m[3], m[4], m[5]].filter(Boolean).map(function (c) { return WX_CODES[c] || c; });
          wx.push((m[1] === "+" ? "Heavy " : m[1] === "-" ? "Light " : "") + words.join(" ") + (m[2] ? " nearby" : ""));
        }
        found++;
      }
    }

    if (!found) return null;
    if (wx.length) d.weather = wx.join(", ");
    d.category = flightCategory(d.visibilitySm, d.ceilingFt, skyKnown);
    return d;
  }

  /* ---------- picking a report out of each source's reply ---------- */

  function pickIem(body, iemId) {
    if (!body || !Array.isArray(body.data)) return null;
    for (var i = 0; i < body.data.length; i++) {
      var row = body.data[i];
      if (row && row.station === iemId && typeof row.raw === "string" && normalizeRaw(row.raw)) {
        return { raw: normalizeRaw(row.raw), recordTime: row.utc_valid };
      }
    }
    return null;
  }

  function pickNws(body) {
    if (!body || !Array.isArray(body.features)) return null;
    // Many entries carry no raw text. Of those that do, take the newest, whatever order the list is in.
    var best = null;
    var bestMs = -Infinity;
    for (var i = 0; i < body.features.length; i++) {
      var p = body.features[i] && body.features[i].properties;
      if (p && typeof p.rawMessage === "string" && normalizeRaw(p.rawMessage)) {
        var t = Date.parse(p.timestamp);
        if (!isNum(t)) t = -Infinity;
        if (!best || t > bestMs) {
          best = { raw: normalizeRaw(p.rawMessage), recordTime: p.timestamp };
          bestMs = t;
        }
      }
    }
    return best;
  }

  function toReport(picked, source) {
    if (!picked) return null;
    return { raw: picked.raw, timeMs: reportTime(picked.raw, picked.recordTime), source: source };
  }

  // A reply is either failed ({ok:false}) or answered ({ok:true,...}), and an answer may be empty.
  // The page passes the parsed body, or null when the request or the parsing failed.
  function normalizeIem(body) {
    if (!body || typeof body !== "object" || !Array.isArray(body.data)) return { ok: false };
    var reports = {};
    STATION_ORDER.forEach(function (icao) {
      reports[icao] = toReport(pickIem(body, STATIONS[icao].iem), "iem");
    });
    return { ok: true, reports: reports };
  }

  function normalizeNws(body) {
    if (!body || typeof body !== "object" || !Array.isArray(body.features)) return { ok: false };
    return { ok: true, report: toReport(pickNws(body), "nws") };
  }

  /* ---------- forecast (TAF) ---------- */

  function extractTaf(productText, icao) {
    if (typeof productText !== "string" || !icao) return null;
    var lines = productText.replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").split("\n");
    var stationLine = new RegExp("^\\s*(?:(TAF(?:\\s+(?:AMD|COR))?)\\s+)?" + icao + "\\s+\\d{6}Z(?=\\s|=|$)");
    var at = -1;
    var head = null;
    for (var i = 0; i < lines.length; i++) {
      var hit = stationLine.exec(lines[i]);
      if (hit) { at = i; head = hit[1] || null; break; }
    }
    if (at === -1) return null;
    if (!head) {
      head = "TAF";
      for (var k = at - 1; k >= 0; k--) {
        var prev = lines[k].trim();
        if (!prev) continue;
        if (/^TAF(\s+(AMD|COR))?$/.test(prev)) head = prev.replace(/\s+/g, " ");
        break;
      }
    }
    var out = [];
    for (var n = at; n < lines.length; n++) {
      var line = lines[n].trim();
      var last = line.indexOf("=") !== -1;
      if (last) line = line.slice(0, line.indexOf("=")).trim();
      if (n === at) {
        out.push(head + " " + line.replace(/^TAF(\s+(AMD|COR))?\s+/, "").replace(/\s+/g, " "));
      } else {
        if (!line && !last) break;
        if (/^TAF(\s|$)/.test(line) || /^[A-Z][A-Z0-9]{3}\s+\d{6}Z/.test(line)) break;
        if (line) {
          line = line.replace(/\s+/g, " ");
          if (/^(FM\d{6}|TEMPO|BECMG|PROB\d{2})(\s|$)/.test(line)) out.push("  " + line);
          else out[out.length - 1] += " " + line;
        }
      }
      if (last) break;
    }
    return out.join("\n");
  }

  function tafFromProduct(productText, icao, anchorMs, source) {
    var text = extractTaf(productText, icao);
    if (!text) return { ok: false };
    return {
      ok: true,
      text: text,
      issueMs: resolveReportTime(text.split("\n")[0], anchorMs),
      validUntilMs: tafValidUntil(text, anchorMs),
      source: source
    };
  }

  // Iowa State lists one row per forecast group, and every row carries its product id.
  // The id leads with the minute the product was sent, which is what tells an amendment from the original.
  function newestIemTafProduct(body) {
    if (!body || !Array.isArray(body.data)) return null;
    var best = null;
    body.data.forEach(function (row) {
      var id = row && row.product_id;
      var m = typeof id === "string" ? /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})-[A-Z0-9]{4}-[A-Z0-9]{6}-[A-Z0-9]{3,10}(?:-[A-Z]{3})?$/.exec(id) : null;
      if (!m) return;
      var sent = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
      var issue = Date.parse(row.utc_taf_issue);
      if (!isNum(issue)) issue = -Infinity;
      if (!best || sent > best.issueMs || (sent === best.issueMs && issue > best.tie)) {
        best = { productId: id, issueMs: sent, tie: issue };
      }
    });
    return best ? { productId: best.productId, issueMs: best.issueMs } : null;
  }

  function newestNwsTafProduct(body) {
    var list = body && body["@graph"];
    if (!Array.isArray(list)) return null;
    var best = null;
    list.forEach(function (row) {
      var id = row && row.id;
      if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return;
      var t = Date.parse(row.issuanceTime);
      if (!isNum(t)) return;
      if (!best || t > best.issueMs) best = { id: id, issueMs: t };
    });
    return best;
  }

  /* ---------- choosing and ageing ---------- */

  function newest(candidates) {
    var best = null;
    (candidates || []).forEach(function (c) {
      if (!c) return;
      if (!best) { best = c; return; }
      var ct = isNum(c.timeMs) ? c.timeMs : -Infinity;
      var bt = isNum(best.timeMs) ? best.timeMs : -Infinity;
      if (ct > bt) best = c;
    });
    return best;
  }

  function formatAge(ms) {
    if (!isNum(ms)) return "";
    var mins = Math.floor(Math.max(0, ms) / MIN);
    if (mins < 1) return "<1m";
    var hours = Math.floor(mins / 60);
    if (hours >= 48) return Math.floor(hours / 24) + "d";
    var rest = mins % 60;
    if (hours > 0) return rest ? hours + "h " + rest + "m" : hours + "h";
    return rest + "m";
  }

  function metarAgeClass(ageMs) {
    if (!isNum(ageMs) || ageMs < -AHEAD_MS) return "none";
    if (ageMs <= CURRENT_MS) return "current";
    if (ageMs <= OLD_MS) return "old";
    return "none";
  }

  function tafAgeClass(validUntilMs, nowMs) {
    return isNum(validUntilMs) && isNum(nowMs) && nowMs < validUntilMs ? "current" : "expired";
  }

  function reportClass(report, nowMs) {
    if (!report || !isNum(report.timeMs)) return "none";
    return metarAgeClass(nowMs - report.timeMs);
  }

  function stationsNeedingNws(iem, nowMs) {
    return STATION_ORDER.filter(function (icao) {
      if (!iem || !iem.ok || !iem.reports) return true;
      return reportClass(iem.reports[icao], nowMs) !== "current";
    });
  }

  /* ---------- what the weather card should show ---------- */

  function bestReport(icao, iem, nws) {
    var a = iem && iem.ok && iem.reports ? iem.reports[icao] : null;
    var n = nws && nws[icao];
    return newest([a, n && n.ok ? n.report : null]);
  }

  function answered(icao, iem, nws) {
    return !!((iem && iem.ok) || (nws && nws[icao] && nws[icao].ok));
  }

  function blankView(state, message) {
    return {
      state: state, status: "error", flag: "NO DATA", message: message,
      raw: null, timeMs: null, ageMs: null, lastTimeMs: null, source: null, sourceName: null,
      decoded: null, chipAllowed: false, strip: "hidden", stripLabel: null, standIn: null
    };
  }

  function shownView(report, cls, nowMs) {
    var current = cls === "current";
    return {
      state: current ? "current" : "old",
      status: current ? "ok" : "stale",
      flag: current ? "" : "OLD",
      message: current ? null : "old",
      raw: report.raw, timeMs: report.timeMs, ageMs: nowMs - report.timeMs, lastTimeMs: null,
      source: report.source, sourceName: SOURCES[report.source] || null,
      decoded: decodeMetar(report.raw),
      chipAllowed: current, strip: current ? "shown" : "dimmed", stripLabel: null, standIn: null
    };
  }

  function ownView(icao, iem, nws, nowMs) {
    var report = bestReport(icao, iem, nws);
    var cls = reportClass(report, nowMs);
    if (cls !== "none") return shownView(report, cls, nowMs);
    if (report) {
      var v = blankView("none", isNum(report.timeMs) ? "none-last" : "none-unreadable");
      v.lastTimeMs = isNum(report.timeMs) ? report.timeMs : null;
      return v;
    }
    if (answered(icao, iem, nws)) return blankView("none", "none-empty");
    return blankView("unavailable", "unavailable");
  }

  // input: { station, iem, nws, now }
  //   iem: normalizeIem() result, or nothing if never asked
  //   nws: { KPOC: normalizeNws() result, ... }, with no entry for an airport that was not asked
  function cardView(input) {
    var icao = input && input.station;
    var station = STATIONS[icao];
    var nowMs = input && input.now;
    if (!station) return blankView("unavailable", "unavailable");
    var iem = input.iem;
    var nws = input.nws;
    var own = ownView(icao, iem, nws, nowMs);
    if (!station.standIn || own.state === "current") return own;

    var other = station.standIn.icao;
    var report = bestReport(other, iem, nws);
    var cls = reportClass(report, nowMs);
    // The stand-in is used when it is current, or when it is at least newer than an old report of the field's own.
    if (cls === "current" || (cls === "old" && !(own.state === "old" && own.timeMs >= report.timeMs))) {
      var v = shownView(report, cls, nowMs);
      v.state = "standin";
      v.message = "standin";
      v.chipAllowed = false;
      v.stripLabel = station.standIn.name.split(" ")[0];
      v.standIn = station.standIn;
      return v;
    }
    if (own.state === "old") return own; // better an old report of its own than nothing
    // Only say the field's own station is not reporting if some source actually answered for it.
    if (!answered(icao, iem, nws)) return blankView("unavailable", "unavailable");
    return blankView("standin-unavailable", "standin-unavailable");
  }

  // input: { taf, now } where taf is a tafFromProduct() result, or nothing if both sources failed
  function tafView(input) {
    var taf = input && input.taf;
    var base = { text: null, issueMs: null, validUntilMs: null, source: null, sourceName: null };
    if (!taf || !taf.ok) {
      return Object.assign(base, { state: "taf-unavailable", status: "error", flag: "NO DATA", message: "taf-unavailable" });
    }
    base.issueMs = isNum(taf.issueMs) ? taf.issueMs : null;
    base.validUntilMs = isNum(taf.validUntilMs) ? taf.validUntilMs : null;
    base.source = taf.source;
    base.sourceName = SOURCES[taf.source] || null;
    if (tafAgeClass(taf.validUntilMs, input.now) !== "current") {
      return Object.assign(base, { state: "taf-expired", status: "error", flag: "EXPIRED", message: "taf-expired" });
    }
    return Object.assign(base, { state: "taf-current", status: "ok", flag: "", message: null, text: taf.text });
  }

  /* ---------- sun times ---------- */

  var RAD = Math.PI / 180;
  var SUN_EDGE_DEG = 90.833;   // sunrise and sunset: the sun's top edge on the horizon, allowing for refraction
  var CIVIL_DEG = 96;          // civil dawn and dusk: the sun 6 degrees below the horizon
  var NO_SUN = { dawnMs: null, sunriseMs: null, sunsetMs: null, duskMs: null };

  // NOAA's solar position equations: the sun's declination (radians) and the equation of time (minutes).
  function solar(ms) {
    var t = (ms / DAY + 2440587.5 - 2451545) / 36525; // Julian centuries since 2000
    var l0 = 280.46646 + t * (36000.76983 + t * 0.0003032);
    var m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    var e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    var c = Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
            Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) +
            Math.sin(3 * m * RAD) * 0.000289;
    var omega = 125.04 - 1934.136 * t;
    var apparent = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD);
    var tilt = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 +
               0.00256 * Math.cos(omega * RAD);
    var y = Math.tan(tilt * RAD / 2);
    y *= y;
    return {
      decl: Math.asin(Math.sin(tilt * RAD) * Math.sin(apparent * RAD)),
      eot: 4 / RAD * (y * Math.sin(2 * l0 * RAD) - 2 * e * Math.sin(m * RAD) +
           4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) -
           0.5 * y * y * Math.sin(4 * l0 * RAD) - 1.25 * e * e * Math.sin(2 * m * RAD))
    };
  }

  // The moment the sun crosses one angle. side is -1 for the morning, 1 for the evening.
  function sunCrossing(lat, lon, dayStartMs, zenithDeg, side) {
    var at = dayStartMs + (720 - 4 * lon) * MIN; // mean solar noon is the first guess
    for (var pass = 0; pass < 2; pass++) {       // the second pass works the sun out at the crossing itself
      var s = solar(at);
      var cosH = Math.cos(zenithDeg * RAD) / (Math.cos(lat * RAD) * Math.cos(s.decl)) -
                 Math.tan(lat * RAD) * Math.tan(s.decl);
      if (!(cosH >= -1 && cosH <= 1)) return null; // the sun never reaches this angle today
      at = dayStartMs + (720 - 4 * lon - s.eot + side * 4 * Math.acos(cosH) / RAD) * MIN;
    }
    return Math.round(at);
  }

  // Dawn, sunrise, sunset and dusk for the day at the field that contains atMs.
  // The day is the field's own (four minutes of clock per degree of longitude), never the UTC date
  // and never the reader's time zone, so the afternoon at Brackett is not read as tomorrow.
  function sunTimes(lat, lon, atMs) {
    if (!isNum(lat) || !isNum(lon) || !isNum(atMs) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return Object.assign({}, NO_SUN);
    }
    var dayStartMs = Math.floor((atMs + lon * 4 * MIN) / DAY) * DAY;
    return {
      dawnMs: sunCrossing(lat, lon, dayStartMs, CIVIL_DEG, -1),
      sunriseMs: sunCrossing(lat, lon, dayStartMs, SUN_EDGE_DEG, -1),
      sunsetMs: sunCrossing(lat, lon, dayStartMs, SUN_EDGE_DEG, 1),
      duskMs: sunCrossing(lat, lon, dayStartMs, CIVIL_DEG, 1)
    };
  }

  // The times worth showing: today's while any light is left, tomorrow's once it is dark.
  function sunTimesAhead(lat, lon, nowMs) {
    var today = sunTimes(lat, lon, nowMs);
    var lastLight = today.duskMs !== null ? today.duskMs : today.sunsetMs;
    return lastLight !== null && nowMs >= lastLight ? sunTimes(lat, lon, nowMs + DAY) : today;
  }

  // What the sky is doing now and when it changes next. null where the sun does not rise or set.
  function daylight(lat, lon, nowMs) {
    var t = sunTimes(lat, lon, nowMs);
    if (t.sunriseMs === null || t.sunsetMs === null) return null;
    if (nowMs < t.sunriseMs) return { phase: "night", untilMs: t.sunriseMs };
    if (nowMs < t.sunsetMs) return { phase: "day", untilMs: t.sunsetMs };
    if (t.duskMs !== null && nowMs < t.duskMs) return { phase: "dusk", untilMs: t.duskMs };
    var next = sunTimes(lat, lon, nowMs + DAY).sunriseMs;
    return next === null ? null : { phase: "night", untilMs: next };
  }

  function countdown(ms) {
    if (!isNum(ms)) return "";
    var mins = Math.floor(ms / MIN);
    if (mins < 1) return "under 1m";
    var hours = Math.floor(mins / 60);
    var rest = mins % 60;
    if (hours && rest) return hours + "h " + rest + "m";
    return hours ? hours + "h" : rest + "m";
  }

  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  // The same span spelled out, for screen readers.
  function countdownWords(ms) {
    if (!isNum(ms)) return "";
    var mins = Math.floor(ms / MIN);
    if (mins < 1) return "less than a minute";
    var hours = Math.floor(mins / 60);
    var rest = mins % 60;
    if (hours && rest) return plural(hours, "hour") + " " + plural(rest, "minute");
    return hours ? plural(hours, "hour") : plural(rest, "minute");
  }

  var DAYLIGHT_WORDS = { day: "Sunset", dusk: "Dark", night: "Sunrise" };

  function daylightText(lat, lon, nowMs) {
    var d = daylight(lat, lon, nowMs);
    if (!d) return null;
    var what = DAYLIGHT_WORDS[d.phase];
    var left = d.untilMs - nowMs;
    return { text: what + " in " + countdown(left), words: what.toLowerCase() + " in " + countdownWords(left) };
  }

  /* ---------- the three-field strip ---------- */

  function windBrief(decoded) {
    if (!decoded || !isNum(decoded.windKt)) return null;
    var gust = isNum(decoded.gustKt) && decoded.gustKt > 0 ? decoded.gustKt : null;
    if (decoded.windKt === 0 && !gust) return { text: "Calm", words: "wind calm" };
    var from = isNum(decoded.windDirDeg) ? ("00" + decoded.windDirDeg).slice(-3) : null;
    return {
      text: (from || "Variable") + " at " + decoded.windKt + " kt" + (gust ? ", gusts " + gust : ""),
      words: "wind " + (from || "variable") + " at " + decoded.windKt + " knots" + (gust ? " gusting " + gust : "")
    };
  }

  // input: { station, iem, nws, now, pending } as for cardView; pending is true while that field's first answer is awaited.
  // The strip is a summary of the card, so it is built from the same view and can never disagree with it.
  function glanceTile(input) {
    var station = input && STATIONS[input.station];
    if (!station || HOME_FIELDS.indexOf(station.icao) === -1) return null;
    var view = cardView(input);
    var state = "none";
    var chip = null;
    var line = "No report";
    var said = "no report";

    if (input.pending && !view.raw) {
      state = "loading"; line = "Checking"; said = "checking";
    } else if (view.state === "current") {
      state = "current"; line = null;
      chip = (view.chipAllowed && view.decoded && view.decoded.category) || null;
      said = chip;
    } else if (view.state === "old") {
      state = "old";
      line = "Old report, " + formatAge(view.ageMs);
      said = "old report " + countdownWords(view.ageMs);
    } else if (view.state === "standin") {
      state = "standin";
      line = "Showing " + view.stripLabel;
      said = "showing " + view.stripLabel;
      if (view.status === "stale") {
        line += ", old report " + formatAge(view.ageMs);
        said += ", old report " + countdownWords(view.ageMs);
      }
    } else if (view.state === "unavailable") {
      state = "unavailable"; line = "Weather unavailable"; said = "weather unavailable";
    }

    var wind = state === "current" || state === "old" || state === "standin" ? windBrief(view.decoded) : null;
    var sun = daylightText(station.lat, station.lon, input.now);
    return {
      icao: station.icao, short: station.short, state: state, chip: chip, line: line,
      wind: wind ? wind.text : null,
      daylightText: sun ? sun.text : null,
      label: [station.short, said, wind && wind.words, sun && sun.words].filter(Boolean).join(", ")
    };
  }

  // input: { iem, nws, now, pending } where pending is { KPOC: true, ... }
  function glanceTiles(input) {
    input = input || {};
    return HOME_FIELDS.map(function (icao) {
      return glanceTile({ station: icao, iem: input.iem, nws: input.nws, now: input.now,
                          pending: !!(input.pending && input.pending[icao]) });
    });
  }

  /* ---------- runway wind and density altitude ---------- */

  // Wind against one runway, for whichever end gives a headwind (endIndex 0 is the end trueDeg belongs to).
  // Wind direction and runway heading must both be true. Whole knots.
  function windComponents(windDirDeg, windKt, runwayTrueDeg) {
    if (!isNum(windDirDeg) || !isNum(windKt) || !isNum(runwayTrueDeg)) return null;
    var off = ((windDirDeg - runwayTrueDeg) % 360 + 540) % 360 - 180; // -180 to 180; above zero the wind is from the right
    var endIndex = 0;
    if (Math.abs(off) > 90) {
      endIndex = 1;
      off += off > 0 ? -180 : 180;
    }
    var crossKt = Math.round(windKt * Math.abs(Math.sin(off * RAD)));
    return {
      endIndex: endIndex,
      headKt: Math.round(windKt * Math.cos(off * RAD)) || 0,
      crossKt: crossKt,
      side: crossKt > 0 ? (off > 0 ? "right" : "left") : null
    };
  }

  // One sentence per runway. decoded is a decodeMetar() result; runways is STATIONS[icao].runways.
  function runwayWindLines(decoded, runways) {
    if (!decoded || !isNum(decoded.windKt) || !Array.isArray(runways) || !runways.length) return [];
    var gust = isNum(decoded.gustKt) && decoded.gustKt > 0 ? decoded.gustKt : null;
    if (decoded.windKt === 0 && !gust) return ["Calm wind. No crosswind."];
    if (!isNum(decoded.windDirDeg)) return ["Variable wind. Up to " + (gust || decoded.windKt) + " kt from any side."];
    return runways.map(function (runway) {
      var steady = windComponents(decoded.windDirDeg, decoded.windKt, runway.trueDeg);
      var peak = gust ? windComponents(decoded.windDirDeg, gust, runway.trueDeg) : null;
      var end = runway.ends[steady.endIndex];
      var text = (end.indexOf(" and ") === -1 ? "Runway " : "Runways ") + end +
        ": headwind " + steady.headKt + " kt" + (peak ? " (gusting " + peak.headKt + ")" : "");
      var side = steady.side || (peak && peak.side);
      if (!side) return text + ", no crosswind";
      // A steady wind down the runway with a gust that is not: say the gust figure alone, without a zero.
      if (!steady.crossKt) return text + ", crosswind gusting " + peak.crossKt + " kt from the " + side;
      return text + ", crosswind " + steady.crossKt + " kt" + (peak ? " (gusting " + peak.crossKt + ")" : "") +
        " from the " + side;
    });
  }

  // Rule-of-thumb density altitude to the nearest 100 ft: pressure altitude, plus 120 ft per degree C above standard.
  function densityAltitude(elevationFt, altimeterInHg, tempC) {
    if (!isNum(elevationFt) || !isNum(altimeterInHg) || !isNum(tempC)) return null;
    var pressureAlt = elevationFt + (29.92 - altimeterInHg) * 1000;
    var standardC = 15 - 1.98 * pressureAlt / 1000;
    return Math.round((pressureAlt + 120 * (tempC - standardC)) / 100) * 100 || 0;
  }

  function withCommas(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  function zuluClock(ms) {
    var d = new Date(ms);
    return pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + "Z";
  }

  // The lines under the decoded report. input is the same as for cardView.
  // Numbers come only from the field's own current report: never from a stand-in, never from an old one.
  function runwayNotes(input) {
    var station = input && STATIONS[input.station];
    if (!station || !station.runways) return null;
    var view = cardView(input);
    if (view.state === "standin") {
      return { state: "withheld", message: "Runway wind and density altitude are not worked out from " + view.stripLabel + "'s report." };
    }
    if (view.state === "old") {
      return { state: "withheld", message: "Runway wind and density altitude need a current report." };
    }
    if (view.state !== "current" || !view.decoded) return null;
    var lines = runwayWindLines(view.decoded, station.runways);
    var feetUp = densityAltitude(station.elevationFt, view.decoded.altimeterInHg, view.decoded.tempC);
    if (!lines.length && feetUp === null) return null;
    var byRunway = lines.length > 0 && lines[0].indexOf("Runway") === 0;
    return {
      state: "shown",
      lines: lines,
      density: feetUp === null ? null : "Density altitude about " + withCommas(feetUp) + " ft",
      basis: "Worked out from the " + zuluClock(view.timeMs) + " report." + (byRunway ? " Wind direction is true, not magnetic." : ""),
      caution: "Planning aid. Check official sources before flight."
    };
  }

  /* ---------- lunch runs ---------- */

  var EARTH_NM = 3440.065;     // mean radius of the earth in nautical miles
  var COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  var NAME_MAX = 80;
  var CITY_MAX = 60;
  var NOTE_MAX = 200;
  var LINK_MAX = 300;

  function isLatLon(lat, lon) {
    return isNum(lat) && isNum(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }

  // One of eight compass words for a bearing in degrees. Each word covers 45 degrees centred on its point.
  function compassWord(deg) {
    if (!isNum(deg)) return "";
    return COMPASS[Math.floor((((deg % 360) + 360) % 360 + 22.5) / 45) % 8];
  }

  // Great-circle distance in nautical miles and the direction to set out in, from one point to another.
  function distanceBearing(fromLat, fromLon, toLat, toLon) {
    if (!isLatLon(fromLat, fromLon) || !isLatLon(toLat, toLon)) return null;
    var lat1 = fromLat * RAD;
    var lat2 = toLat * RAD;
    var dLat = lat2 - lat1;
    var dLon = (toLon - fromLon) * RAD;
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(lat1) * Math.cos(lat2) * Math.pow(Math.sin(dLon / 2), 2);
    var nm = 2 * EARTH_NM * Math.asin(Math.min(1, Math.sqrt(h)));
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    var bearingDeg = nm === 0 ? 0 : (Math.atan2(y, x) / RAD + 360) % 360;
    return { nm: nm, bearingDeg: bearingDeg, compass: compassWord(bearingDeg) };
  }

  // A link is shown only if it is a plain https address on a real host. Anything else gives null.
  function httpsLink(value) {
    if (typeof value !== "string") return null;
    var text = value.trim();
    if (!text || text.length > LINK_MAX || !/^https:\/\//i.test(text)) return null;
    var url;
    try { url = new URL(text); } catch (e) { return null; }
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname)) return null; // a named site, not a bare number address
    return url.href;
  }

  // A position from a hand-edited file: a number, or a plain number typed in quotes. Anything else is no position.
  function plainNumber(value) {
    if (isNum(value)) return value;
    return typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Number(value) : NaN;
  }

  // Plain text for the page: strings only, spaces tidied, cut at a sensible length.
  function clipText(value, max) {
    if (typeof value !== "string") return "";
    var text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trim() + "…" : text;
  }

  function linkWords(name) { return name + " website"; }

  function whereLine(leg, home) {
    if (!leg || !home || !home.short) return null;
    var miles = Math.round(leg.nm);
    if (leg.nm < 0.5) return "At " + home.short;
    return miles + " nautical " + (miles === 1 ? "mile" : "miles") + " " + leg.compass + " of " + home.short;
  }

  // Turns the saved airport list into cards, nearest to home first. An airport is kept only if it has a
  // name and at least one named place to eat. Fields with no position keep their card and go last.
  function lunchRuns(list, home) {
    if (!Array.isArray(list)) return [];
    var hasHome = home && isLatLon(home.lat, home.lon);
    var cards = [];
    list.forEach(function (entry, index) {
      if (!entry || typeof entry !== "object") return;
      var name = clipText(entry.name, NAME_MAX);
      if (!name) return;
      var link = httpsLink(entry.link);
      var places = (Array.isArray(entry.restaurants) ? entry.restaurants : []).map(function (r) {
        if (!r || typeof r !== "object") return null;
        var placeName = clipText(r.name, NAME_MAX);
        if (!placeName) return null;
        var placeLink = httpsLink(r.link);
        if (placeLink === link) placeLink = null; // the airport's own page is shown once, as the airport's
        return {
          name: placeName,
          note: clipText(r.description, NOTE_MAX),
          link: placeLink,
          linkText: placeLink ? linkWords(placeName) : null
        };
      }).filter(Boolean);
      if (!places.length) return;
      var leg = hasHome ? distanceBearing(home.lat, home.lon, plainNumber(entry.lat), plainNumber(entry.lon)) : null;
      cards.push({
        code: typeof entry.code === "string" && /^[A-Z0-9]{3,4}$/.test(entry.code) ? entry.code : "",
        name: name,
        city: clipText(entry.city, CITY_MAX),
        link: link,
        linkText: link ? linkWords(name) : null,
        where: whereLine(leg, home),
        nm: leg ? leg.nm : null,
        restaurants: places,
        order: index
      });
    });
    cards.sort(function (a, b) {
      if (a.nm === null || b.nm === null) return a.nm === b.nm ? a.order - b.order : (a.nm === null ? 1 : -1);
      return a.nm - b.nm || a.order - b.order;
    });
    cards.forEach(function (card) { delete card.order; });
    return cards;
  }

  /* ---------- events ---------- */

  var EMPTY_EVENTS = "No upcoming events right now.";
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function daysInMonth(year, month) {
    if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
    return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  }

  function validDate(year, month, day) {
    if (!(year >= 1900 && year <= 2200) || !(month >= 1 && month <= 12)) return null;
    if (!(day >= 1 && day <= daysInMonth(year, month))) return null;
    return { year: year, month: month, day: day };
  }

  // Reads "Saturday, Mar 22, 2026" (weekday optional, month short or long), "2026-03-22" or "3/22/2026".
  // Done by hand: browsers do not agree on how to read the first form. Anything else gives null.
  function parseEventDate(text) {
    if (typeof text !== "string") return null;
    var s = text.trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return validDate(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return validDate(+m[3], +m[1], +m[2]);
    m = s.match(/^(?:[A-Za-z]+\.?,?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
    if (!m) return null;
    var month = MONTHS[m[1].slice(0, 3).toLowerCase()];
    return month ? validDate(+m[3], month, +m[2]) : null;
  }

  function dayNumber(d) { return d.year * 10000 + d.month * 100 + d.day; }

  // Past only once its own day is over, by the clock of the device showing the page.
  // An event whose date cannot be read is never called past.
  function eventIsPast(event, now) {
    var d = parseEventDate(event && event.date);
    if (!d) return false;
    var n = new Date(now);
    if (isNaN(n.getTime())) return false;
    return dayNumber(d) < n.getFullYear() * 10000 + (n.getMonth() + 1) * 100 + n.getDate();
  }

  // { upcoming: soonest first with undated ones last, past: most recent first }
  function splitEvents(events, now) {
    var upcoming = [], undated = [], past = [];
    (Array.isArray(events) ? events : []).forEach(function (event, i) {
      if (!event) return;
      var d = parseEventDate(event.date);
      var row = { event: event, day: d ? dayNumber(d) : 0, i: i };
      if (!d) undated.push(row);
      else if (eventIsPast(event, now)) past.push(row);
      else upcoming.push(row);
    });
    upcoming.sort(function (a, b) { return a.day - b.day || a.i - b.i; });
    past.sort(function (a, b) { return b.day - a.day || a.i - b.i; });
    var bare = function (row) { return row.event; };
    return { upcoming: upcoming.concat(undated).map(bare), past: past.map(bare) };
  }

  function comingUpText(count) {
    if (!(count > 0)) return EMPTY_EVENTS;
    return count === 1 ? "1 event" : count + " events";
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function icsDay(d) { return d.year + pad2(d.month) + pad2(d.day); }
  function dayAfter(d) {
    if (d.day < daysInMonth(d.year, d.month)) return { year: d.year, month: d.month, day: d.day + 1 };
    return d.month < 12 ? { year: d.year, month: d.month + 1, day: 1 } : { year: d.year + 1, month: 1, day: 1 };
  }
  function icsText(value) {
    return String(value || "").replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r?\n/g, "\\n");
  }

  function icsStamp(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + "T" +
      pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + "Z";
  }

  // A calendar file (.ics) of all-day events. Events with no readable date are left out.
  // nowMs is the time stamped on each event; it defaults to the clock.
  function buildIcs(events, nowMs) {
    var stamp = icsStamp(isNum(nowMs) ? nowMs : Date.now());
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Velvet Runway//Family Aviation Calendar//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Velvet Runway Events",
      "X-WR-TIMEZONE:America/Los_Angeles"
    ];
    (Array.isArray(events) ? events : []).forEach(function (event, i) {
      var d = parseEventDate(event && event.date);
      if (!d) return;
      var id = event.id !== undefined && event.id !== null && event.id !== "" ? event.id : "n" + (i + 1) + "-" + icsDay(d);
      var where = [event.venue, event.city].filter(Boolean).join(", ");
      lines.push("BEGIN:VEVENT");
      lines.push("UID:velvetrunway-event-" + id + "@velvetrunway");
      lines.push("DTSTAMP:" + stamp);
      lines.push("DTSTART;VALUE=DATE:" + icsDay(d));
      lines.push("DTEND;VALUE=DATE:" + icsDay(dayAfter(d)));
      lines.push("SUMMARY:" + icsText(event.title));
      if (event.description) lines.push("DESCRIPTION:" + icsText(event.description));
      if (where) lines.push("LOCATION:" + icsText(where));
      if (event.url) lines.push("URL:" + event.url);
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }

  /* ---------- the family sheet ---------- */

  var SHEET_HOST = "docs.google.com";
  var SHEET_PATH = /^\/spreadsheets\/d\/e\/[A-Za-z0-9_-]{20,}\/pub$/;   // one tab, published to the web
  var FORM_PATH = /^\/forms\/d\/e\/[A-Za-z0-9_-]{20,}\/viewform$/;      // the fill-in form, never the edit address
  var SHEET_MAX_ROWS = 200;
  var SHEET_ERROR_CELL = /^(#(REF!|N\/A|ERROR!|VALUE!|NAME\?|DIV\/0!|NUM!|NULL!)|Loading\.\.\.)$/;
  var EVENT_COLUMNS = { title: 120, date: 40, time: 40, venue: 120, city: 80, description: 600, link: 300, tags: 300 };
  var LOGBOOK_COLUMNS = { name: 120, date: 40, location: 120, aircraft: 80, duration: 40, memory: 600 };
  var TAG_MAX = 6;
  var TAG_LENGTH = 30;

  // A Google address on the one host, with no user part and no port, whose path fits. Otherwise null.
  function googleAddress(text, pathRule) {
    if (typeof text !== "string") return null;
    var url;
    try { url = new URL(text.trim()); } catch (e) { return null; }
    if (url.protocol !== "https:" || url.hostname !== SHEET_HOST || url.username || url.password || url.port) return null;
    return pathRule.test(url.pathname) ? url : null;
  }

  // The address of the published tab, or null. Null means "not set": the page then reads the saved files.
  function sheetAddress(text) {
    var url = googleAddress(text, SHEET_PATH);
    return url && url.searchParams.get("output") === "csv" ? url.href : null;
  }

  function formAddress(text) {
    var url = googleAddress(text, FORM_PATH);
    return url ? url.href : null;
  }

  // Reads spreadsheet (.csv file) text into rows of cells. Quotes may hold commas, doubled quotes and
  // line breaks. Blank lines are dropped.
  function parseCsv(text) {
    return readCsv(text).rows;
  }

  // The rows, plus whether the text ended inside an open quote (a sign the text is damaged).
  function readCsv(text) {
    if (typeof text !== "string") return { rows: [], open: false };
    var rows = [];
    var row = [];
    var cell = "";
    var quoted = false;
    var i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    function endRow() {
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    }
    for (; i < text.length; i += 1) {
      var ch = text[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (text[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = false;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i += 1;
        endRow();
      } else {
        cell += ch;
      }
    }
    if (cell !== "" || row.length) endRow();
    return { rows: rows, open: quoted };
  }

  function sheetCell(value, max) {
    var text = String(value === undefined ? "" : value).replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trim() + "…" : text;
  }

  function sheetLink(value) {
    var url;
    try { url = new URL(value); } catch (e) { return ""; }
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    return /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname) ? url.href : "";
  }

  // A date-and-time answer ("12/05/2026 19:00:00") keeps only the date, which the page can then read.
  function dateOnly(value) {
    return value.replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i, "");
  }

  // Picks the named columns out of the sheet text. Only those columns are ever read: a timestamp, an
  // email address or anything else in the sheet never reaches the page.
  // Gives { ok: true, rows: [{ column: text }] } or { ok: false, reason }.
  function sheetTable(text, columns, required) {
    if (typeof text !== "string" || !text.trim()) return { ok: false, reason: "the reply was empty" };
    if (text.trim().charAt(0) === "<") return { ok: false, reason: "the reply was a web page, not the sheet" };
    var read = readCsv(text);
    var rows = read.rows;
    if (read.open) return { ok: false, reason: "the sheet text is damaged (a quote was left open)" };
    if (!rows.length) return { ok: false, reason: "the reply was empty" };
    var at = {};
    rows[0].forEach(function (heading, index) {
      var key = String(heading).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (key === "url") key = "link";
      if (columns[key] !== undefined && at[key] === undefined) at[key] = index;
    });
    for (var r = 0; r < required.length; r += 1) {
      if (at[required[r]] === undefined) return { ok: false, reason: "the sheet has no \"" + required[r] + "\" column" };
    }
    var names = Object.keys(at);
    var out = [];
    for (var n = 1; n < rows.length && out.length < SHEET_MAX_ROWS; n += 1) {
      var item = {};
      for (var c = 0; c < names.length; c += 1) {
        var value = sheetCell(rows[n][at[names[c]]], columns[names[c]]);
        if (SHEET_ERROR_CELL.test(value)) return { ok: false, reason: "the sheet shows an error (" + value + ")" };
        item[names[c]] = value;
      }
      if (item[required[0]]) out.push(item);
    }
    if (!out.length) return { ok: false, reason: "the sheet has no rows to show" };
    return { ok: true, rows: out };
  }

  // Sheet text into the same shape as data/events.json. A failed load is told apart from a real list.
  function eventsFromSheet(text) {
    var table = sheetTable(text, EVENT_COLUMNS, ["title", "date"]);
    if (!table.ok) return { ok: false, events: [], reason: table.reason };
    return {
      ok: true,
      events: table.rows.map(function (row, index) {
        return {
          id: "sheet-" + (index + 1),
          title: row.title,
          date: dateOnly(row.date || ""),
          time: row.time || "",
          venue: row.venue || "",
          city: row.city || "",
          description: row.description || "",
          url: sheetLink(row.link || ""),
          tags: (row.tags || "").split(",").map(function (tag) { return sheetCell(tag, TAG_LENGTH); })
            .filter(Boolean).slice(0, TAG_MAX)
        };
      })
    };
  }

  // Sheet text into the same shape as data/logbook.json.
  function logbookFromSheet(text) {
    var table = sheetTable(text, LOGBOOK_COLUMNS, ["name", "date"]);
    if (!table.ok) return { ok: false, entries: [], reason: table.reason };
    return {
      ok: true,
      entries: table.rows.map(function (row, index) {
        return {
          id: "sheet-" + (index + 1),
          name: row.name,
          date: dateOnly(row.date || ""),
          location: row.location || "",
          aircraft: row.aircraft || "",
          duration: row.duration || "",
          memory: row.memory || ""
        };
      })
    };
  }

  return {
    CURRENT_MS: CURRENT_MS,
    OLD_MS: OLD_MS,
    SOURCES: SOURCES,
    STATIONS: STATIONS,
    STATION_ORDER: STATION_ORDER,
    HOME_FIELDS: HOME_FIELDS,
    TAF_STATION: TAF_STATION,
    URLS: URLS,
    normalizeRaw: normalizeRaw,
    resolveReportTime: resolveReportTime,
    reportTime: reportTime,
    tafValidUntil: tafValidUntil,
    decodeMetar: decodeMetar,
    pickIem: pickIem,
    pickNws: pickNws,
    normalizeIem: normalizeIem,
    normalizeNws: normalizeNws,
    extractTaf: extractTaf,
    tafFromProduct: tafFromProduct,
    newestIemTafProduct: newestIemTafProduct,
    newestNwsTafProduct: newestNwsTafProduct,
    newest: newest,
    formatAge: formatAge,
    metarAgeClass: metarAgeClass,
    tafAgeClass: tafAgeClass,
    stationsNeedingNws: stationsNeedingNws,
    cardView: cardView,
    tafView: tafView,
    sunTimes: sunTimes,
    sunTimesAhead: sunTimesAhead,
    daylight: daylight,
    daylightText: daylightText,
    countdown: countdown,
    countdownWords: countdownWords,
    glanceTile: glanceTile,
    glanceTiles: glanceTiles,
    windComponents: windComponents,
    runwayWindLines: runwayWindLines,
    densityAltitude: densityAltitude,
    runwayNotes: runwayNotes,
    compassWord: compassWord,
    distanceBearing: distanceBearing,
    httpsLink: httpsLink,
    lunchRuns: lunchRuns,
    EMPTY_EVENTS: EMPTY_EVENTS,
    parseEventDate: parseEventDate,
    eventIsPast: eventIsPast,
    splitEvents: splitEvents,
    comingUpText: comingUpText,
    buildIcs: buildIcs,
    sheetAddress: sheetAddress,
    formAddress: formAddress,
    parseCsv: parseCsv,
    eventsFromSheet: eventsFromSheet,
    logbookFromSheet: logbookFromSheet
  };
});
