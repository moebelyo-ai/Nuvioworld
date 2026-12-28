// providers/burningseries.js
// TV-kompatibles Nuvio-Backup-Plugin für burningseries.ac (VOE & Vidoza, Dub/Sub-Priorität)

const BASE_URL = "https://burningseries.ac";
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

function slugifyBS(text) {
  return String(text || "")
    .replace(/['’]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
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
  return fetchText(BASE_URL + "/andere-serien").then(function (html) {
    var regex = /<a[^>]+href=["'](?:\/)?(serie\/[^"']+)["'][^>]*>([^<]+)<\/a>/gi;
    var match;
    var fallback = null;
    while ((match = regex.exec(html)) !== null) {
      var path = "/" + match[1].replace(/^\/+/, "");
      var nameClean = match[2].toLowerCase().replace(/[^a-z0-9]/g, "");
      if (nameClean === target) return path;
      if (!fallback && (nameClean.indexOf(target) !== -1 || target.indexOf(nameClean) !== -1)) {
        fallback = path;
      }
    }
    return fallback;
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

function resolveHosterPage(epHosterPath, hosterName, langLabel) {
  var pageUrl = epHosterPath.indexOf("http") === 0 ? epHosterPath : (BASE_URL + "/" + epHosterPath.replace(/^\/+/, ""));
  var prefix = langLabel === "GerDub" ? "1. " : (langLabel === "GerSub" ? "2. " : "3. ");

  return fetchText(pageUrl, { headers: { "User-Agent": UA, "Referer": BASE_URL + "/" } })
    .then(function (html) {
      // Direkten Embed-Link (iframe) oder Weiterleitung (/out/...) auf der BS-Hoster-Seite suchen
      var targetMatch = html.match(/<a[^>]+class=["'][^"']*hoster-player[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
                        html.match(/href=["'](https?:\/\/[^"']*(?:voe|vidoza|videzz)[^"']*)["']/i) ||
                        html.match(/<iframe[^>]+src=["']([^"']+)["']/i) ||
                        html.match(/href=["'](\/out\/[^"']+)["']/i);

      if (!targetMatch || !targetMatch[1]) return null;
      var targetUrl = targetMatch[1];
      if (targetUrl.indexOf("//") === 0) targetUrl = "https:" + targetUrl;
      else if (targetUrl.indexOf("http") !== 0) targetUrl = BASE_URL + "/" + targetUrl.replace(/^\/+/, "");

      return followRedirects(targetUrl, pageUrl, 0).then(function (resObj) {
        var finalHtml = resObj.html || "";
        var finalUrl = resObj.url || targetUrl;

        var voeUrl = extractVoeUrl(finalHtml);
        if (voeUrl) {
          return {
            name: prefix + "BS - VOE [" + langLabel + "]",
            title: "VOE [" + langLabel + "]",
            url: voeUrl,
            quality: "HD",
            headers: { "User-Agent": UA, "Referer": finalUrl }
          };
        }

        var vidUrl = extractVidozaUrl(finalHtml);
        if (vidUrl) {
          return {
            name: prefix + "BS - Vidoza [" + langLabel + "]",
            title: "Vidoza [" + langLabel + "]",
            url: vidUrl,
            quality: "HD",
            headers: { "User-Agent": UA, "Referer": finalUrl }
          };
        }

        return null;
      });
    })
    .catch(function () { return null; });
}

function scrapeSeasonLang(slugPath, season, episode, langCode, langLabel) {
  var seasonUrl = BASE_URL + slugPath + "/" + season + "/" + langCode;
  return fetch(seasonUrl, { headers: { "User-Agent": UA } })
    .then(function (res) {
      if (!res.ok) return [];
      return res.text().then(function (html) {
        var epRegex = new RegExp('href=["\']([^"\']*\\/' + season + '\\/' + episode + '(?:-[^"\']*)?\\/(?:VOE|Vidoza)[^"\']*)["\']', "gi");
        var tasks = [];
        var seen = {};
        var match;

        while ((match = epRegex.exec(html)) !== null) {
          var link = match[1];
          if (seen[link]) continue;
          seen[link] = true;
          var hoster = /vidoza/i.test(link) ? "Vidoza" : "VOE";
          tasks.push(resolveHosterPage(link, hoster, langLabel));
        }
        return Promise.all(tasks);
      });
    })
    .catch(function () { return []; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  if ((mediaType !== "tv" && mediaType !== "series") || !season || !episode) {
    return Promise.resolve([]);
  }

  return getTitle(tmdbId)
    .then(function (title) {
      if (!title) return null;
      var directSlug = "/serie/" + slugifyBS(title);
      return fetch(BASE_URL + directSlug, { headers: { "User-Agent": UA } }).then(function (res) {
        if (res.ok) return directSlug;
        return findSlugFromList(title);
      });
    })
    .then(function (slugPath) {
      if (!slugPath) return [];
      return Promise.all([
        scrapeSeasonLang(slugPath, season, episode, "de", "GerDub"),
        scrapeSeasonLang(slugPath, season, episode, "des", "GerSub"),
        scrapeSeasonLang(slugPath, season, episode, "en", "EngSub")
      ]).then(function (groups) {
        var all = [];
        for (var i = 0; i < groups.length; i++) {
          if (Array.isArray(groups[i])) all = all.concat(groups[i]);
        }
        var valid = all.filter(function (s) { return s !== null; });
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
      console.error("[BurningSeries] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
