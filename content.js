/**
 * content.js — Gmail Email Display Editor
 * Edits the displayed email content for documentation/screenshot purposes.
 * Does NOT intercept or block any email sending.
 */
(function () {
  'use strict';

  // ── Screenshot ────────────────────────────────────────────────────────────
  function doScreenshot(callback) {
    chrome.runtime.sendMessage({ action: 'screenshot' }, (response) => {
      if (chrome.runtime.lastError || !response?.success) {
        if (callback) callback(null);
        return;
      }
      if (callback) callback(response.dataUrl);
      else showScreenshotModal(response.dataUrl);
    });
  }

  function showScreenshotModal(dataUrl) {
    document.getElementById('fraudmail-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'fraudmail-modal';
    modal.innerHTML = `
      <div class="fm-overlay"></div>
      <div class="fm-box">
        <div class="fm-mhead">
          <span>Screenshot captured</span>
          <div class="fm-mbtns">
            <button class="fm-dl" type="button">⬇ Download PNG</button>
            <button class="fm-x"  type="button">✕</button>
          </div>
        </div>
        <div class="fm-mbody"><img src="${dataUrl}" alt="screenshot"></div>
      </div>
    `;
    document.body.appendChild(modal);
    requestAnimationFrame(() => requestAnimationFrame(() => modal.classList.add('fm-show')));
    const close = () => { modal.classList.remove('fm-show'); setTimeout(() => modal.remove(), 220); };
    modal.querySelector('.fm-x').onclick       = close;
    modal.querySelector('.fm-overlay').onclick = close;
    modal.querySelector('.fm-dl').onclick      = () =>
      Object.assign(document.createElement('a'), {
        href: dataUrl, download: `gmail-sent-${Date.now()}.png`
      }).click();
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  const _orig = {};   // original values for reset
  const _fake = {};   // currently applied fake values (used by popup watcher)

  function keep(key, value) { if (!(key in _orig)) _orig[key] = value; }

  function pick(label, ...sels) {
    for (const s of sels) {
      try { const el = document.querySelector(s); if (el) { console.log(`[FraudMail] ✓ ${label} → "${s}"`); return el; } }
      catch (_) {}
    }
    console.warn(`[FraudMail] ✗ ${label} — no match`);
    return null;
  }

  function safeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  }

  // Gmail main header shows only the local/display name, not the full address.
  // "John Smith <john@example.com>" → "John Smith"
  // "john@example.com"             → "john"
  // "John Smith"                   → "John Smith"
  function toHeaderDisplay(value) {
    const nameAngle = value.match(/^(.+?)\s*<[^>]+>/);
    if (nameAngle) return nameAngle[1].trim();
    if (value.includes('@')) return value.split('@')[0];
    return value;
  }

  // ── Details popup editor (the ▾ card showing from/to/date/subject) ────────
  function editDetailsPopupIn(root) {
    if (!root || !Object.keys(_fake).length) return;

    const LABELS = { 'from:': 'from', 'to:': 'to', 'date:': 'date', 'subject:': 'subject' };
    const labelMap = {};

    root.querySelectorAll('td, th, div, span').forEach(el => {
      const direct = [...el.childNodes]
        .filter(n => n.nodeType === Node.TEXT_NODE)
        .map(n => n.textContent.trim()).join('').toLowerCase();
      if (LABELS[direct]) {
        const key      = LABELS[direct];
        const valueEl  = el.nextElementSibling || el.closest('tr')?.querySelector('td:last-child');
        if (valueEl && valueEl !== el) labelMap[key] = { label: el, value: valueEl };
      }
    });

    console.log('[FraudMail] Details popup labels:', Object.keys(labelMap));

    if (labelMap.from && (_fake.fromName || _fake.fromEmail)) {
      const v = labelMap.from.value;
      const senderSpan = v.querySelector('span[email]') || v.querySelector('.gD');
      if (senderSpan) {
        if (_fake.fromName)  { keep('popup_fromName', senderSpan.textContent); senderSpan.textContent = _fake.fromName; }
        if (_fake.fromEmail) { keep('popup_fromEmail', senderSpan.getAttribute('email')); senderSpan.setAttribute('email', _fake.fromEmail); senderSpan.setAttribute('data-hovercard-id', _fake.fromEmail); }
      }
      if (_fake.fromEmail) {
        [...v.childNodes].forEach(n => {
          if (n.nodeType === Node.TEXT_NODE && n.textContent.includes('@')) {
            keep('popup_fromEmailText', n.textContent);
            n.textContent = ` <${_fake.fromEmail}>`;
          }
        });
      }
    }

    if (labelMap.to && _fake.to) {
      const v = labelMap.to.value;
      keep('popup_to', v.innerHTML);
      const span = v.querySelector('span[email]') || v.querySelector('.g2');
      if (span) { span.textContent = _fake.to; if (_fake.to.includes('@')) span.setAttribute('email', _fake.to); }
      else { v.textContent = _fake.to; }
    }

    if (labelMap.date && _fake.date) {
      const v = labelMap.date.value;
      keep('popup_date', v.textContent); v.textContent = _fake.date;
    }

    if (labelMap.subject && _fake.subject) {
      const v = labelMap.subject.value;
      keep('popup_subject', v.textContent); v.textContent = _fake.subject;
    }
  }

  // Auto-edit the details popup whenever it appears
  new MutationObserver(mutations => {
    if (!Object.keys(_fake).length) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.textContent.includes('from:') &&
            node.textContent.includes('to:') &&
            node.textContent.includes('mailed-by')) {
          console.log('[FraudMail] Details popup detected → editing');
          editDetailsPopupIn(node);
        }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ── Main email view editor ────────────────────────────────────────────────
  function applyEmailEdit(data) {
    let changed = 0;
    if (data.fromName)  _fake.fromName  = data.fromName;
    if (data.fromEmail) _fake.fromEmail = data.fromEmail;
    if (data.to)        _fake.to        = data.to;
    if (data.subject)   _fake.subject   = data.subject;
    if (data.date)      _fake.date      = data.date;

    console.group('[FraudMail] applyEmailEdit');
    const expandedMsg = document.querySelector('.adn.ads');
    console.log('[FraudMail] .adn.ads:', expandedMsg ? '✓' : '✗');

    // Subject
    if (data.subject) {
      const el = pick('subject', 'h2.hP', 'h2[data-legacy-thread-id]', '.ha h2', 'h2');
      if (el) { keep('subject', el.textContent); el.textContent = data.subject; changed++; }
    }

    // Sender — scoped to expanded message so we don't hit 104 other span[email]s
    if (data.fromName || data.fromEmail) {
      const scopedSpans  = expandedMsg ? [...expandedMsg.querySelectorAll('span[email]')] : [];
      const headerSpans  = scopedSpans.filter(s => !s.closest('.a3s'));
      const senderEl     = headerSpans[0] || scopedSpans[0] || document.querySelector('.gD');

      if (senderEl) {
        if (data.fromName)  { keep('fromName', senderEl.textContent); senderEl.textContent = data.fromName; changed++; }
        if (data.fromEmail) { keep('fromEmail', senderEl.getAttribute('email') || ''); senderEl.setAttribute('email', data.fromEmail); senderEl.setAttribute('data-hovercard-id', data.fromEmail); }
        console.log('[FraudMail] ✓ sender →', senderEl.textContent, senderEl.getAttribute('email'));
      }
    }

    // Recipient — main header shows username only ("to john"), popup shows full email
    if (data.to) {
      const headerVal = toHeaderDisplay(data.to); // e.g. "john" from "john@example.com"
      const toEl = expandedMsg?.querySelector('.g2, .hb, .aJ6aPb') ||
        pick('recipient', '.g2', '.hb', '.aJ6aPb');
      if (toEl) { keep('to', toEl.innerHTML); toEl.textContent = headerVal; changed++; }
      else {
        const root  = expandedMsg || document;
        const found = [...root.querySelectorAll('span, div')].find(e =>
          /^to\s/i.test(e.textContent.trim()) && e.children.length <= 2 && e.offsetParent
        );
        if (found) { keep('to', found.innerHTML); found.textContent = headerVal; changed++; }
      }
    }

    // Date
    if (data.date) {
      let dateEl = expandedMsg?.querySelector('.g3 span[title], .g3 span, .g3') ||
        pick('date', '.g3 .g4', '.g3 span[title]', '.g3 span', '.g3', '.gH .g3');
      if (!dateEl)
        dateEl = [...document.querySelectorAll('span[title]')].find(s => /20\d\d/.test(s.getAttribute('title') || ''));
      if (dateEl) {
        keep('date', dateEl.innerHTML);
        const inner = dateEl.querySelector('span') || dateEl;
        inner.textContent = data.date;
        if (inner.hasAttribute('title'))        inner.setAttribute('title', data.date);
        if (inner.hasAttribute('data-tooltip')) inner.setAttribute('data-tooltip', data.date);
        changed++;
      }
    }

    // Body
    if (data.body) {
      const bodyEl = expandedMsg?.querySelector('.a3s.aiL, .a3s') ||
        pick('body', '.a3s.aiL', '.a3s', '.ii.gt .a3s', '.ii .a3s');
      if (bodyEl) { keep('body', bodyEl.innerHTML); bodyEl.innerHTML = safeHtml(data.body); changed++; }
    }

    // Also patch the details popup if it's open right now
    if (expandedMsg) editDetailsPopupIn(expandedMsg);

    console.log('[FraudMail] Changed:', changed);
    console.groupEnd();
    return changed;
  }

  function resetEmailEdit() {
    const subjectEl = document.querySelector('h2.hP') || document.querySelector('h2');
    if (subjectEl && 'subject' in _orig) subjectEl.textContent = _orig.subject;

    const expandedMsg = document.querySelector('.adn.ads');
    const senderEl = expandedMsg?.querySelector('span[email]') || document.querySelector('.gD');
    if (senderEl) {
      if ('fromName'  in _orig) senderEl.textContent = _orig.fromName;
      if ('fromEmail' in _orig) senderEl.setAttribute('email', _orig.fromEmail);
    }
    if ('to' in _orig) {
      const toEl = expandedMsg?.querySelector('.g2, .hb') ||
        [...document.querySelectorAll('span, div')].find(e => /^to\s/i.test(e.textContent.trim()) && e.offsetParent);
      if (toEl) toEl.innerHTML = _orig.to;
    }
    if ('date' in _orig) {
      const dateEl = document.querySelector('.g3 span[title]') ||
        [...document.querySelectorAll('span[title]')].find(s => /20\d\d/.test(s.title));
      if (dateEl) dateEl.innerHTML = _orig.date;
    }
    if ('body' in _orig) {
      const bodyEl = expandedMsg?.querySelector('.a3s.aiL, .a3s') || document.querySelector('.a3s');
      if (bodyEl) bodyEl.innerHTML = _orig.body;
    }
    Object.keys(_orig).forEach(k => delete _orig[k]);
    Object.keys(_fake).forEach(k => delete _fake[k]);
  }

  // ── Diagnose ──────────────────────────────────────────────────────────────
  function diagnoseGmailDOM() {
    const find = s => { try { return document.querySelector(s) ? '✓ found' : '✗ missing'; } catch { return '✗ err'; } };
    const expandedMsg  = document.querySelector('.adn.ads');
    const scopedSpans  = expandedMsg ? [...expandedMsg.querySelectorAll('span[email]')] : [];
    return {
      url               : location.href.replace(/[#?].*/, ''),
      'h2.hP'           : find('h2.hP'),
      'h2 (any)'        : document.querySelectorAll('h2').length + ' found',
      '.adn.ads'        : find('.adn.ads'),
      '.gD'             : find('.gD'),
      '.g2'             : find('.g2'),
      '.g3'             : find('.g3'),
      '.a3s.aiL'        : find('.a3s.aiL'),
      'span[email] ALL' : document.querySelectorAll('span[email]').length + ' total',
      'span[email] MSG' : scopedSpans.length + ' inside .adn.ads — ' + scopedSpans.map(s => `"${s.textContent.trim()}" <${s.getAttribute('email')}>`).join(' | '),
      'details popup'   : document.body.textContent.includes('mailed-by') ? '✓ currently open' : '✗ not visible',
    };
  }

  // ── Message listener (popup → content script) ────────────────────────────
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg.action) {
      case 'ping':         sendResponse({ alive: true, url: location.href }); break;
      case 'editDisplay':  { const n = applyEmailEdit(msg.data); sendResponse({ success: n > 0, changed: n }); break; }
      case 'resetDisplay': { resetEmailEdit(); sendResponse({ success: true }); break; }
      case 'diagnose':     { sendResponse({ info: diagnoseGmailDOM() }); break; }
      case 'screenshot':   doScreenshot(url => { if (url) showScreenshotModal(url); sendResponse({ success: !!url }); }); return true;
    }
    return true;
  });

})();
