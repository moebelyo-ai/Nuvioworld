// providers/serienstream.js
// TV-kompatibles Nuvio-Plugin für SerienStream (serienstream.to) – ohne externe Abhängigkeiten

var BASE_URL = "https://serienstream.to";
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

function fetchText(url, options) {
  var opts = Object.assign({ headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9" } }, options || {});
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

  if (typeof globalThis !== "undefined" && globalThis.TMDB_API_KEY) {
    return fetch("https://api.themoviedb.org/3/tv/" + idStr + "?api_key=" + globalThis.TMDB_API_KEY + "&language=de-DE")
      .then(function (res) { return res.json(); })
      .then(function (d) { return d && (d.name || d.original_name) ? (d.name || d.original_name) : null; });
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
            return data.titles.de || data.titles.en || data.titles["x-jat"] || null;
          }
          return null;
        });
    });
}

function findSlugBySearch(title) {
  var target = title.toLowerCase().replace(/[^a-z0-9]/g, "");
  var url = BASE_URL + "/suche?term=" + encodeURIComponent(title) + "&tab=shows";
  return fetchText(url, { headers: { "User-Agent": UA, "Referer": BASE_URL + "/suche" } })
    .then(function (html) {
      var regex = /<a[^>]+href=["'](\/serie\/[^"']+)["'][^>]*class=["'][^"']*show-cover[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
      var match;
      var fallback = null;
      while ((match = regex.exec(html)) !== null) {
        var path = match[1];
        var altMatch = match[2].match(/alt=["']([^"']+)["']/i);
        var name = altMatch ? altMatch[1] : path.replace(/^\/serie\//, "");
        var nameClean = name.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (nameClean === target) return path;
        if (!fallback && (nameClean.indexOf(target) !== -1 || target.indexOf(nameClean) !== -1)) {
          fallback = path;
        }
      }
      if (fallback) return fallback;
      var anyMatch = html.match(/href=["'](\/serie\/[^"'/]+)["']/i);
      return anyMatch ? anyMatch[1] : null;
    })
    .catch(function () { return null; });
}

function getEpisodeHtml(title, season, episode) {
  var directSlug = "/serie/" + slugify(title);
  var directUrl = BASE_URL + directSlug + "/staffel-" + season + "/episode-" + episode;

  return fetch(directUrl, { headers: { "User-Agent": UA } }).then(function (res) {
    if (res.ok) return res.text().then(function (html) { return { url: directUrl, html: html }; });

    return findSlugBySearch(title).then(function (slugPath) {
      if (!slugPath) return null;
      var altUrl = BASE_URL + slugPath + "/staffel-" + season + "/episode-" + episode;
      return fetch(altUrl, { headers: { "User-Agent": UA } }).then(function (altRes) {
        if (!altRes.ok) return null;
        return altRes.text().then(function (html) { return { url: altUrl, html: html }; });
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
  var m = html.match(/id=["'](?:robot|norobot|ideoooolink)link["'][^>]*>([^<]+)<\/div>/i);
  var js = html.match(/getElementById\(["'](?:robot|norobot|ideoooolink)link["']\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)\.substring\((\d+)\)/i);
  if (js) {
    var part = js[1] + js[2].substring(parseInt(js[3], 10));
    if (part.indexOf("//") === 0) return "https:" + part + "&stream=1";
    if (part.indexOf("/") === 0) return "https:/" + part + "&stream=1";
  }
  if (m && m[1] && m[1].indexOf("get_video") !== -1) {
    return "https:/" + m[1].trim() + "&stream=1";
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

function detectLang(text, langId) {
  if (langId === "1") return "GerDub";
  if (langId === "3") return "GerSub";
  if (langId === "2") return "EngSub";
  if (/german\.subbed|gersub|untertitel/i.test(text)) return "GerSub";
  if (/english|engsub|englisch/i.test(text)) return "EngSub";
  if (/german|gerdub|deutsch|synchron/i.test(text)) return "GerDub";
  return "DE";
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

function resolvePlayUrl(playUrl, hosterName, langLabel, epUrl) {
  var fullUrl = playUrl.indexOf("http") === 0 ? playUrl : (BASE_URL + playUrl);
  return followRedirects(fullUrl, epUrl || (BASE_URL + "/"), 0)
    .then(function (resObj) {
      var html = resObj.html || "";
      var finalUrl = resObj.url || fullUrl;
      if (finalUrl.indexOf(BASE_URL) === 0) return null;

      var prefix = langLabel === "GerDub" ? "1. " : (langLabel === "GerSub" ? "2. " : "3. ");
      var hostClean = hosterName || "Stream";

      var voeUrl = extractVoeUrl(html);
      if (voeUrl) {
        return {
          name: prefix + "Serienstream - VOE [" + langLabel + "]",
          title: "VOE [" + langLabel + "]",
          url: voeUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var vidUrl = extractVidozaUrl(html);
      if (vidUrl) {
        return {
          name: prefix + "Serienstream - Vidoza [" + langLabel + "]",
          title: "Vidoza [" + langLabel + "]",
          url: vidUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var stUrl = extractStreamtapeUrl(html);
      if (stUrl) {
        return {
          name: prefix + "Serienstream - Streamtape [" + langLabel + "]",
          title: "Streamtape [" + langLabel + "]",
          url: stUrl,
          quality: "HD",
          headers: { "User-Agent": UA, "Referer": finalUrl }
        };
      }

      var genUrl = extractGenericUrl(html);
      if (genUrl) {
        return {
          name: prefix + "Serienstream - " + hostClean + " [" + langLabel + "]",
          title: hostClean + " [" + langLabel + "]",
          url: genUrl,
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
    .then(function (epObj) {
      if (!epObj || !epObj.html) return [];
      var html = epObj.html;
      var epUrl = epObj.url;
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

        var provMatch = fullTag.match(/data-provider-name=["']([^"']+)["']/i);
        var hoster = provMatch ? provMatch[1] : (innerText || "Hoster");
        if (hoster === "Provider") continue;

        var langIdMatch = fullTag.match(/data-language-id=["']([^"']+)["']/i);
        var langLabelMatch = fullTag.match(/data-language-label=["']([^"']+)["']/i);
        var lang = detectLang((langLabelMatch ? langLabelMatch[1] : "") + " " + fullTag + " " + innerText, langIdMatch ? langIdMatch[1] : "");

        items.push({ playUrl: playUrl, hoster: hoster, lang: lang });
      }

      var preferred = items.filter(function (it) {
        return /voe|vidoza|videzz|vidmoly|filemoon|streamtape/i.test(it.hoster);
      });
      var toResolve = (preferred.length > 0 ? preferred : items).slice(0, 8);

      return Promise.all(toResolve.map(function (it) {
        return resolvePlayUrl(it.playUrl, it.hoster, it.lang, epUrl);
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
      console.error("[Serienstream] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
