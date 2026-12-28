// providers/filmpalast.js
// TV-kompatibles Nuvio-Plugin für FilmPalast (filmpalast.to) – Filme & Serien, keine externen Abhängigkeiten

var BASE_URL = "https://filmpalast.to";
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

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function pad2(n) {
  var s = String(n);
  return s.length < 2 ? "0" + s : s;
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
        return { titles: m.name ? [m.name] : [] };
      });
  }

  if (typeof globalThis !== "undefined" && globalThis.TMDB_API_KEY) {
    return fetch("https://api.themoviedb.org/3/" + tmdbType + "/" + idStr + "?api_key=" + globalThis.TMDB_API_KEY + "&language=de-DE")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var titles = [];
        if (d.title || d.name) titles.push(d.title || d.name);
        if (d.original_title || d.original_name) titles.push(d.original_title || d.original_name);
        return { titles: titles.filter(function (t, i, a) { return t && a.indexOf(t) === i; }) };
      });
  }

  return fetch("https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/" + stremType + "/tmdb:" + idStr + ".json")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var m = d && d.meta ? d.meta : {};
      return { titles: m.name ? [m.name] : [] };
    })
    .catch(function () { return { titles: [] }; });
}

function decodeVoePayload(encoded) {
  try {
    var s = encoded.replace(/[a-zA-Z]/g, function (c) {
      var base = c <= "Z" ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
    });
    var junk = ["@$", "^^", "~@", "%?", "*~", "!!", "#&"];
    for (var i = 0; i < junk.length; i++) s = s.split(junk[i]).join("");
    s = b64Decode(s);
    var shifted = "";
    for (var j = 0; j < s.length; j++) shifted += String.fromCharCode(s.charCodeAt(j) - 3);
    var rev = shifted.split("").reverse().join("");
    var obj = JSON.parse(b64Decode(rev));
    return obj.source || obj.hls || obj.direct_access_url || null;
  } catch (e) { return null; }
}

function unpackDeanEdwards(html) {
  var re = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('((?:[^'\\]|\\.)+)',\s*(\d+),\s*(\d+),\s*'((?:[^'\\]|\\.)+)'\.split\('\|'\)/g;
  var m, out = "";
  function baseN(num, radix) {
    var chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    if (num === 0) return "0";
    var s = "";
    while (num > 0) { s = chars.charAt(num % radix) + s; num = Math.floor(num / radix); }
    return s;
  }
  while ((m = re.exec(html)) !== null) {
    var p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
    var a = parseInt(m[2], 10), c = parseInt(m[3], 10), k = m[4].split("|");
    while (c--) { if (k[c]) p = p.replace(new RegExp("\\b" + baseN(c, a) + "\\b", "g"), k[c]); }
    out += "\n" + p;
  }
  return out;
}

function extractStream(html) {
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
  var stJs = html.match(/getElementById\(["'](?:robot|norobot|ideoooolink)link["']\)\.innerHTML\s*=\s*['"]([^'"]+)['"]\s*\+\s*\(['"]([^'"]+)['"]\)\.substring\((\d+)\)/i);
  if (stJs) {
    var part = stJs[1] + stJs[2].substring(parseInt(stJs[3], 10));
    if (part.indexOf("//") === 0) return "https:" + part + "&stream=1";
    if (part.indexOf("/") === 0) return "https:/" + part + "&stream=1";
  }
  var vid = html.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
            html.match(/<source[^>]+src=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
  if (vid) return vid[1];
  var pool = html + "\n" + unpackDeanEdwards(html);
  var gen = pool.match(/(https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*)/i) ||
            pool.match(/(https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*)/i);
  return gen ? gen[1].replace(/\\\//g, "/") : null;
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

function hostName(url) {
  var m = String(url || "").match(/^https?:\/\/(?:www\.)?([^/:?#]+)/i);
  return m ? m[1] : "Stream";
}

function resolveLink(url) {
  if (!url || /dood|d000d|vide0\.net|dsvplay|ds2play|do7go|mixdrop/i.test(url)) return Promise.resolve(null);
  return followRedirects(url, BASE_URL + "/", 0)
    .then(function (resObj) {
      var streamUrl = extractStream(resObj.html || "");
      if (!streamUrl) return null;
      var host = hostName(resObj.url || url);
      return {
        name: "1. FilmPalast - " + host + " [DE]",
        title: host + " [DE]",
        url: streamUrl,
        quality: "HD",
        headers: { "User-Agent": UA, "Referer": resObj.url || url }
      };
    })
    .catch(function () { return null; });
}

function findPage(titles, isTv, season, episode) {
  var tag = isTv ? (" S" + pad2(season) + "E" + pad2(episode)) : "";
  var q = titles[0] + tag;
  return fetch(BASE_URL + "/search/title/" + encodeURIComponent(q), { headers: { "User-Agent": UA } })
    .then(function (r) { return r.text(); })
    .then(function (html) {
      var re = /<h2[^>]*>\s*<a[^>]+href=["']([^"']+\/stream\/[^"']+)["'][^>]*title=["']([^"']+)["']/gi;
      var targets = titles.map(norm);
      var match;
      var fallback = null;
      while ((match = re.exec(html)) !== null) {
        var href = match[1];
        var rawTitle = match[2];
        var url = href.indexOf("http") === 0 ? href : ("https:" + href.replace(/^https?:/, ""));
        var se = rawTitle.match(/^(.*?)\s+S(\d+)E(\d+)$/i);
        if (isTv) {
          if (!se || parseInt(se[2], 10) !== parseInt(season, 10) || parseInt(se[3], 10) !== parseInt(episode, 10)) continue;
        } else {
          if (se) continue;
        }
        var clean = norm(se ? se[1] : rawTitle);
        for (var i = 0; i < targets.length; i++) {
          if (clean === targets[i]) return url;
          if (!fallback && targets[i].length > 3 && (clean.indexOf(targets[i]) !== -1 || targets[i].indexOf(clean) !== -1)) {
            fallback = url;
          }
        }
      }
      return fallback;
    });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var isTv = mediaType === "tv" || mediaType === "series";
  if (isTv && (!season || !episode)) return Promise.resolve([]);

  return getMeta(tmdbId, mediaType)
    .then(function (meta) {
      if (!meta.titles.length) return null;
      return findPage(meta.titles, isTv, season, episode);
    })
    .then(function (pageUrl) {
      if (!pageUrl) return [];
      return fetch(pageUrl, { headers: { "User-Agent": UA } })
        .then(function (r) { return r.text(); })
        .then(function (html) {
          var links = [];
          var seen = {};
          var re = /(?:data-player-url|href)=["'](https?:\/\/[^"']+)["']/gi;
          var m;
          while ((m = re.exec(html)) !== null) {
            var u = m[1];
            if (u.indexOf("filmpalast.to") !== -1 || seen[u]) continue;
            if (/voe|vidoza|videzz|streamtape|supervideo|vidmoly|filemoon|firestream|bigwarp|dropload/i.test(u)) {
              seen[u] = true;
              links.push(u);
            }
          }
          return Promise.all(links.slice(0, 8).map(resolveLink)).then(function (res) {
            return res.filter(function (x) { return x !== null; });
          });
        });
    })
    .catch(function (err) {
      console.error("[FilmPalast] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
