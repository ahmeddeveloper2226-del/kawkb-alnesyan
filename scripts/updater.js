/*
 * Keeps every visitor on the newest version without a manual refresh.
 * vite.config.ts pastes this script inside index.html and guide.html (inline, so it can't go stale
 * on its own) and stamps the build id. GitHub Pages lets browsers keep a page for 10 minutes and
 * phones keep tabs open for days, so it checks on open, when the reader comes back to the tab, when
 * the connection returns, and every few minutes.
 */
(function () {
  var BUILD = '%BUILD_ID%';
  if (BUILD.charAt(0) === '%' || location.hostname === 'localhost') return; // dev server
  var openedAt = Date.now();
  var checking = false;
  var pending = false; // a newer version is downloaded; waiting for a polite moment
  var leaving = false;
  var retries = 0;

  var store = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); return true; } catch (e) { return false; } }
  };
  var time = function (id) { return parseInt(id, 36) || 0; }; // ids are build times in base 36

  // Tidy the ?v=… that older versions added to the address.
  try {
    var clean = new URL(location.href);
    if (clean.searchParams.has('v')) {
      clean.searchParams.delete('v');
      history.replaceState(history.state, '', clean.toString());
    }
  } catch (e) {}

  /** Never interrupt someone who is writing (a review, the author studio). */
  function writing() {
    if (location.hash.indexOf('#/admin') === 0) return true;
    var fields = document.querySelectorAll('textarea');
    for (var i = 0; i < fields.length; i++) if (fields[i].value.trim()) return true;
    return false;
  }

  function apply() {
    if (!pending || leaving || writing()) return;
    var key = 'kawkab-reloads-' + pending;
    var n = Number(store.get(key) || 0);
    if (n >= 3 || !store.set(key, String(n + 1))) return; // can never loop
    if (window.__kawkabReading) store.set('kawkab-resume', String(window.__kawkabReading));
    leaving = true; // reloading also fires visibilitychange: don't count it twice
    location.reload();
  }

  function check(applyNow) {
    if (pending) return applyNow && apply();
    if (checking) return;
    checking = true;
    fetch((window.__kawkabBase || './') + 'version.json?ts=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (v) {
        if (!v || time(v.build) <= time(BUILD)) return;
        // Refresh the browser's saved copy of this page, and make sure the server really hands out
        // the new one already (right after publishing it can still send the old page).
        return fetch(location.pathname + location.search, { cache: 'reload' })
          .then(function (r) { return r.text(); })
          .then(function (html) {
            if (html.indexOf(v.build) < 0) {
              if (retries++ < 20) setTimeout(function () { check(applyNow); }, 15000);
              return;
            }
            pending = v.build;
            // Just opened, or just came back: switch now. In the middle of reading: wait until the
            // reader leaves the tab for a moment.
            if (applyNow || document.hidden || Date.now() - openedAt < 8000) apply();
          });
      })
      .catch(function () {}) // offline: the next check will find it
      .then(function () { checking = false; });
  }
  window.__kawkabUpdate = function () { check(true); };

  check(true);
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenAt = Date.now();
      apply();
    } else {
      check(Date.now() - hiddenAt > 5000);
    }
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) check(true); });
  window.addEventListener('online', function () { check(false); });
  setInterval(function () { if (!document.hidden) check(false); }, 5 * 60 * 1000);
})();
