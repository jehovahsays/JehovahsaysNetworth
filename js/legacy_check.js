/**
 * MEV Legacy Sentry (externalized for CSP compatibility).
 * Redirects browsers missing ES6 basics or localStorage to less.html.
 */
(function () {
  var isLegacy = false;
  try {
    if (typeof Symbol === 'undefined' || typeof Promise === 'undefined' || !window.localStorage) {
      isLegacy = true;
    }
  } catch (e) {
    isLegacy = true;
  }

  if (isLegacy && !/\/less\.html(?:$|[?#])/i.test(window.location.pathname)) {
    window.location.href = './less.html';
  }
})();
