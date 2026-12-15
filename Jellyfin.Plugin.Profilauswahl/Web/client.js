/* Profilauswahl: fügt der Jellyfin-Weboberfläche einen "Profil wechseln"-Knopf hinzu. */
(function () {
  'use strict';

  if (window.__profilauswahlLoaded) return;
  window.__profilauswahlLoaded = true;

  var base = window.location.pathname.replace(/\/web(\/.*)?$/i, '');
  var target = base + '/Profilauswahl';

  function hasHouseholdAccount() {
    try { return !!JSON.parse(localStorage.getItem('profilauswahl_account') || 'null'); } catch (e) { return false; }
  }

  function goToSelection() {
    window.location.href = target;
  }

  function addHeaderButton() {
    var userBtn = document.querySelector('.skinHeader .headerUserButton');
    if (!userBtn || userBtn.classList.contains('hide')) return;
    var right = userBtn.parentElement;
    if (!right || right.querySelector('.headerProfilauswahlButton')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('is', 'paper-icon-button-light');
    btn.className = 'headerButton headerButtonRight headerProfilauswahlButton paper-icon-button-light';
    btn.title = 'Profil wechseln';
    btn.innerHTML = '<span class="material-icons switch_account" aria-hidden="true"></span>';
    btn.addEventListener('click', goToSelection);
    right.insertBefore(btn, userBtn);
  }

  function addLoginButton() {
    if (!/#\/login/i.test(window.location.hash)) return;
    var form = document.querySelector('.manualLoginForm');
    var container = form && form.parentElement;
    if (!container || container.querySelector('.profilauswahlLoginButton')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'raised button-submit block emby-button profilauswahlLoginButton';
    btn.style.marginTop = '1em';
    btn.textContent = hasHouseholdAccount() ? 'Zur Profilauswahl' : 'Mit Haushalts-Konto anmelden (Profilauswahl)';
    btn.addEventListener('click', goToSelection);
    container.insertBefore(btn, form);
  }

  function tick() {
    try {
      addHeaderButton();
      addLoginButton();
    } catch (e) { /* niemals die Oberfläche stören */ }
  }

  var scheduled = false;
  new MutationObserver(function () {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(function () { scheduled = false; tick(); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('hashchange', tick);
  tick();
})();
