// providers/movie2k.js
// TV-kompatibles Nuvio-Plugin für Movie2k (movie2k.ch) – Filme & Serien, keine externen Abhängigkeiten

var BASE_URL = "https://movie2k.ch";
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
        return { titles: m.name ? [m.name] : [], year: y || null };
      });
  }

  if (typeof globalThis !== "undefined" && globalThis.TMDB_API_KEY) {
    return fetch("https://api.themoviedb.org/3/" + tmdbType + "/" + idStr + "?api_key=" + globalThis.TMDB_API_KEY + "&language=de-DE")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var titles = [];
        if (d.title || d.name) titles.push(d.title || d.name);
        if (d.original_title || d.original_name) titles.push(d.original_title || d.original_name);
        var date = d.release_date || d.first_air_date || "";
        return {
          titles: titles.filter(function (t, i, a) { return t && a.indexOf(t) === i; }),
          year: date ? parseInt(date.slice(0, 4), 10) : null
        };
      });
  }

  return fetch("https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/" + stremType + "/tmdb:" + idStr + ".json")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var m = d && d.meta ? d.meta : {};
      var y = m.releaseInfo ? parseInt(String(m.releaseInfo).slice(0, 4), 10) : null;
      return { titles: m.name ? [m.name] : [], year: y || null };
    })
    .catch(function () { return { titles: [], year: null }; });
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
  var gen = pool.match(/(https?:\/\/[^\s"'<>\\\[\]]+\.m3u8[^\s"'<>\\\[\]]*)/i) ||
            pool.match(/(https?:\/\/[^\s"'<>\\\[\]]+\.mp4[^\s"'<>\\\[\]]*)/i);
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
  return followRedirects(url, BASE_URL + "/", 0)
    .then(function (resObj) {
      var streamUrl = extractStream(resObj.html || "");
      if (!streamUrl) return null;
      var host = hostName(resObj.url || url);
      return {
        name: "1. Movie2k - " + host + " [DE]",
        title: host + " [DE]",
        url: streamUrl,
        quality: "HD",
        headers: { "User-Agent": UA, "Referer": resObj.url || url }
      };
    })
    .catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var isTv = mediaType === "tv" || mediaType === "series";
  if (isTv && (!season || !episode)) return Promise.resolve([]);

  return getMeta(tmdbId, mediaType)
    .then(function (meta) {
      if (!meta.titles.length) return [];
      var type = isTv ? "tvseries" : "movies";
      var q = meta.titles[0];
      var browseUrl = BASE_URL + "/data/browse/?lang=2&keyword=" + encodeURIComponent(q) + "&type=" + type + "&order_by=views&page=1&limit=30";

      return fetch(browseUrl, { headers: { "User-Agent": UA, "Referer": BASE_URL + "/" } })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var movies = d && d.movies ? d.movies : [];
          var targets = meta.titles.map(norm);
          var hit = null;
          var bestScore = 0;

          for (var i = 0; i < movies.length; i++) {
            var m = movies[i];
            var mt = String(m.title || "").match(/^(.*?)\s*[-–—]\s*Staffel\s*(\d+)\s*$/i);
            var cleanTitle = norm(mt ? mt[1] : m.title);
            var sNum = mt ? parseInt(mt[2], 10) : null;
            if (isTv && sNum !== parseInt(season, 10)) continue;
            if (!isTv && sNum !== null) continue;

            var sc = 0;
            for (var j = 0; j < targets.length; j++) {
              if (cleanTitle === targets[j]) sc = Math.max(sc, 3);
              else if (targets[j].length > 3 && (cleanTitle.indexOf(targets[j]) !== -1 || targets[j].indexOf(cleanTitle) !== -1)) sc = Math.max(sc, 1);
            }
            if (sc === 0) continue;
            if (!isTv && meta.year && m.year) {
              var diff = Math.abs(parseInt(m.year, 10) - meta.year);
              if (diff === 0) sc += 2;
              else if (diff === 1) sc += 1;
            }
            if (sc > bestScore) { bestScore = sc; hit = m; }
          }
          if (!hit || !hit._id) return [];

          return fetch(BASE_URL + "/data/watch/?_id=" + encodeURIComponent(hit._id), {
            headers: { "User-Agent": UA, "Referer": BASE_URL + "/" }
          })
            .then(function (r) { return r.json(); })
            .then(function (w) {
              var streams = (w && w.streams ? w.streams : []).filter(function (s) {
                return s && s.stream && !s.deleted;
              });
              if (isTv) {
                streams = streams.filter(function (s) { return parseInt(s.e, 10) === parseInt(episode, 10); });
              }
              var seen = {};
              var voeLinks = [];
              var goodLinks = [];
              var others = [];
              for (var k = streams.length - 1; k >= 0; k--) {
                var u = streams[k].stream;
                if (u.indexOf("//") === 0) u = "https:" + u;
                if (u.indexOf("http") !== 0 || seen[u]) continue;
                seen[u] = true;
                if (/dood|d000d|vide0\.net|dsvplay|ds2play|do7go|mixdrop/i.test(u)) continue;
                if (/voe\.|vidoza|videzz/i.test(u)) voeLinks.push(u);
                else if (/supervideo|dr0pstream|dropload|vidmoly|filemoon|streamtape/i.test(u)) goodLinks.push(u);
                else others.push(u);
              }
              var toResolve = voeLinks.concat(goodLinks, others).slice(0, 8);
              return Promise.all(toResolve.map(resolveLink)).then(function (res) {
                return res.filter(function (x) { return x !== null; });
              });
            });
        });
    })
    .catch(function (err) {
      console.error("[Movie2k] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
