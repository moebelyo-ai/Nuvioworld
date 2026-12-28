// providers/huhuto.js
// TV-kompatibles Nuvio-Plugin für Huhu.to (Filme & Serien, ohne externe Abhängigkeiten)

var BASE_URL = "https://huhu.to";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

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

function getMeta(id, mediaType) {
  var idStr = String(id || "");
  var isTv = mediaType === "tv" || mediaType === "series";
  var stremType = isTv ? "series" : "movie";

  if (idStr.indexOf("tt") === 0) {
    return fetch("https://v3-cinemeta.strem.io/meta/" + stremType + "/" + idStr + ".json")
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var m = data && data.meta ? data.meta : {};
        return {
          title: m.name || "",
          imdbId: idStr,
          tmdbId: m.moviedb_id ? String(m.moviedb_id) : ""
        };
      });
  }

  if (typeof globalThis !== "undefined" && globalThis.TMDB_API_KEY) {
    var tmdbType = isTv ? "tv" : "movie";
    return fetch("https://api.themoviedb.org/3/" + tmdbType + "/" + idStr + "?api_key=" + globalThis.TMDB_API_KEY + "&language=de-DE&append_to_response=external_ids")
      .then(function (res) { return res.json(); })
      .then(function (d) {
        return {
          title: d.title || d.name || d.original_title || d.original_name || "",
          imdbId: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || "",
          tmdbId: idStr
        };
      });
  }

  return fetch("https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/" + stremType + "/tmdb:" + idStr + ".json")
    .then(function (res) {
      if (!res.ok) throw new Error("TMDB HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      var m = data && data.meta ? data.meta : {};
      return {
        title: m.name || "",
        imdbId: m.imdb_id || "",
        tmdbId: idStr
      };
    })
    .catch(function () {
      return { title: "", imdbId: "", tmdbId: idStr };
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

function unpackDeanEdwards(html) {
  var m = html.match(/eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([^']+)',\s*(\d+),\s*(\d+),\s*'([^']+)'\.split\('\|'\)/);
  if (!m) return "";
  var p = m[1], a = parseInt(m[2], 10), c = parseInt(m[3], 10), k = m[4].split("|");
  function baseN(num, radix) {
    var chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    if (num === 0) return "0";
    var out = "";
    while (num > 0) {
      out = chars.charAt(num % radix) + out;
      num = Math.floor(num / radix);
    }
    return out;
  }
  while (c--) {
    if (k[c]) {
      p = p.replace(new RegExp("\\b" + baseN(c, a) + "\\b", "g"), k[c]);
    }
  }
  return p;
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

function extractStreamtapeUrl(html) {
  var js = html.match(/getElementById\(["'](?:robot|norobot|ideoooolink)link["']\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)\.substring\((\d+)\)/i);
  if (js) {
    var part = js[1] + js[2].substring(parseInt(js[3], 10));
    if (part.indexOf("//") === 0) return "https:" + part + "&stream=1";
    if (part.indexOf("/") === 0) return "https:/" + part + "&stream=1";
  }
  return null;
}

function extractGenericUrl(html) {
  var unpacked = unpackDeanEdwards(html);
  var pool = html + "\n" + unpacked;
  var m = pool.match(/(https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*)/i) ||
          pool.match(/(https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*)/i);
  return m ? m[1].replace(/\\\//g, "/") : null;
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
        return { url: finalUrl, html: html };
      });
    });
}

function isBlockedHost(url) {
  return /dood|d000d|vide0\.net|dsvplay|ds2play|do7go|mixdrop/i.test(url);
}

function hostName(url) {
  var m = String(url || "").match(/^https?:\/\/(?:www\.)?([^/:?#]+)/i);
  return m ? m[1] : "Stream";
}

function resolveSource(src) {
  var url = src.url;
  if (!url || isBlockedHost(url)) return Promise.resolve(null);

  var langs = src.languages || ["de"];
  var isDe = langs.indexOf("de") !== -1;
  var langLabel = isDe ? "DE" : langs.join("/").toUpperCase();
  var prefix = isDe ? "1. " : "2. ";
  var tag = src.tag ? " · " + src.tag : "";
  var qualityMatch = (src.tag || "").match(/\d{3,4}p/);
  var quality = qualityMatch ? qualityMatch[0] : "HD";

  if (/\.(m3u8|mp4)(\?|$)/i.test(url)) {
    return Promise.resolve({
      name: prefix + "Huhu - Direkt [" + langLabel + "]",
      title: "Direkt [" + langLabel + "]" + tag,
      url: url,
      quality: quality,
      headers: { "User-Agent": UA, "Referer": BASE_URL + "/" }
    });
  }

  return followRedirects(url, BASE_URL + "/", 0)
    .then(function (resObj) {
      var html = resObj.html || "";
      var finalUrl = resObj.url || url;
      if (isBlockedHost(finalUrl)) return null;

      var streamUrl = extractVoeUrl(html) || extractVidozaUrl(html) || extractStreamtapeUrl(html) || extractGenericUrl(html);
      if (!streamUrl) return null;

      var host = hostName(finalUrl);
      return {
        name: prefix + "Huhu - " + host + " [" + langLabel + "]",
        title: host + " [" + langLabel + "]" + tag,
        url: streamUrl,
        quality: quality,
        headers: { "User-Agent": UA, "Referer": finalUrl }
      };
    })
    .catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var isTv = mediaType === "tv" || mediaType === "series";
  if (isTv && (!season || !episode)) return Promise.resolve([]);

  return getMeta(tmdbId, mediaType)
    .then(function (meta) {
      var body = {
        language: "de",
        region: "DE",
        clientVersion: "3.1.0",
        type: isTv ? "series" : "movie",
        ids: { tmdb_id: meta.tmdbId, imdb_id: meta.imdbId },
        name: meta.title
      };
      if (isTv) {
        body.episode = { season: parseInt(season, 10), episode: parseInt(episode, 10) };
      }
      return fetch(BASE_URL + "/mediaurl-source.json", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8", "User-Agent": "MediaUrl/2" },
        body: JSON.stringify(body)
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    })
    .then(function (list) {
      if (!Array.isArray(list)) return [];
      var filtered = list.filter(function (s) {
        return s && s.type === "url" && s.url && !isBlockedHost(s.url);
      });
      filtered.sort(function (a, b) {
        var aDe = (a.languages || ["de"]).indexOf("de") !== -1 ? 0 : 1;
        var bDe = (b.languages || ["de"]).indexOf("de") !== -1 ? 0 : 1;
        return aDe - bDe;
      });
      var toResolve = filtered.slice(0, 10);
      return Promise.all(toResolve.map(resolveSource)).then(function (results) {
        return results.filter(function (s) { return s !== null; });
      });
    })
    .catch(function (err) {
      console.error("[Huhu] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
