// providers/aniworld.js
// Ziel-URL & VOE/Vidoza Extraktor mit Detail-Diagnose bei Fehler

const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const LANG_MAP = {
  "1": "GerDub",
  "2": "EngSub",
  "3": "GerSub"
};

function debugEntry(msg) {
  return [{
    name: "DEBUG: " + String(msg).replace(/\s+/g, " ").slice(0, 220),
    title: String(msg),
    url: "https://example.com/debug.m3u8",
    quality: "INFO"
  }];
}

function fetchText(url, options) {
  var opts = Object.assign({ headers: { "User-Agent": UA } }, options || {});
  return fetch(url, opts).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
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
      if (!res.ok) throw new Error("TMDB HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      if (data && data.meta && data.meta.name) return data.meta.name;
      throw new Error("Kein Name");
    })
    .catch(function () {
      return fetch("https://api.ani.zip/mappings?themoviedb_id=" + idStr)
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data && data.titles) {
            return data.titles.en || data.titles["x-jat"] || data.titles.de || null;
          }
          return null;
        });
    });
}

function getEpisodeHtml(title, season, episode) {
  var directUrl = BASE_URL + "/anime/stream/" + slugify(title) + "/staffel-" + season + "/episode-" + episode;
  return fetchText(directUrl);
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

function extractVidozaUrl(html) {
  var mp4Match = html.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
                 html.match(/<source[^>]+src=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
  return mp4Match ? mp4Match[1] : null;
}

function followRedirects(url, referer, depth) {
  if (depth > 3) return Promise.resolve({ url: url, html: "" });
  return fetch(url, { headers: { "User-Agent": UA, "Referer": referer } })
    .then(function (res) {
      var finalUrl = res.url || url;
      return res.text().then(function (html) {
        var jsRedir = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
                      html.match(/content=["']\d+;\s*url=(https?:\/\/[^"']+)["']/i);
        if (jsRedir && jsRedir[1] && jsRedir[1] !== finalUrl) {
          return followRedirects(jsRedir[1], finalUrl, depth + 1);
        }
        return { url: finalUrl, html: html, status: res.status };
      });
    });
}

function resolvePlayUrl(playUrl, hosterName, langLabel) {
  var fullUrl = playUrl.indexOf("http") === 0 ? playUrl : (BASE_URL + playUrl);
  return followRedirects(fullUrl, BASE_URL + "/", 0)
    .then(function (resObj) {
      var html = resObj.html || "";
      var finalUrl = resObj.url || fullUrl;

      var voeUrl = extractVoeUrl(html);
      if (voeUrl) {
        return {
          name: "AniWorld - VOE [" + langLabel + "]",
          title: "VOE [" + langLabel + "]",
          url: voeUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var vidUrl = extractVidozaUrl(html);
      if (vidUrl) {
        return {
          name: "AniWorld - Vidoza [" + langLabel + "]",
          title: "Vidoza [" + langLabel + "]",
          url: vidUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      var pageTitle = titleMatch ? titleMatch[1].trim() : "kein Titel";
      return {
        err: hosterName + " -> HTTP " + resObj.status + " | URL: " + finalUrl.slice(0, 45) + " | Title: " + pageTitle + " | Len:" + html.length
      };
    })
    .catch(function (e) { return { err: hosterName + " ERR: " + e.message }; });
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
      var btnRegex = /<button[^>]*data-play-url=["']([^"']+)["'][^>]*>([\s\S]*?)<\/button>/gi;
      var items = [];
      var seen = {};
      var match;

      while ((match = btnRegex.exec(html)) !== null) {
        var fullTag = match[0];
        var playUrl = match[1].replace(/&amp;/g, "&");
        var innerText = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

        if (seen[playUrl]) continue;
        seen[playUrl] = true;

        var lang = "DE";
        if (/gerdub|deutsch|synchron/i.test(fullTag + " " + innerText)) lang = "GerDub";
        else if (/gersub|untertitel/i.test(fullTag + " " + innerText)) lang = "GerSub";
        else if (/engsub|englisch/i.test(fullTag + " " + innerText)) lang = "EngSub";

        items.push({ playUrl: playUrl, hoster: innerText || "Hoster", lang: lang });
      }

      if (items.length === 0) return debugEntry("0 Buttons fuer " + ctx.title);

      var filtered = items.filter(function (it) {
        return /voe|vidoza|videzz/i.test(it.hoster);
      });
      var toResolve = (filtered.length > 0 ? filtered : items).slice(0, 3);

      return Promise.all(toResolve.map(function (it) {
        return resolvePlayUrl(it.playUrl, it.hoster, it.lang);
      })).then(function (results) {
        var valid = results.filter(function (s) { return s && s.url; });
        if (valid.length > 0) return valid;

        return results.map(function (r) {
          return {
            name: "DEBUG: " + (r && r.err ? r.err : "leer"),
            title: "DEBUG",
            url: "https://example.com/debug.m3u8",
            quality: "INFO"
          };
        });
      });
    })
    .catch(function (err) {
      return debugEntry("ERR: " + (err && err.message ? err.message : String(err)));
    });
}

module.exports = { getStreams: getStreams };
