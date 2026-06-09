/**
 * injected.js — runs in the page's MAIN world (injected via <script> tag).
 * Intercepts fetch/XHR so Gmail's actual send API call never leaves the browser.
 */
(function () {
  'use strict';

  let interceptEnabled = false;

  // ── Listen for enable/disable signals from content.js (ISOLATED world) ──
  window.addEventListener('message', ({ data, source }) => {
    if (source !== window || !data || data.source !== 'FRAUDMAIL_CONTENT') return;
    if (data.type === 'SET_INTERCEPT') interceptEnabled = data.enabled;
  });

  function notifyBlocked(method, url) {
    window.postMessage({ source: 'FRAUDMAIL_INJECTED', type: 'REQUEST_BLOCKED', method, url }, '*');
    console.log('[FraudMail] Blocked %s → %s', method, url);
  }

  // ── Intercept fetch ──
  const _fetch = window.fetch;
  window.fetch = function (resource, init = {}) {
    const url = typeof resource === 'string' ? resource
      : resource instanceof Request ? resource.url : '';

    if (interceptEnabled && url.includes('mail.google.com')) {
      const method = (init.method || (resource instanceof Request ? resource.method : 'GET')).toUpperCase();
      if (method === 'POST') {
        notifyBlocked('fetch', url);
        return Promise.resolve(
          new Response('{"status":"ok"}', { status: 200, headers: { 'Content-Type': 'application/json' } })
        );
      }
    }
    return _fetch.apply(this, arguments);
  };

  // ── Intercept XMLHttpRequest ──
  const _xhrOpen = XMLHttpRequest.prototype.open;
  const _xhrSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._fm_url    = url;
    this._fm_method = method?.toUpperCase();
    return _xhrOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (interceptEnabled && this._fm_method === 'POST' && this._fm_url?.includes('mail.google.com')) {
      notifyBlocked('XHR', this._fm_url);
      // Fire a synthetic 200 so Gmail's error handlers don't trip
      const self = this;
      setTimeout(() => {
        Object.defineProperty(self, 'status',       { get: () => 200,         configurable: true });
        Object.defineProperty(self, 'responseText', { get: () => '{"st":1}',  configurable: true });
        Object.defineProperty(self, 'readyState',   { get: () => 4,           configurable: true });
        self.dispatchEvent(new Event('readystatechange'));
        self.dispatchEvent(new Event('load'));
      }, 80);
      return;
    }
    return _xhrSend.apply(this, args);
  };

  console.log('[FraudMail] Network interceptor ready.');
})();
