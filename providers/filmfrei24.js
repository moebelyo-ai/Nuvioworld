// providers/filmfrei24.js
// TV-kompatibles Nuvio-Plugin für FilmFrei24 (filmfrei24.com) – direkte MP4/HLS-Streams, keine Abhängigkeiten

var BASE_URL = "https://filmfrei24.com";
var API_URL = BASE_URL + "/beta/api.php";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
var HEADERS = { "User-Agent": UA, "Referer": BASE_URL + "/" };
var catalogCache = null;

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getMeta(id, mediaType) {
  var idStr = String(id || "");
  var isTv = mediaType === "tv" || mediaType === "series";
  var stremType = isTv ? "series" : "movie";
  var tmdbType = isTv ? "tv" : "movie";

  if (idStr.indexOf("tt") === 0) {
    return fetch("https://v3-cinemeta.strem.io/meta/" + stremType + "/" + idStr + ".json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var m = d && d.meta ? d.meta : {};
        var y = m.releaseInfo ? parseInt(String(m.releaseInfo).slice(0, 4), 10) : null;
        return { titles: m.name ? [m.name] : [], year: y || null, imdbId: idStr };
      });
  }

  if (typeof globalThis !== "undefined" && globalThis.TMDB_API_KEY) {
    return fetch("https://api.themoviedb.org/3/" + tmdbType + "/" + idStr + "?api_key=" + globalThis.TMDB_API_KEY + "&language=de-DE&append_to_response=external_ids")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var titles = [];
        if (d.title || d.name) titles.push(d.title || d.name);
        if (d.original_title || d.original_name) titles.push(d.original_title || d.original_name);
        var date = d.release_date || d.first_air_date || "";
        return {
          titles: titles.filter(function (t, i, a) { return t && a.indexOf(t) === i; }),
          year: date ? parseInt(date.slice(0, 4), 10) : null,
          imdbId: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || ""
        };
      });
  }

  return fetch("https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/" + stremType + "/tmdb:" + idStr + ".json")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var m = d && d.meta ? d.meta : {};
      var y = m.releaseInfo ? parseInt(String(m.releaseInfo).slice(0, 4), 10) : null;
      return { titles: m.name ? [m.name] : [], year: y || null, imdbId: m.imdb_id || "" };
    })
    .catch(function () { return { titles: [], year: null, imdbId: "" }; });
}

function getCatalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetch(API_URL + "?q=catalog&part=core", { headers: HEADERS })
    .then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (d) {
      catalogCache = { films: d.films || [], series: d.series || [] };
      return catalogCache;
    });
}

function pickBest(pool, meta) {
  var targets = (meta.titles || []).map(norm).filter(Boolean);
  var best = null;
  var bestScore = 0;

  for (var i = 0; i < pool.length; i++) {
    var item = pool[i];
    if (item.soon) continue;
    var t = norm(item.title || item.name);
    if (!t) continue;
    var s = 0;
    for (var j = 0; j < targets.length; j++) {
      if (t === targets[j]) s = Math.max(s, 3);
      else if (targets[j].length > 3 && (t.indexOf(targets[j]) !== -1 || targets[j].indexOf(t) !== -1)) s = Math.max(s, 1);
    }
    if (s === 0) continue;
    if (meta.year && item.year) {
      var diff = Math.abs(parseInt(item.year, 10) - meta.year);
      if (diff === 0) s += 2;
      else if (diff === 1) s += 1;
      else s -= 2;
    }
    if (s > bestScore) {
      bestScore = s;
      best = item;
    }
  }
  return bestScore >= 2 ? best : null;
}

function getStreams(tmdbId, mediaType, season, episode) {
  var isTv = mediaType === "tv" || mediaType === "series";
  if (isTv && (!season || !episode)) return Promise.resolve([]);

  return Promise.all([getMeta(tmdbId, mediaType), getCatalog()])
    .then(function (pair) {
      var meta = pair[0];
      var cat = pair[1];
      if (!meta.titles.length) return [];
      var hit = pickBest(isTv ? cat.series : cat.films, meta);
      if (!hit) return [];

      var query = isTv
        ? "q=play&type=s&id=" + encodeURIComponent(hit.id) + "&season=" + season + "&ep=" + episode
        : "q=play&type=f&id=" + encodeURIComponent(hit.id);

      return fetch(API_URL + "?" + query, { headers: HEADERS })
        .then(function (r) { return r.json(); })
        .then(function (play) {
          var url = play && play.src;
          if (!play || !play.ok || !url || url.indexOf("http") !== 0) return [];
          var lang = hit.lang === "Englisch" ? "EN" : "DE";
          var fmt = /\.m3u8(\?|$)/i.test(url) ? "HLS" : (/\.mp4(\?|$)/i.test(url) ? "MP4" : "HD");
          var prefix = lang === "DE" ? "1. " : "2. ";
          return [{
            name: prefix + "FilmFrei24 [" + lang + "]",
            title: "FilmFrei24 · " + fmt + " [" + lang + "]",
            url: url,
            quality: "HD",
            headers: HEADERS
          }];
        });
    })
    .catch(function (err) {
      console.error("[FilmFrei24] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
