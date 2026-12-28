// providers/aniworld.js (HTML-Inspektor fuer neues AniWorld-Design)
const BASE_URL = "https://aniworld.to";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function card(label, text) {
  return {
    name: label + ": " + String(text || "nichts").replace(/\s+/g, " ").slice(0, 220),
    title: label,
    url: "https://example.com/debug.m3u8",
    quality: "INFO"
  };
}

function getStreams(tmdbId, mediaType, season, episode) {
  var epUrl = BASE_URL + "/anime/stream/one-piece/staffel-" + season + "/episode-" + episode;
  return fetch(epUrl, { headers: { "User-Agent": UA } })
    .then(function (res) { return res.text(); })
    .then(function (html) {
      var out = [];

      // 1. Iframe suchen
      var iframe = html.match(/<iframe[^>]+>/i);
      out.push(card("IFRAME", iframe ? iframe[0] : "kein iframe"));

      // 2. data-Attribute rund um VOE/Vidoza suchen
      var dataMatches = html.match(/<[^>]*(?:data-play|data-url|data-link|data-embed|data-provider|data-host|onclick)[^>]*>/gi) || [];
      out.push(card("DATA-TAGS (" + dataMatches.length + ")", dataMatches.slice(0, 2).join(" | ")));

      // 3. Zweites Vorkommen von VOE (meist der Hoster-Button)
      var idx1 = html.indexOf("VOE");
      var idx2 = idx1 !== -1 ? html.indexOf("VOE", idx1 + 10) : -1;
      if (idx2 !== -1) {
        out.push(card("VOE-BTN", html.slice(Math.max(0, idx2 - 140), idx2 + 80)));
      } else {
        out.push(card("VOE-BTN", "kein 2. VOE"));
      }

      return out;
    })
    .catch(function (err) {
      return [card("ERR", err && err.message ? err.message : err)];
    });
}

module.exports = { getStreams: getStreams };
