// providers/aniworld.js
// TV-kompatibles Nuvio-Plugin (AniWorld /r?t=..., VOE-Decoder & Auto-Staffel-Mapping für Bleach/Naruto)

const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function b64Decode(str) {
  if (typeof atob === "function") return atob(str);
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  var output = "";
  str = String(str).replace(/[^A-Za-z0-9+/=]/g, "");
  for (var i = 0; i < str.length; ) {
    var enc1 = chars.indexOf(str.charAt(i++));
    var enc2 = chars.indexOf(str.charAt(i++));
    var enc3 = chars.indexOf(str.charAt(i++));
    var enc4 = chars.indexOf(str.charAt(i++));
    var chr1 = (enc1 << 2) | (enc2 >> 4);
    var chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
    var chr3 = ((enc3 & 3) << 6) | enc4;
    output += String.fromCharCode(chr1);
    if (enc3 !== 64 && enc3 !== -1) output += String.fromCharCode(chr2);
    if (enc4 !== 64 && enc4 !== -1) output += String.fromCharCode(chr3);
  }
  return output;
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

// Rechnet fortlaufende TMDB-Folgennummern (z.B. Bleach S1 E21) auf AniWorld-Staffeln um (S2 E1)
function findAbsoluteEpisode(slugPath, targetEp, currentSeason, accumulated) {
  if (currentSeason > 25) return Promise.resolve(null);
  var seasonUrl = BASE_URL + slugPath + "/staffel-" + currentSeason;

  return fetch(seasonUrl, { headers: { "User-Agent": UA } }).then(function (res) {
    if (!res.ok) return null;
    return res.text().then(function (html) {
      var regex = new RegExp("staffel-" + currentSeason + "\\/episode-(\\d+)", "gi");
      var maxEp = 0;
      var match;
      while ((match = regex.exec(html)) !== null) {
        var n = parseInt(match[1], 10);
        if (n > maxEp) maxEp = n;
      }
      if (maxEp === 0) return null;

      if (targetEp <= accumulated + maxEp) {
        var localEp = targetEp - accumulated;
        return fetchText(BASE_URL + slugPath + "/staffel-" + currentSeason + "/episode-" + localEp);
      }
      return findAbsoluteEpisode(slugPath, targetEp, currentSeason + 1, accumulated + maxEp);
    });
  });
}

function getEpisodeHtml(title, season, episode) {
  var directSlug = "/anime/stream/" + slugify(title);
  var directUrl = BASE_URL + directSlug + "/staffel-" + season + "/episode-" + episode;

  return fetch(directUrl, { headers: { "User-Agent": UA } }).then(function (res) {
    if (res.ok) return res.text();

    // Prüfen, ob der Anime unter dem direkten Slug existiert (dann stimmt nur die Staffel-Aufteilung nicht)
    return fetch(BASE_URL + directSlug, { headers: { "User-Agent": UA } }).then(function (baseRes) {
      if (baseRes.ok) {
        return findAbsoluteEpisode(directSlug, parseInt(episode, 10), 1, 0);
      }
      // Sonst Slug in der A-Z Liste suchen
      return findSlugFromList(title).then(function (slugPath) {
        if (!slugPath) return null;
        var altUrl = BASE_URL + slugPath + "/staffel-" + season + "/episode-" + episode;
        return fetch(altUrl, { headers: { "User-Agent": UA } }).then(function (altRes) {
          if (altRes.ok) return altRes.text();
          return findAbsoluteEpisode(slugPath, parseInt(episode, 10), 1, 0);
        });
      });
    });
  });
}

function decodeVoePayload(encoded) {
  try {
    var s = encoded.replace(/[a-zA-Z]/g, function (c) {
      var base = c <= "Z" ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
    });
    var junk = ["@$", "^^", "~@", "%?", "*~", "!!", "#&"];
    for (var i = 0; i < junk.length; i++) {
      s = s.split(junk[i]).join("");
    }
    s = b64Decode(s);
    var shifted = "";
    for (var j = 0; j < s.length; j++) {
      shifted += String.fromCharCode(s.charCodeAt(j) - 3);
    }
    var rev = shifted.split("").reverse().join("");
    var obj = JSON.parse(b64Decode(rev));
    return obj.source || obj.hls || obj.direct_access_url || null;
  } catch (e) {
    return null;
  }
}

function extractVoeUrl(html) {
  var jsonScripts = html.match(/<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (var i = 0; i < jsonScripts.length; i++) {
    var inner = jsonScripts[i].replace(/<script[^>]*>|<\/script>/gi, "").trim();
    try {
      var arr = JSON.parse(inner);
      if (Array.isArray(arr) && typeof arr[0] === "string" && arr[0].length > 20) {
        var decoded = decodeVoePayload(arr[0]);
        if (decoded && decoded.indexOf("http") === 0) return decoded;
      }
    } catch (e) {}
  }

  var hlsMatch = html.match(/['"]hls['"]\s*:\s*['"]([^'"]+)['"]/i) ||
                 html.match(/(https?:\/\/[^\s'"]+\.m3u8[^\s'"]*)/i);
  if (hlsMatch && hlsMatch[1]) {
    var url = hlsMatch[1];
    if (url.indexOf("http") !== 0) {
      try { url = b64Decode(url); } catch (e) {}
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

function detectLang(text, fallback) {
  if (/german\.subbed|gersub|untertitel/i.test(text)) return "GerSub";
  if (/english\.subbed|engsub/i.test(text)) return "EngSub";
  if (/german|gerdub|deutsch|synchron/i.test(text)) return "GerDub";
  return fallback || "DE";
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
      var titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      var pageTitle = titleMatch ? titleMatch[1] : "";
      var finalLang = detectLang(pageTitle, langLabel);

      var voeUrl = extractVoeUrl(html);
      if (voeUrl) {
        return {
          name: "AniWorld - VOE [" + finalLang + "]",
          title: "VOE [" + finalLang + "]",
          url: voeUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var vidUrl = extractVidozaUrl(html);
      if (vidUrl) {
        return {
          name: "AniWorld - Vidoza [" + finalLang + "]",
          title: "Vidoza [" + finalLang + "]",
          url: vidUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      return null;
    })
    .catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  if ((mediaType !== "tv" && mediaType !== "series") || !season || !episode) {
    return Promise.resolve([]);
  }

  return getTitle(tmdbId)
    .then(function (title) {
      if (!title) return null;
      return getEpisodeHtml(title, season, episode);
    })
    .then(function (html) {
      if (!html) return [];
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

        var lang = detectLang(fullTag + " " + innerText, "DE");
        items.push({ playUrl: playUrl, hoster: innerText || "Hoster", lang: lang });
      }

      var filtered = items.filter(function (it) {
        return /voe|vidoza|videzz/i.test(it.hoster);
      });
      var toResolve = (filtered.length > 0 ? filtered : items).slice(0, 6);

            return Promise.all(toResolve.map(function (it) {
        return resolvePlayUrl(it.playUrl, it.hoster, it.lang);
      })).then(function (results) {
        var valid = results.filter(function (s) { return s !== null; });
        var prio = function (s) {
          var n = (s.name || "").toLowerCase();
          if (n.indexOf("gerdub") !== -1) return 1;
          if (n.indexOf("gersub") !== -1) return 2;
          if (n.indexOf("engsub") !== -1) return 3;
          return 4;
        };
        valid.sort(function (a, b) { return prio(a) - prio(b); });
        return valid;
      });

    })
    .catch(function (err) {
      console.error("[AniWorld] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
