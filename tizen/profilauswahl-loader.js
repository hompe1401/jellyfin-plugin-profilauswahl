/*
 * Profilauswahl-Loader für die Samsung-TV-App (jellyfin-tizen).
 *
 * Die TV-App bringt ihre eigene Jellyfin-Oberfläche mit. Dieser kleine Loader wird beim Bauen
 * der App in deren index.html eingefügt. Er wartet, bis ein Server verbunden ist, und lädt dann
 * das eigentliche Profilauswahl-Script vom Server (/Profilauswahl/ClientScript).
 * Dadurch kommen Verbesserungen am Plugin automatisch auf den Fernseher, ohne die App neu zu bauen.
 */
(function () {
  'use strict';

  var loadedFrom = null;

  function serverAddress() {
    var creds;
    try { creds = JSON.parse(window.localStorage.getItem('jellyfin_credentials') || '{}') || {}; } catch (e) { return null; }
    var servers = creds.Servers || [];
    var best = null;
    for (var i = 0; i < servers.length; i++) {
      var s = servers[i];
      var addr = s.ManualAddress || s.LocalAddress || s.RemoteAddress;
      if (!addr) continue;
      if (!best || (s.DateLastAccessed || 0) > (best.DateLastAccessed || 0)) {
        best = { addr: addr, DateLastAccessed: s.DateLastAccessed };
      }
    }
    return best ? best.addr.replace(/\/+$/, '') : null;
  }

  function load(addr) {
    if (loadedFrom === addr || window.__profilauswahl) return;
    loadedFrom = addr;
    var src = addr + '/Profilauswahl/ClientScript?v=' + Math.floor(new Date().getTime() / 3600000);
    window.__profilauswahlSrc = src;
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onerror = function () {
      // Server nicht erreichbar oder Plugin nicht installiert: später erneut versuchen
      loadedFrom = null;
      if (s.parentNode) s.parentNode.removeChild(s);
    };
    document.body.appendChild(s);
  }

  function check() {
    if (window.__profilauswahl) return;
    var addr = serverAddress();
    if (addr) load(addr);
  }

  function start() {
    check();
    // Solange noch kein Server verbunden ist (erster Start), regelmäßig nachsehen
    var timer = setInterval(function () {
      if (window.__profilauswahl) { clearInterval(timer); return; }
      check();
    }, 3000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
