// providers/aniworld.js (Debug-Version)
const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function debugStream(msg) {
  return [{
    name: "AniWorld DEBUG",
    title: String(msg),
    url: "https://example.com/debug.m3u8",
    quality: "INFO"
  }];
}

function getTitle(id) {
  var idStr = String(id || "");
  if (idStr.indexOf("tt") === 0) {
    return fetch("https://v3-cinemeta.strem.io/meta/series/" + idStr + ".json")
      .then(function (res) { return res.json(); })
      .then(function (data) { return data && data.meta ? data.meta.name : null; });
  }
  return fetch("https://www.themoviedb.org/tv/" + idStr + "?language=en-US", {
    headers: { "User-Agent": UA }
  })
    .then(function (res) {
      if (!res.ok) throw new Error("TMDB HTTP " + res.status);
      return res.text();
    })
    .then(function (html) {
      var match = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
      return match ? match[1].trim() : null;
    });
}

function searchAniworld(title) {
  return fetch(BASE_URL + "/ajax/search", {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Referer": BASE_URL + "/",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest"
    },
    body: "keyword=" + encodeURIComponent(title)
  })
    .then(function (res) {
      if (!res.ok) throw new Error("Search HTTP " + res.status);
      return res.text();
    })
    .then(function (txt) {
      var results = JSON.parse(txt);
      if (!Array.isArray(results)) return null;
      for (var i = 0; i < results.length; i++) {
        if (results[i].link && results[i].link.indexOf("/anime/stream/") === 0) {
          return results[i].link;
        }
      }
      return null;
    });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var info = "ID:" + tmdbId + " | Type:" + mediaType + " | S" + season + "E" + episode;

  return getTitle(tmdbId)
    .then(function (title) {
      if (!title) return debugStream("Kein Titel gefunden (" + info + ")");
      return searchAniworld(title).then(function (slug) {
        if (!slug) return debugStream("Kein AniWorld-Treffer fuer: " + title);
        var epUrl = BASE_URL + slug + "/staffel-" + season + "/episode-" + episode;
        return fetch(epUrl, { headers: { "User-Agent": UA } })
          .then(function (res) {
            if (!res.ok) throw new Error("Ep HTTP " + res.status);
            return res.text();
          })
          .then(function (html) {
            var redirects = html.match(/\/redirect\/\d+/g) || [];
            return debugStream("OK! Titel: " + title + " | Slug: " + slug + " | Links: " + redirects.length);
          });
      });
    })
    .catch(function (err) {
      return debugStream("FEHLER: " + (err && err.message ? err.message : String(err)) + " (" + info + ")");
    });
}

module.exports = { getStreams: getStreams };
