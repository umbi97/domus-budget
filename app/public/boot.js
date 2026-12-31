// Classic script, deliberately outside the module graph: it has to keep
// working when that graph is what broke. It owns the service worker, so an app
// that cannot start can still receive the update that fixes it.
//
// It lives in its own file rather than inline in index.html so the page can
// carry a Content-Security-Policy without 'unsafe-inline'. Being a separate
// file changes nothing about the guarantee above: a classic script has no
// imports to fail to link, and it is cached in the same atomic set as
// index.html, so the two are never out of step.
(function () {
  // The document language, before anything paints. i18n.js resolves the
  // same preference by the same rules; this is only the head start, and
  // a disagreement self-corrects the moment app.js runs.
  try {
    var stored = localStorage.getItem('lang');
    if (stored === 'en' || stored === 'it') {
      document.documentElement.lang = stored;
    } else if ((navigator.language || '').toLowerCase().indexOf('it') === 0) {
      document.documentElement.lang = 'it';
    }
  } catch (e) { /* storage blocked: the markup default stands */ }

  // The same head start for a theme chosen in Settings (src/state/theme.ts),
  // or a dark room would get one white flash each time the app opens.
  try {
    var theme = localStorage.getItem('theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    }
  } catch (e) { /* storage blocked: the system's own preference stands */ }

  if (!('serviceWorker' in navigator)) return;

  // With no controller yet — first install, or the moment after a repair —
  // this document already came straight from the network, so letting the
  // new worker claim it changes nothing worth a reload.
  var hadController = !!navigator.serviceWorker.controller;
  var reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (!hadController || reloading) return; // one reload, never a loop
    reloading = true;
    var reload = function () { location.reload(); };
    // Somebody may be in the middle of typing, and the app knows (unsaved.js).
    // One that never started has nothing to lose, and may be waiting for the
    // very update that repairs it.
    if (window.__appBooted && window.__whenFree) window.__whenFree(reload);
    else reload();
  });
  navigator.serviceWorker.register('/sw.js').catch(function () {});

  // Last resort. If app.js has not reported for duty, the cached shell is
  // inconsistent — most likely a mix of module versions, which does not
  // fail gracefully: it fails to link and leaves a blank screen. Drop the
  // caches and start over. IndexedDB is never touched, so the local
  // replica and anything pending in it survive.
  // Once per session: if the reload does not help, stop rather than spin.
  setTimeout(function () {
    if (window.__appBooted) return;
    // Only a *cached* shell can be inconsistent. An uncontrolled load came
    // from the network, so slowness there is slowness, not corruption —
    // and on a phone on a bad connection a first load can well exceed this
    // timer. If that load does leave a broken cache, the next launch is
    // controlled and repairs it then.
    if (!hadController) return;
    // Offline the caches cannot be refilled: throwing them away would turn
    // a broken app into an absent one. Wait for a launch with a network.
    if (navigator.onLine === false) return;
    if (sessionStorage.getItem('shell-repair')) return;
    sessionStorage.setItem('shell-repair', '1');
    navigator.serviceWorker.getRegistrations()
      .then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      })
      .then(function () { return caches.keys(); })
      .then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      })
      .then(function () { location.reload(); })
      .catch(function () {});
  }, 8000);
}());
