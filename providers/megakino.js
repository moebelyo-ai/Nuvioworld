// providers/megakino.js
// TV-kompatibles Nuvio-Plugin für Megakino (megakino21.com -> megakino34.com) – Filme & Serien, keine Abhängigkeiten

var ENTRY_URL = "https://megakino21.com/";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
var resolvedBase = null;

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

function getSession() {
  var basePromise = resolvedBase
    ? Promise.resolve(resolvedBase)
    : fetch(ENTRY_URL, { headers: { "User-Agent": UA } }).then(function (r) {
        resolvedBase = (r.url || ENTRY_URL).replace(/\/+$/, "");
        return resolvedBase;
      });

  return basePromise.then(function (base) {
    return fetch(base + "/index.php?yg=token", { headers: { "User-Agent": UA } })
      .then(function (r) {
        var m = (r.headers.get("set-cookie") || "").match(/yg_token=[^;,\s]+/);
        return { base: base, cookie: m ? m[0] : "" };
      });
  });
}

function resolveLink(url, base) {
  if (!url || /dood|d000d|vide0\.net|dsvplay|ds2play|do7go|mixdrop/i.test(url)) return Promise.resolve(null);
  if (url.indexOf("//") === 0) url = "https:" + url;
  return followRedirects(url, base + "/", 0)
    .then(function (resObj) {
      var streamUrl = extractStream(resObj.html || "");
      if (!streamUrl) return null;
      var host = hostName(resObj.url || url);
      return {
        name: "1. Megakino - " + host + " [DE]",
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

  return Promise.all([getMeta(tmdbId, mediaType), getSession()])
    .then(function (pair) {
      var meta = pair[0];
      var sess = pair[1];
      if (!meta.titles.length) return [];

      var headers = { "User-Agent": UA, "Cookie": sess.cookie, "Content-Type": "application/x-www-form-urlencoded" };
      var body = "do=search&subaction=search&story=" + encodeURIComponent(meta.titles[0]);

      return fetch(sess.base + "/", { method: "POST", headers: headers, body: body })
        .then(function (r) { return r.text(); })
        .then(function (html) {
          var cardRe = /<a[^>]+class=["'][^"']*poster[^"']*grid-item[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<a[^>]+href=["']([^"']+)["'][^>]*class=["'][^"']*poster[^"']*grid-item[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
          var targets = meta.titles.map(norm);
          var m, bestHref = null, bestScore = 0;

          while ((m = cardRe.exec(html)) !== null) {
            var href = m[1] || m[3];
            var inner = m[2] || m[4] || "";
            var h3 = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
            var rawTitle = h3 ? h3[1].replace(/<[^>]+>/g, "").trim() : "";
            var sm = rawTitle.match(/^(.*?)\s*-\s*Staffel\s*(\d+)$/i);
            var sNum = sm ? parseInt(sm[2], 10) : null;
            if (isTv && sNum !== parseInt(season, 10)) continue;
            if (!isTv && sNum !== null) continue;

            var clean = norm(sm ? sm[1] : rawTitle);
            var sc = 0;
            for (var i = 0; i < targets.length; i++) {
              if (clean === targets[i]) sc = Math.max(sc, 3);
              else if (targets[i].length > 3 && (clean.indexOf(targets[i]) !== -1 || targets[i].indexOf(clean) !== -1)) sc = Math.max(sc, 1);
            }
            if (sc > bestScore) { bestScore = sc; bestHref = href; }
          }

          if (!bestHref) return [];
          var pageUrl = bestHref.indexOf("http") === 0 ? bestHref : (sess.base + "/" + bestHref.replace(/^\/+/, ""));

          return fetch(pageUrl, { headers: { "User-Agent": UA, "Cookie": sess.cookie } })
            .then(function (r) { return r.text(); })
            .then(function (pHtml) {
              var links = [];
              var seen = {};
              if (isTv) {
                var selRe = new RegExp('<select[^>]+id=["\']ep' + parseInt(episode, 10) + '["\'][^>]*>([\\s\\S]*?)<\\/select>', "i");
                var selMatch = pHtml.match(selRe);
                if (selMatch) {
                  var optRe = /value=["'](https?:\/\/[^"']+|\/\/[^"']+)["']/gi;
                  var om;
                  while ((om = optRe.exec(selMatch[1])) !== null) {
                    if (!seen[om[1]]) { seen[om[1]] = true; links.push(om[1]); }
                  }
                }
              } else {
                var ifrRe = /<iframe[^>]+(?:data-src|src)=["'](https?:\/\/[^"']+|\/\/[^"']+)["']/gi;
                var im;
                while ((im = ifrRe.exec(pHtml)) !== null) {
                  if (!seen[im[1]]) { seen[im[1]] = true; links.push(im[1]); }
                }
              }
              return Promise.all(links.slice(0, 8).map(function (l) { return resolveLink(l, sess.base); }))
                .then(function (res) { return res.filter(function (x) { return x !== null; }); });
            });
        });
    })
    .catch(function (err) {
      console.error("[Megakino] Error:", err && err.message ? err.message : err);
      return [];
    });
}

module.exports = { getStreams: getStreams };
