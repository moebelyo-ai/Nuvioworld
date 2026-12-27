// providers/aniworld.js
// Reines Promise-basiertes Nuvio-Plugin für maximale TV-/Hermes-Kompatibilität (ohne API-Key)

const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const LANG_MAP = {
  "1": "GerDub",
  "2": "EngSub",
  "3": "GerSub"
};

function fetchText(url, options) {
  var opts = Object.assign({ headers: { "User-Agent": UA } }, options || {});
  return fetch(url, opts).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  });
}

function getTitleFromTmdb(tmdbId) {
  var url = "https://www.themoviedb.org/tv/" + tmdbId + "?language=de-DE";
  return fetchText(url).then(function (html) {
    var match = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i);
    return match ? match[1].trim() : null;
  });
}

function searchAniworld(title) {
  return fetch(BASE_URL + "/ajax/search", {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest"
    },
    body: "keyword=" + encodeURIComponent(title)
  })
    .then(function (res) { return res.json(); })
    .then(function (results) {
      if (!Array.isArray(results)) return null;
      for (var i = 0; i < results.length; i++) {
        if (results[i].link && results[i].link.indexOf("/anime/stream/") === 0) {
          return results[i].link;
        }
      }
      return null;
    });
}

function extractVoeStream(html) {
  var hlsMatch = html.match(/['"]hls['"]\s*:\s*['"]([^'"]+)['"]/i) ||
                 html.match(/(https?:\/\/[^\s'"]+\.m3u8[^\s'"]*)/i);
  if (hlsMatch && hlsMatch[1]) {
    var url = hlsMatch[1];
    if (url.indexOf("http") !== 0 && typeof atob === "function") {
      try { url = atob(url); } catch (e) {}
    }
    if (url.indexOf("http") === 0) return url;
  }
  return null;
}

function extractVidozaStream(html) {
  var mp4Match = html.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
                 html.match(/<source\s+src=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
  return mp4Match ? mp4Match[1] : null;
}

function resolveHoster(redirectPath, hosterName, langLabel) {
  var fullUrl = BASE_URL + redirectPath;
  return fetch(fullUrl, { headers: { "User-Agent": UA, "Referer": BASE_URL + "/" } })
    .then(function (res) {
      var finalUrl = res.url || fullUrl;
      return res.text().then(function (html) {
        var streamUrl = null;
        var lower = hosterName.toLowerCase();

        if (lower.indexOf("voe") !== -1) {
          streamUrl = extractVoeStream(html);
        } else if (lower.indexOf("vidoza") !== -1) {
          streamUrl = extractVidozaStream(html);
        }

        if (!streamUrl) return null;

        return {
          name: "AniWorld",
          title: hosterName + " [" + langLabel + "]",
          url: streamUrl,
          quality: "HD",
          headers: {
            "User-Agent": UA,
            "Referer": finalUrl
          }
        };
      });
    })
    .catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  if (mediaType !== "tv" || !season || !episode) {
    return Promise.resolve([]);
  }

  return getTitleFromTmdb(tmdbId)
    .then(function (title) {
      if (!title) return null;
      return searchAniworld(title);
    })
    .then(function (slugPath) {
      if (!slugPath) return null;
      var epUrl = BASE_URL + slugPath + "/staffel-" + season + "/episode-" + episode;
      return fetchText(epUrl);
    })
    .then(function (html) {
      if (!html) return [];

      var regex = /data-lang-key="(\d+)"[^>]*data-link-target="(\/redirect\/\d+)"[\s\S]*?<h4>([^<]+)<\/h4>/gi;
      var tasks = [];
      var match;

      while ((match = regex.exec(html)) !== null) {
        var lang = LANG_MAP[match[1]] || "DE";
        var redirectPath = match[2];
        var hoster = match[3].trim();

        if (hoster.toLowerCase().indexOf("voe") !== -1 || hoster.toLowerCase().indexOf("vidoza") !== -1) {
          tasks.push(resolveHoster(redirectPath, hoster, lang));
        }
      }

      return Promise.all(tasks);
    })
    .then(function (streams) {
      if (!Array.isArray(streams)) return [];
      return streams.filter(function (s) { return s !== null; });
    })
    .catch(function (err) {
      console.error("[AniWorld] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
