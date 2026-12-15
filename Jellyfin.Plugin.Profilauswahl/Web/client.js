/*
 * Profilauswahl – Client für die Jellyfin-Weboberfläche und die Samsung-TV-App (Tizen).
 *
 * Wird vom Server unter /Profilauswahl/ClientScript ausgeliefert und
 *  - im Browser über die (vom Plugin angepasste) index.html geladen,
 *  - in der TV-App über profilauswahl-loader.js geladen.
 *
 * Bewusst in ES5 geschrieben (ältere Samsung-TVs haben sehr alte Browser-Engines).
 */
(function () {
  'use strict';

  if (window.__profilauswahl) return;

  // ---------------------------------------------------------------- Umgebung
  var scriptSrc = (document.currentScript && document.currentScript.src) || window.__profilauswahlSrc || '';
  var api = scriptSrc.replace(/\/Profilauswahl\/ClientScript.*$/i, '');
  if (!api || api === scriptSrc) {
    api = window.location.origin + window.location.pathname.replace(/\/web(\/.*)?$/i, '');
  }

  var VERSION = '1.3.0';
  var ACCOUNT_KEY = 'profilauswahl_account';
  var DEVICE_KEY = 'profilauswahl_deviceId';
  var STARTED_KEY = 'profilauswahl_started';
  var DISMISSED_KEY = 'profilauswahl_dismissed';
  var ua = navigator.userAgent;
  var isTv = typeof window.tizen !== 'undefined' || /Tizen|SMART-TV|SmartTV|Web0S/i.test(ua);
  var COLORS = ['#e50914', '#0080ff', '#f5a623', '#2bb673', '#9b59b6', '#e67e22', '#1abc9c', '#d35400'];

  var settings = { ShowOnStartTv: true, ShowOnStartWeb: false };
  var serverInfo = null;
  var account = loadAccount();
  var overlay = null;
  var view = null;
  var qcTimer = null;
  var pinValue = '';
  var pinProfile = null;

  window.__profilauswahl = { open: function () { openPicker(); }, api: api };

  // ---------------------------------------------------------------- Hilfen
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch (e) { /* */ } }
  function sessionGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* */ } }

  function loadAccount() {
    try { return JSON.parse(storageGet(ACCOUNT_KEY) || 'null'); } catch (e) { return null; }
  }

  function saveAccount(a) {
    account = a;
    storageSet(ACCOUNT_KEY, a ? JSON.stringify(a) : null);
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function accountDeviceId() {
    var id = storageGet(DEVICE_KEY);
    if (!id) {
      id = 'profilauswahl-' + Math.random().toString(36).slice(2) + new Date().getTime().toString(36);
      storageSet(DEVICE_KEY, id);
    }
    return id;
  }

  // Geräte-Infos genau so, wie sie die Jellyfin-App selbst verwendet
  function appDevice() {
    var info = { id: null, name: null, app: null, version: null };
    var host = window.NativeShell && window.NativeShell.AppHost;
    if (host) {
      try { info.id = host.deviceId(); } catch (e) { /* */ }
      try { info.name = host.deviceName(); } catch (e) { /* */ }
      try { info.app = host.appName(); } catch (e) { /* */ }
      try { info.version = host.appVersion(); } catch (e) { /* */ }
    }
    if (!info.id) {
      info.id = storageGet('_deviceId2');
      if (!info.id) {
        info.id = window.btoa ? btoa([ua, new Date().getTime()].join('|')).replace(/=/g, '1') : String(new Date().getTime());
        storageSet('_deviceId2', info.id);
      }
    }
    if (!info.name) {
      if (/Edg\//.test(ua)) info.name = 'Edge';
      else if (/OPR\//.test(ua)) info.name = 'Opera';
      else if (/Firefox\//.test(ua)) info.name = 'Firefox';
      else if (/Chrome\//.test(ua)) info.name = 'Chrome';
      else if (/Safari\//.test(ua)) info.name = 'Safari';
      else info.name = 'Web Browser';
    }
    if (!info.app) info.app = 'Jellyfin Web';
    if (!info.version) info.version = (serverInfo && serverInfo.Version) || '10.11.0';
    return info;
  }

  function authHeader(token) {
    var h = 'MediaBrowser Client="Profilauswahl", Device="' + appDevice().name.replace(/"/g, '') +
      '", DeviceId="' + accountDeviceId() + '", Version="' + VERSION + '"';
    if (token) h += ', Token="' + token + '"';
    return h;
  }

  function request(method, path, body, token) {
    var opts = { method: method, headers: { 'Authorization': authHeader(token), 'Accept': 'application/json' } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(api + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var err = new Error((data && (data.message || data.Message)) || ('Fehler ' + r.status));
          err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  function webCredentials() {
    try { return JSON.parse(storageGet('jellyfin_credentials') || '{}') || {}; } catch (e) { return {}; }
  }

  function currentWebServer() {
    var creds = webCredentials();
    var servers = creds.Servers || [];
    for (var i = 0; i < servers.length; i++) {
      if (serverInfo && servers[i].Id === serverInfo.Id && servers[i].AccessToken) return servers[i];
    }
    return null;
  }

  function currentWebUserId() {
    var s = currentWebServer();
    return s ? s.UserId : null;
  }

  function sameId(a, b) {
    return !!a && !!b && String(a).replace(/-/g, '').toLowerCase() === String(b).replace(/-/g, '').toLowerCase();
  }

  // Ist in der Jellyfin-Oberfläche gerade das Haushalts-Konto selbst angemeldet (statt eines Profils)?
  function webIsHousehold() {
    return !!(account && account.token && sameId(currentWebUserId(), account.userId));
  }

  // ---------------------------------------------------------------- Styles
  function injectStyles() {
    if (document.getElementById('pa-styles')) return;
    var css =
      '#pa-overlay{position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483000;background:#101010;color:#f2f2f2;' +
      'font-family:"Noto Sans",-apple-system,"Segoe UI",Roboto,sans-serif;overflow:auto;-webkit-user-select:none;user-select:none;}' +
      '#pa-overlay *{box-sizing:border-box;}' +
      '.pa-wrap{min-height:100%;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column;' +
      '-webkit-align-items:center;align-items:center;-webkit-justify-content:center;justify-content:center;padding:4vh 4vw;text-align:center;}' +
      '.pa-title{font-size:3.2em;font-weight:500;margin:0 0 1.2em;}' +
      '.pa-sub{color:#9a9a9a;font-size:1.1em;margin:.4em 0;}' +
      '.pa-error{color:#ff6b6b;min-height:1.4em;margin:1em 0 0;font-size:1.1em;}' +
      '.pa-profiles{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;-webkit-justify-content:center;justify-content:center;max-width:1400px;}' +
      '.pa-profile{background:none;border:0;color:#9a9a9a;cursor:pointer;margin:0 1.2em 1.6em;padding:0;font-size:1.3em;outline:none;font-family:inherit;}' +
      '.pa-avatar{width:9em;height:9em;border-radius:.6em;overflow:hidden;position:relative;margin:0 auto .6em;border:.2em solid transparent;' +
      'font-size:1em;-webkit-transition:-webkit-transform .15s;transition:transform .15s,border-color .15s;}' +
      '.pa-avatar span.pa-initial{display:block;line-height:4.4em;font-size:2em;font-weight:600;color:#fff;}' +
      '.pa-avatar img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;}' +
      '.pa-lock{position:absolute;right:.4em;bottom:.4em;width:1.8em;height:1.8em;border-radius:50%;background:rgba(0,0,0,.7);line-height:1.8em;font-size:.8em;}' +
      '.pa-current .pa-avatar:after{content:"";position:absolute;left:0;right:0;bottom:0;height:.35em;background:#00a4dc;}' +
      '.pa-profile:focus,.pa-profile:hover{color:#fff;}' +
      '.pa-profile:focus .pa-avatar,.pa-profile:hover .pa-avatar{border-color:#fff;-webkit-transform:scale(1.07);transform:scale(1.07);}' +
      '.pa-btn{display:inline-block;background:transparent;border:2px solid #555;color:#bbb;padding:.6em 1.6em;border-radius:.3em;margin:.4em;font-size:1.05em;cursor:pointer;font-family:inherit;outline:none;}' +
      '.pa-btn:focus,.pa-btn:hover{border-color:#fff;color:#fff;background:rgba(255,255,255,.08);}' +
      '.pa-btn.pa-primary{background:#00a4dc;border-color:#00a4dc;color:#fff;}' +
      '.pa-btn.pa-primary:focus,.pa-btn.pa-primary:hover{background:#18b8f0;border-color:#fff;}' +
      '.pa-footer{margin-top:2.2em;}' +
      '.pa-form{width:26em;max-width:90vw;text-align:left;}' +
      '.pa-input{display:block;width:100%;margin:0 0 .8em;padding:.7em .9em;font-size:1.15em;border-radius:.3em;border:2px solid #333;background:#1c1c1c;color:#f2f2f2;font-family:inherit;outline:none;}' +
      '.pa-input:focus{border-color:#00a4dc;}' +
      '.pa-form .pa-btn{display:block;width:100%;margin:.5em 0;}' +
      '.pa-code{font-size:4em;letter-spacing:.25em;font-weight:600;margin:.3em 0;color:#fff;}' +
      '.pa-pin{font-size:2.6em;letter-spacing:.5em;min-height:1.4em;margin:.2em 0 .6em;}' +
      '.pa-pad{width:17em;margin:0 auto;font-size:1.2em;}' +
      '.pa-pad .pa-btn{width:5em;height:2.6em;margin:.3em;padding:0;font-size:1em;}' +
      '@media (max-width:700px){.pa-title{font-size:2em}.pa-avatar{width:6.5em;height:6.5em}.pa-avatar span.pa-initial{line-height:3.15em}.pa-profile{margin:0 .6em 1.2em;font-size:1.1em}}' +
      '.headerProfilauswahlButton .pa-hicon{display:inline-block;width:1.5em;height:1.5em;vertical-align:middle;}';
    var style = document.createElement('style');
    style.id = 'pa-styles';
    style.appendChild(document.createTextNode(css));
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------------------------------------------------------------- Overlay
  function ensureOverlay() {
    injectStyles();
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'pa-overlay';
      overlay.setAttribute('role', 'dialog');
      document.body.appendChild(overlay);
      window.addEventListener('keydown', onKey, true);
    }
    overlay.style.display = 'block';
    if (isTv) {
      overlay.style.fontSize = '20px';
    }
    return overlay;
  }

  function closeOverlay() {
    stopQuickConnect();
    if (overlay) {
      window.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
    }
    view = null;
  }

  function render(html, name, focusSelector) {
    ensureOverlay();
    view = name;
    overlay.innerHTML = '<div class="pa-wrap">' + html + '</div>';
    setTimeout(function () {
      var el = (focusSelector && overlay && overlay.querySelector(focusSelector)) || firstFocusable();
      if (el) el.focus();
    }, 30);
  }

  function $(sel) { return overlay ? overlay.querySelector(sel) : null; }

  function on(sel, evt, fn) {
    var el = $(sel);
    if (el) el.addEventListener(evt, fn);
  }

  function setError(msg) {
    var el = $('.pa-error');
    if (el) el.textContent = msg || '';
  }

  // ---------------------------------------------------------------- Ansichten
  function openPicker() {
    sessionSet(STARTED_KEY, '1');
    if (account && account.token) {
      showProfiles();
    } else {
      showLogin('');
    }
  }

  function showLogin(message) {
    stopQuickConnect();
    var html =
      '<h1 class="pa-title">Haushalts-Konto</h1>' +
      '<p class="pa-sub">Einmal mit dem Haushalts-Konto anmelden, danach nur noch Profil auswählen.</p>' +
      '<form class="pa-form" autocomplete="on" style="margin-top:1.5em">' +
      '<button type="button" class="pa-btn pa-primary pa-f pa-qc" style="display:none">Mit Code anmelden (Quick Connect)</button>' +
      '<input class="pa-input pa-f pa-user" name="username" autocomplete="username" placeholder="Benutzername" autocapitalize="off">' +
      '<input class="pa-input pa-f pa-pass" name="password" type="password" autocomplete="current-password" placeholder="Passwort">' +
      '<button type="submit" class="pa-btn pa-f">Anmelden</button>' +
      '<button type="button" class="pa-btn pa-f pa-cancel">Abbrechen</button>' +
      '</form>' +
      '<p class="pa-error"></p>';
    render(html, 'login', isTv ? '.pa-qc' : '.pa-user');
    setError(message);

    request('GET', '/QuickConnect/Enabled').then(function (enabled) {
      var b = $('.pa-qc');
      if (enabled && b) {
        b.style.display = 'block';
        if (isTv && view === 'login') b.focus();
      }
    }).catch(function () { /* egal */ });

    on('.pa-qc', 'click', startQuickConnect);
    on('.pa-cancel', 'click', function () { dismiss(); });
    on('.pa-form', 'submit', function (e) {
      e.preventDefault();
      setError('');
      request('POST', '/Users/AuthenticateByName', { Username: $('.pa-user').value, Pw: $('.pa-pass').value })
        .then(onAccountLogin)
        .catch(function (err) {
          setError(err.status === 401 ? 'Benutzername oder Passwort falsch.' : err.message);
        });
    });
  }

  function onAccountLogin(res) {
    saveAccount({ token: res.AccessToken, userId: res.User.Id, name: res.User.Name, serverId: res.ServerId });
    showProfiles();
  }

  function startQuickConnect() {
    request('POST', '/QuickConnect/Initiate').then(function (qc) {
      var html =
        '<h1 class="pa-title">Code bestätigen</h1>' +
        '<p class="pa-sub">Öffne auf dem Handy oder PC die Profilauswahl (oder Jellyfin → Einstellungen → Quick Connect),<br>' +
        'angemeldet mit dem <b>Haushalts-Konto</b>, und gib diesen Code ein:</p>' +
        '<div class="pa-code">' + esc(qc.Code) + '</div>' +
        '<p class="pa-sub">Warte auf Bestätigung …</p>' +
        '<div class="pa-footer"><button type="button" class="pa-btn pa-f pa-back">Zurück</button></div>' +
        '<p class="pa-error"></p>';
      render(html, 'qc', '.pa-back');
      on('.pa-back', 'click', function () { showLogin(''); });
      pollQuickConnect(qc.Secret);
    }).catch(function (err) {
      setError('Quick Connect nicht möglich: ' + err.message);
    });
  }

  function pollQuickConnect(secret) {
    stopQuickConnect();
    qcTimer = setInterval(function () {
      request('GET', '/QuickConnect/Connect?secret=' + encodeURIComponent(secret)).then(function (state) {
        if (state && state.Authenticated) {
          stopQuickConnect();
          return request('POST', '/Users/AuthenticateWithQuickConnect', { Secret: secret }).then(onAccountLogin);
        }
        return null;
      }).catch(function (err) {
        stopQuickConnect();
        showLogin('Code abgelaufen oder ungültig (' + err.message + ').');
      });
    }, 3000);
  }

  function stopQuickConnect() {
    if (qcTimer) { clearInterval(qcTimer); qcTimer = null; }
  }

  function showProfiles() {
    render('<p class="pa-sub">Lade Profile …</p>', 'loading');
    request('GET', '/Profilauswahl/Profiles', undefined, account.token).then(function (data) {
      var current = currentWebUserId();
      var tiles = '';
      var profiles = data.Profiles || [];
      for (var i = 0; i < profiles.length; i++) {
        var p = profiles[i];
        var isCurrent = current && String(current).replace(/-/g, '') === String(p.Id).replace(/-/g, '');
        tiles +=
          '<button type="button" class="pa-profile pa-f' + (isCurrent ? ' pa-current' : '') + '" data-index="' + i + '">' +
          '<div class="pa-avatar" style="background:' + COLORS[i % COLORS.length] + '">' +
          '<span class="pa-initial">' + esc((p.Name || '?').charAt(0).toUpperCase()) + '</span>' +
          (p.HasImage ? '<img alt="" src="' + api + '/UserImage?userId=' + encodeURIComponent(p.Id) + '&maxHeight=360" onerror="this.parentNode.removeChild(this)">' : '') +
          (p.HasPin ? '<span class="pa-lock">&#128274;</span>' : '') +
          '</div>' + esc(p.Name) + '</button>';
      }
      if (!profiles.length) {
        tiles = '<p class="pa-sub">Diesem Haushalt sind noch keine Profile zugeordnet (Dashboard → Plugins → Profilauswahl).</p>';
      }
      var html =
        '<h1 class="pa-title">Wer schaut gerade?</h1>' +
        '<div class="pa-profiles">' + tiles + '</div>' +
        '<p class="pa-error"></p>' +
        '<div class="pa-footer">' +
        (current && !webIsHousehold() ? '<button type="button" class="pa-btn pa-f pa-close">Zurück</button>' : '') +
        (!isTv ? '<button type="button" class="pa-btn pa-f pa-authorize">TV-Code bestätigen</button>' : '') +
        '<button type="button" class="pa-btn pa-f pa-logout">Haushalts-Konto abmelden</button>' +
        '</div>' +
        '<p class="pa-sub">' + esc(data.Household ? 'Haushalt: ' + data.Household : '') + '</p>';
      render(html, 'profiles', '.pa-current');

      var buttons = overlay.querySelectorAll('.pa-profile');
      for (var j = 0; j < buttons.length; j++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            selectProfile(profiles[parseInt(btn.getAttribute('data-index'), 10)]);
          });
        })(buttons[j]);
      }
      on('.pa-close', 'click', function () { dismiss(); });
      on('.pa-authorize', 'click', showAuthorize);
      on('.pa-logout', 'click', logoutAccount);
    }).catch(function (err) {
      if (err.status === 401) {
        saveAccount(null);
        showLogin('Sitzung des Haushalts-Kontos abgelaufen, bitte erneut anmelden.');
      } else if (err.status === 403) {
        var msg = err.message;
        logoutAccount(true);
        showLogin(msg);
      } else {
        render('<h1 class="pa-title">Server nicht erreichbar</h1><p class="pa-error">' + esc(err.message) + '</p>' +
          '<div class="pa-footer"><button type="button" class="pa-btn pa-f pa-retry">Erneut versuchen</button>' +
          '<button type="button" class="pa-btn pa-f pa-close">Schließen</button></div>', 'error');
        on('.pa-retry', 'click', showProfiles);
        on('.pa-close', 'click', function () { dismiss(); });
      }
    });
  }

  function selectProfile(p) {
    if (!p) return;
    if (p.HasPin) {
      showPin(p);
    } else {
      switchTo(p, null);
    }
  }

  function showPin(p) {
    pinProfile = p;
    pinValue = '';
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
    var pad = '';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var label = k === 'del' ? '&#9003;' : (k === 'ok' ? 'OK' : k);
      pad += '<button type="button" class="pa-btn pa-f pa-key' + (k === 'ok' ? ' pa-primary' : '') + '" data-key="' + k + '">' + label + '</button>';
    }
    var html =
      '<p class="pa-sub">Profilsperre aktiv</p>' +
      '<h1 class="pa-title" style="margin-bottom:.4em">PIN für ' + esc(p.Name) + '</h1>' +
      '<div class="pa-pin">&nbsp;</div>' +
      '<div class="pa-pad">' + pad + '</div>' +
      '<p class="pa-error"></p>' +
      '<div class="pa-footer"><button type="button" class="pa-btn pa-f pa-back">Zurück</button></div>';
    render(html, 'pin', '.pa-key[data-key="1"]');
    var keyButtons = overlay.querySelectorAll('.pa-key');
    for (var j = 0; j < keyButtons.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () { pinKey(btn.getAttribute('data-key')); });
      })(keyButtons[j]);
    }
    on('.pa-back', 'click', showProfiles);
  }

  function pinKey(k) {
    if (k === 'ok') {
      if (pinValue) switchTo(pinProfile, pinValue);
      return;
    }
    if (k === 'del') {
      pinValue = pinValue.slice(0, -1);
    } else if (pinValue.length < 12) {
      pinValue += k;
    }
    setError('');
    var el = $('.pa-pin');
    if (el) el.innerHTML = pinValue ? new Array(pinValue.length + 1).join('&#9679;') : '&nbsp;';
  }

  function showAuthorize() {
    var html =
      '<h1 class="pa-title">TV-Code bestätigen</h1>' +
      '<p class="pa-sub">Am Fernseher „Mit Code anmelden“ wählen und den angezeigten Code hier eingeben.</p>' +
      '<form class="pa-form" style="margin-top:1.5em">' +
      '<input class="pa-input pa-f pa-qcode" inputmode="numeric" autocomplete="off" placeholder="Code" maxlength="12">' +
      '<button type="submit" class="pa-btn pa-primary pa-f">Bestätigen</button>' +
      '<button type="button" class="pa-btn pa-f pa-back">Zurück</button>' +
      '</form><p class="pa-error"></p>';
    render(html, 'authorize', '.pa-qcode');
    on('.pa-back', 'click', showProfiles);
    on('.pa-form', 'submit', function (e) {
      e.preventDefault();
      var code = $('.pa-qcode').value.replace(/\s/g, '');
      if (!code) return;
      request('POST', '/QuickConnect/Authorize?code=' + encodeURIComponent(code), undefined, account.token).then(function () {
        render('<h1 class="pa-title">Fertig</h1><p class="pa-sub">Der Fernseher ist jetzt mit dem Haushalts-Konto verbunden.</p>' +
          '<div class="pa-footer"><button type="button" class="pa-btn pa-primary pa-f pa-back">Zurück</button></div>', 'authorized');
        on('.pa-back', 'click', showProfiles);
      }).catch(function (err) {
        setError(err.status === 404 ? 'Code nicht gefunden oder abgelaufen.' : err.message);
      });
    });
  }

  function switchTo(p, pin) {
    var dev = appDevice();
    request('POST', '/Profilauswahl/Switch', {
      UserId: p.Id,
      Pin: pin,
      DeviceId: dev.id,
      DeviceName: dev.name,
      App: dev.app,
      AppVersion: dev.version
    }, account.token).then(function (res) {
      writeWebCredentials(res);
      sessionSet(STARTED_KEY, '1');
      restartApp();
    }).catch(function (err) {
      if (err.status === 401 && view !== 'pin') {
        saveAccount(null);
        showLogin('Sitzung des Haushalts-Kontos abgelaufen, bitte erneut anmelden.');
        return;
      }
      if (view === 'pin') { pinValue = ''; pinKey(''); }
      setError(err.message);
    });
  }

  // Neuen Token dort eintragen, wo ihn die Jellyfin-Oberfläche erwartet (localStorage "jellyfin_credentials")
  function writeWebCredentials(res) {
    var creds = webCredentials();
    creds.Servers = creds.Servers || [];
    var serverId = res.ServerId || (serverInfo && serverInfo.Id);
    var server = null;
    for (var i = 0; i < creds.Servers.length; i++) {
      if (creds.Servers[i].Id === serverId) server = creds.Servers[i];
    }
    var oldToken = server && server.AccessToken;
    if (!server) {
      server = { Id: serverId, Name: serverInfo ? serverInfo.ServerName : 'Jellyfin', ManualAddress: api, LastConnectionMode: 2 };
      creds.Servers.push(server);
    }
    server.UserId = String(res.UserId).replace(/-/g, '');
    server.AccessToken = res.AccessToken;
    server.DateLastAccessed = new Date().getTime();
    storageSet('jellyfin_credentials', JSON.stringify(creds));

    // Alte Profil-Sitzung auf diesem Gerät beenden (nicht das Haushalts-Konto)
    if (oldToken && oldToken !== res.AccessToken && (!account || oldToken !== account.token)) {
      try {
        fetch(api + '/Sessions/Logout', { method: 'POST', headers: { 'Authorization': 'MediaBrowser Token="' + oldToken + '"' } });
      } catch (e) { /* egal */ }
    }
  }

  function restartApp() {
    render('<p class="pa-sub">Profil wird geladen …</p>', 'loading');
    var url = window.location.href.split('#')[0];
    setTimeout(function () {
      try { window.history.replaceState(null, '', url); } catch (e) { /* */ }
      window.location.reload();
    }, 250);
  }

  function logoutAccount(silent) {
    var a = account;
    var web = currentWebServer();
    saveAccount(null);
    if (a && a.token) {
      request('POST', '/Sessions/Logout', undefined, a.token).catch(function () { /* */ });
    }
    // War das Haushalts-Konto auch in der Oberfläche angemeldet: dort ebenfalls abmelden
    if (a && web && web.AccessToken === a.token) {
      var creds = webCredentials();
      var servers = creds.Servers || [];
      for (var i = 0; i < servers.length; i++) {
        if (servers[i].Id === web.Id) { servers[i].AccessToken = null; servers[i].UserId = null; }
      }
      storageSet('jellyfin_credentials', JSON.stringify(creds));
      restartApp();
      return;
    }
    if (silent !== true) showLogin('');
  }

  function dismiss() {
    sessionSet(DISMISSED_KEY, '1');
    closeOverlay();
  }

  // ---------------------------------------------------------------- Fernbedienung / Tastatur
  function focusables() {
    var all = overlay ? overlay.querySelectorAll('.pa-f') : [];
    var list = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].offsetParent !== null && !all[i].disabled) list.push(all[i]);
    }
    return list;
  }

  function firstFocusable() {
    var l = focusables();
    return l.length ? l[0] : null;
  }

  function moveFocus(dir) {
    var list = focusables();
    if (!list.length) return;
    var cur = document.activeElement;
    if (list.indexOf(cur) < 0) { list[0].focus(); return; }
    var r = cur.getBoundingClientRect();
    var cx = r.left + r.width / 2;
    var cy = r.top + r.height / 2;
    var best = null;
    var bestScore = Infinity;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === cur) continue;
      var rr = el.getBoundingClientRect();
      var dx = rr.left + rr.width / 2 - cx;
      var dy = rr.top + rr.height / 2 - cy;
      var primary;
      var secondary;
      if (dir === 'left') { primary = -dx; secondary = Math.abs(dy); }
      else if (dir === 'right') { primary = dx; secondary = Math.abs(dy); }
      else if (dir === 'up') { primary = -dy; secondary = Math.abs(dx); }
      else { primary = dy; secondary = Math.abs(dx); }
      if (primary <= 2) continue;
      var score = primary + secondary * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) {
      best.focus();
      if (best.scrollIntoView) { try { best.scrollIntoView({ block: 'nearest' }); } catch (e) { best.scrollIntoView(false); } }
    }
  }

  function goBack() {
    if (view === 'pin' || view === 'authorize' || view === 'authorized') { showProfiles(); return; }
    if (view === 'qc') { showLogin(''); return; }
    if (view === 'login' || (currentWebUserId() && !webIsHousehold())) { dismiss(); }
    // Ohne angemeldetes Profil bleibt die Auswahl offen (sonst würde die TV-App beendet)
  }

  function onKey(e) {
    if (!overlay) return;
    var k = e.keyCode;
    var active = document.activeElement;
    var inInput = active && active.tagName === 'INPUT';
    e.stopPropagation();

    if (k === 37 || k === 38 || k === 39 || k === 40) {
      if (inInput && (k === 37 || k === 39)) return;
      e.preventDefault();
      moveFocus(k === 37 ? 'left' : k === 38 ? 'up' : k === 39 ? 'right' : 'down');
      return;
    }

    if (k === 10009 || k === 461 || k === 27 || (k === 8 && !inInput)) {
      e.preventDefault();
      goBack();
      return;
    }

    if (view === 'pin') {
      if (k >= 48 && k <= 57) { e.preventDefault(); pinKey(String(k - 48)); return; }
      if (k >= 96 && k <= 105) { e.preventDefault(); pinKey(String(k - 96)); return; }
      if (k === 8) { e.preventDefault(); pinKey('del'); return; }
    }

    if (k === 13 && active && active.tagName === 'BUTTON') {
      e.preventDefault();
      active.click();
    }
  }

  function registerTvKeys() {
    if (!window.tizen || !window.tizen.tvinputdevice) return;
    var keys = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    for (var i = 0; i < keys.length; i++) {
      try { window.tizen.tvinputdevice.registerKey(keys[i]); } catch (e) { /* */ }
    }
  }

  // ---------------------------------------------------------------- Einbindung in die Jellyfin-Oberfläche
  var ICON = '<svg class="pa-hicon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-6 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm6 13H6v-1c0-2 4-3.1 6-3.1s6 1.1 6 3.1v1z"/></svg>';

  function makeModernButton() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'headerProfilauswahlButton';
    btn.title = 'Profil wechseln';
    btn.setAttribute('aria-label', 'Profil wechseln');
    btn.style.cssText = 'background:none;border:0;color:inherit;cursor:pointer;padding:8px;margin:0 6px;border-radius:50%;' +
      'display:inline-flex;align-items:center;justify-content:center;font-size:16px;line-height:0;';
    btn.innerHTML = ICON;
    btn.addEventListener('click', function () { openPicker(); });
    return btn;
  }

  // Neue Oberfläche (Jellyfin 10.11+/12.x im Browser): React-Kopfzeile mit Benutzermenü-Knopf
  function addModernHeaderButton() {
    var userBtn = document.querySelector('button[aria-controls="app-user-menu"]');
    if (!userBtn) return;
    var box = userBtn.parentNode;
    var bar = box && box.parentNode;
    if (!bar || bar.querySelector('.headerProfilauswahlButton')) return;
    bar.insertBefore(makeModernButton(), box);
  }

  // Eintrag „Profil wechseln“ im Benutzermenü der neuen Oberfläche
  function addUserMenuEntry() {
    var menu = document.querySelector('#app-user-menu [role="menu"]');
    if (!menu || menu.querySelector('.profilauswahlMenuItem')) return;
    var template = menu.querySelector('[role="menuitem"]');
    if (!template) return;
    var item = template.cloneNode(true);
    item.classList.add('profilauswahlMenuItem');
    item.removeAttribute('href');
    item.removeAttribute('id');
    var icon = item.querySelector('svg');
    if (icon) icon.outerHTML = ICON.replace('class="pa-hicon"', 'class="pa-hicon" style="width:24px;height:24px"');
    var texts = item.querySelectorAll('.MuiListItemText-root, .MuiTypography-root');
    var textEl = texts.length ? texts[texts.length - 1] : item;
    textEl.textContent = 'Profil wechseln';
    item.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      // Menü schließen (Escape) und Auswahl öffnen
      try { menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (err) { /* */ }
      openPicker();
    }, true);
    menu.insertBefore(item, menu.firstChild);
  }

  function addHeaderButton() {
    addModernHeaderButton();
    addUserMenuEntry();
    var userBtn = document.querySelector('.skinHeader .headerUserButton');
    if (!userBtn || userBtn.classList.contains('hide')) return;
    var right = userBtn.parentNode;
    if (!right || right.querySelector('.headerProfilauswahlButton')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('is', 'paper-icon-button-light');
    btn.className = 'headerButton headerButtonRight headerProfilauswahlButton paper-icon-button-light';
    btn.title = 'Profil wechseln';
    btn.innerHTML = ICON;
    btn.addEventListener('click', function () { openPicker(); });
    right.insertBefore(btn, userBtn);
  }

  function isLoginPage() {
    var page = document.getElementById('loginPage');
    return !!(page && !page.classList.contains('hide') && /login/i.test(window.location.hash));
  }

  function addLoginButton() {
    if (!isLoginPage()) return;
    var page = document.getElementById('loginPage');
    var container = page.querySelector('.padded-left');
    if (!container || container.querySelector('.profilauswahlLoginButton')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('is', 'emby-button');
    btn.className = 'raised button-submit block emby-button profilauswahlLoginButton';
    btn.style.margin = '1.5em auto 0';
    btn.style.maxWidth = '30em';
    btn.textContent = account ? 'Zur Profilauswahl' : 'Mit Haushalts-Konto anmelden (Profilauswahl)';
    btn.addEventListener('click', function () { openPicker(); });
    container.insertBefore(btn, container.firstChild);
  }

  // Wurde in der normalen Jellyfin-Anmeldung das Haushalts-Konto verwendet? Dann dessen Sitzung übernehmen.
  var householdChecked = {};
  function detectHouseholdLogin() {
    var web = currentWebServer();
    if (!web || !web.UserId || !web.AccessToken) return;
    if (account && account.token && sameId(account.userId, web.UserId)) return;
    var key = web.UserId + '|' + web.AccessToken;
    if (householdChecked[key]) return;
    householdChecked[key] = true;
    request('GET', '/Profilauswahl/Profiles', undefined, web.AccessToken).then(function () {
      // 200 = dieses Konto ist ein Haushalts-Konto
      var cur = currentWebServer();
      if (!cur || cur.AccessToken !== web.AccessToken) return;
      saveAccount({ token: web.AccessToken, userId: web.UserId, name: '', serverId: web.Id });
      tick();
    }).catch(function () { /* 403 = normales Profil, nichts zu tun */ });
  }

  function autoOpen() {
    if (overlay) return;
    // Haushalts-Konto angemeldet: immer direkt „Wer schaut gerade?“ (außer auf der Wiedergabe-Seite)
    if (webIsHousehold() && !/\/video|\/queue/i.test(window.location.hash)) {
      openPicker();
      return;
    }
    if (!account || !account.token) return;
    if (isLoginPage() && !sessionGet(DISMISSED_KEY)) {
      openPicker();
      return;
    }
    if (sessionGet(STARTED_KEY)) return;
    var wanted = isTv ? settings.ShowOnStartTv : settings.ShowOnStartWeb;
    if (wanted) {
      openPicker();
    } else {
      sessionSet(STARTED_KEY, '1');
    }
  }

  var ready = false;
  function tick() {
    try {
      addHeaderButton();
      addLoginButton();
      if (ready) {
        detectHouseholdLogin();
        autoOpen();
      }
    } catch (e) { /* niemals die Oberfläche stören */ }
  }

  function start() {
    injectStyles();
    registerTvKeys();
    var scheduled = false;
    new MutationObserver(function () {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(function () { scheduled = false; tick(); });
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('hashchange', tick);

    // TV: Nach längerer Pause (App im Hintergrund / TV im Standby) wieder „Wer schaut gerade?“ zeigen
    var hiddenSince = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        hiddenSince = new Date().getTime();
      } else if (isTv && settings.ShowOnStartTv && account && account.token && !overlay &&
        hiddenSince && new Date().getTime() - hiddenSince > 30 * 60 * 1000 &&
        !/\/video|\/queue/i.test(window.location.hash)) {
        openPicker();
      }
    });

    var done = function () { ready = true; tick(); };
    request('GET', '/System/Info/Public').then(function (info) { serverInfo = info; }).catch(function () { /* */ })
      .then(function () { return request('GET', '/Profilauswahl/Settings'); })
      .then(function (s) { if (s) settings = s; })
      .catch(function () { /* */ })
      .then(done);
    tick();
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
