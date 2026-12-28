// providers/aniworld.js
// Flexibler Hoster-Parser + HTML-Snippet-Debug bei 0 Treffern

const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const LANG_MAP = {
  "1": "GerDub",
  "2": "EngSub",
  "3": "GerSub"
};

function debugEntry(msg) {
  return [{
    name: "DEBUG: " + String(msg),
    title: String(msg),
    url: "https://example.com/debug.m3u8",
    quality: "INFO"
  }];
}

function fetchText(url, options) {
  var opts = Object.assign({ headers: { "User-Agent": UA } }, options || {});
  return fetch(url, opts).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status + " bei " + url.slice(0, 45));
    return res.text();
  });
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getTitle(id) {
  var idStr = String(id || "");
  if (idStr.indexOf("tt") === 0) {
    return fetch("https://v3-cinemeta.strem.io/meta/series/" + idStr + ".json")
      .then(function (res) { return res.json(); })
      .then(function (data) { return data && data.meta ? data.meta.name : null; });
  }

  return fetch("https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/series/tmdb:" + idStr + ".json")
    .then(function (res) {
      if (!res.ok) throw new Error("TMDB-Addon HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      if (data && data.meta && data.meta.name) return data.meta.name;
      throw new Error("Kein Name im TMDB-Addon");
    })
    .catch(function () {
      return fetch("https://api.ani.zip/mappings?themoviedb_id=" + idStr)
        .then(function (res) {
          if (!res.ok) throw new Error("AniZip HTTP " + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data && data.titles) {
            return data.titles.en || data.titles["x-jat"] || data.titles.de || null;
          }
          return null;
        });
    });
}

function findSlugFromList(title) {
  var target = title.toLowerCase().replace(/[^a-z0-9]/g, "");
  return fetchText(BASE_URL + "/animes").then(function (html) {
    var regex = /<a[^>]+href="(\/anime\/stream\/[^"]+)"[^>]*>([^<]+)<\/a>/gi;
    var match;
    var fallback = null;
    while ((match = regex.exec(html)) !== null) {
      var path = match[1];
      var nameClean = match[2].toLowerCase().replace(/[^a-z0-9]/g, "");
      if (nameClean === target) return path;
      if (!fallback && (nameClean.indexOf(target) !== -1 || target.indexOf(nameClean) !== -1)) {
        fallback = path;
      }
    }
    return fallback;
  });
}

function getEpisodeHtml(title, season, episode) {
  var directUrl = BASE_URL + "/anime/stream/" + slugify(title) + "/staffel-" + season + "/episode-" + episode;
  return fetch(directUrl, { headers: { "User-Agent": UA } }).then(function (res) {
    if (res.ok) return res.text();
    return findSlugFromList(title).then(function (slugPath) {
      if (!slugPath) throw new Error("Kein Slug fuer: " + title + " (Direct HTTP " + res.status + ")");
      return fetchText(BASE_URL + slugPath + "/staffel-" + season + "/episode-" + episode);
    });
  });
}

function extractVoeUrl(html) {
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

function resolveVoe(html, referer) {
  var direct = extractVoeUrl(html);
  if (direct) return Promise.resolve({ url: direct, referer: referer });

  var redirMatch = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
  if (redirMatch && redirMatch[1]) {
    var nextUrl = redirMatch[1];
    return fetchText(nextUrl, { headers: { "User-Agent": UA, "Referer": referer } })
      .then(function (nextHtml) {
        var url = extractVoeUrl(nextHtml);
        return url ? { url: url, referer: nextUrl } : null;
      })
      .catch(function () { return null; });
  }
  return Promise.resolve(null);
}

function extractVidozaUrl(html) {
  var mp4Match = html.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
                 html.match(/<source\s+src=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
  return mp4Match ? mp4Match[1] : null;
}

function resolveHoster(redirectPath, hosterName, langLabel) {
  var fullUrl = redirectPath.indexOf("http") === 0 ? redirectPath : (BASE_URL + redirectPath);
  return fetch(fullUrl, { headers: { "User-Agent": UA, "Referer": BASE_URL + "/" } })
    .then(function (res) {
      var finalUrl = res.url || fullUrl;
      return res.text().then(function (html) {
        var lower = hosterName.toLowerCase();

        if (lower.indexOf("voe") !== -1) {
          return resolveVoe(html, finalUrl).then(function (resObj) {
            if (!resObj) return null;
            return {
              name: "AniWorld - " + hosterName + " [" + langLabel + "]",
              title: hosterName + " [" + langLabel + "]",
              url: resObj.url,
              quality: "HD",
              headers: { "User-Agent": UA, "Referer": resObj.referer }
            };
          });
        }

        if (lower.indexOf("vidoza") !== -1) {
          var vUrl = extractVidozaUrl(html);
          if (!vUrl) return null;
          return {
            name: "AniWorld - " + hosterName + " [" + langLabel + "]",
            title: hosterName + " [" + langLabel + "]",
            url: vUrl,
            quality: "HD",
            headers: { "User-Agent": UA, "Referer": finalUrl }
          };
        }

        return null;
      });
    })
    .catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  if ((mediaType !== "tv" && mediaType !== "series") || !season || !episode) {
    return Promise.resolve([]);
  }

  return getTitle(tmdbId)
    .then(function (title) {
      if (!title) throw new Error("Kein Titel fuer ID " + tmdbId);
      return getEpisodeHtml(title, season, episode).then(function (html) {
        return { title: title, html: html };
      });
    })
    .then(function (ctx) {
      var html = ctx.html || "";
      var tasks = [];
      var seen = {};
      var regex = /(?:data-link-target|href)=["']([^"']*\/redirect\/[^"']+)["']/gi;
      var match;

      while ((match = regex.exec(html)) !== null) {
        var link = match[1];
        if (seen[link]) continue;
        seen[link] = true;

        var start = Math.max(0, match.index - 200);
        var end = Math.min(html.length, match.index + 350);
        var chunk = html.slice(start, end);

        var langMatch = chunk.match(/data-lang-key=["'](\d+)["']/i);
        var hosterMatch = chunk.match(/<h4>([^<]+)<\/h4>/i) || chunk.match(/title=["']([^"']+)["']/i);
        var lang = langMatch ? (LANG_MAP[langMatch[1]] || "DE") : "DE";
        var hoster = hosterMatch ? hosterMatch[1].trim() : "";

        if (!hoster) {
          if (/voe/i.test(chunk)) hoster = "VOE";
          else if (/vidoza/i.test(chunk)) hoster = "Vidoza";
        }

        if (hoster.toLowerCase().indexOf("voe") !== -1 || hoster.toLowerCase().indexOf("vidoza") !== -1) {
          tasks.push(resolveHoster(link, hoster, lang));
        }
      }

      if (tasks.length === 0) {
        var idx = html.search(/voe|redirect|watchEpisode/i);
        var snippet = idx !== -1 ? html.slice(Math.max(0, idx - 60), idx + 120).replace(/\s+/g, " ") : "nichts gefunden";
        return debugEntry("0 Hoster | " + snippet);
      }

      return Promise.all(tasks).then(function (streams) {
        var valid = streams.filter(function (s) { return s !== null; });
        if (valid.length === 0) {
          return debugEntry(ctx.title + " | " + tasks.length + " VOE/Vidoza gefunden, Extraktion leer");
        }
        return valid;
      });
    })
    .catch(function (err) {
      return debugEntry("ERR: " + (err && err.message ? err.message : String(err)));
    });
}

module.exports = { getStreams: getStreams };
