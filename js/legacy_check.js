/**
 * MEV Legacy Sentry (externalized for CSP compatibility).
 * Redirects only when core ES6 features (Symbol/Promise) are genuinely missing.
 * When localStorage is blocked or throws, sets window.__MEV_STORAGE_BLOCKED = true
 * and displays a polite, dismissible in-page notice instead of redirecting.
 */
(function () {
  var missingCoreES6 = false;
  try {
    if (typeof Symbol === 'undefined' || typeof Promise === 'undefined') {
      missingCoreES6 = true;
    }
  } catch (e) {
    missingCoreES6 = true;
  }

  if (missingCoreES6 && !/\/less\.html(?:$|[?#])/i.test(window.location.pathname)) {
    window.location.href = './less.html';
    return;
  }

  var storageBlocked = false;
  try {
    if (!window.localStorage) {
      storageBlocked = true;
    } else {
      var probeKey = '__mev_ls_probe__';
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
    }
  } catch (e) {
    storageBlocked = true;
  }

  if (storageBlocked) {
    window.__MEV_STORAGE_BLOCKED = true;

    var showStorageNotice = function () {
      if (!document.body || document.getElementById('mev-storage-notice')) return;
      var bar = document.createElement('div');
      bar.id = 'mev-storage-notice';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-live', 'polite');
      bar.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;z-index:10001;background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:8px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-family:system-ui,-apple-system,sans-serif;font-size:0.88rem;box-shadow:0 6px 18px rgba(0,0,0,0.45);';

      var msg = document.createElement('span');
      msg.textContent = 'Site storage is blocked in this browser. You can still browse and launch all games here, but changes will not save between visits.';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Dismiss';
      btn.style.cssText = 'flex-shrink:0;background:#0062cc;color:#ffffff;border:1px solid #004999;border-radius:6px;padding:6px 12px;font-size:0.82rem;font-weight:600;cursor:pointer;';
      btn.addEventListener('click', function () {
        if (bar.parentNode) bar.parentNode.removeChild(bar);
      });

      bar.appendChild(msg);
      bar.appendChild(btn);
      document.body.appendChild(bar);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', showStorageNotice);
    } else {
      showStorageNotice();
    }
  }
})();
