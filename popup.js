// popup.js

let gmailTabId  = null;
let isConnected = false;

const dot       = document.getElementById('dot');
const statusTxt = document.getElementById('status-txt');
const notice    = document.getElementById('notice');
const resultEl  = document.getElementById('result');
const btnApply  = document.getElementById('btn-apply');
const btnReset  = document.getElementById('btn-reset');
const btnShot   = document.getElementById('btn-shot');
const btnDiag   = document.getElementById('btn-diag');
const shotWrap  = document.getElementById('shot-wrap');
const shotImg   = document.getElementById('shot-img');
const btnDl     = document.getElementById('btn-dl');
const btnClose  = document.getElementById('btn-close-shot');

// ── Connect to Gmail tab ──────────────────────────────────────
async function connect() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  let tab = active?.url?.includes('mail.google.com') ? active : null;
  if (!tab) {
    const all = await chrome.tabs.query({ url: 'https://mail.google.com/*' });
    tab = all[0] || null;
  }
  if (!tab) { setConnected(false); return; }
  chrome.tabs.sendMessage(tab.id, { action: 'ping' }, (resp) => {
    if (chrome.runtime.lastError || !resp?.alive) { setConnected(false); return; }
    gmailTabId = tab.id;
    setConnected(true);
  });
}

function setConnected(ok) {
  isConnected        = ok;
  dot.className      = 'status-dot' + (ok ? ' on' : '');
  statusTxt.textContent = ok ? 'Connected' : 'Gmail not found';
  notice.style.display  = ok ? 'none' : '';
  [btnApply, btnReset, btnShot, btnDiag].forEach(b => b.disabled = !ok);
}

// ── Apply ─────────────────────────────────────────────────────
btnApply.addEventListener('click', () => {
  if (!isConnected) return;
  const data = {
    fromName : document.getElementById('f-fromName').value.trim(),
    fromEmail: document.getElementById('f-fromEmail').value.trim(),
    to       : document.getElementById('f-to').value.trim(),
    subject  : document.getElementById('f-subject').value.trim(),
    date     : document.getElementById('f-date').value.trim(),
    body     : document.getElementById('f-body').value,
  };
  if (Object.values(data).every(v => !v)) { showResult('Fill in at least one field.', 'err'); return; }

  chrome.tabs.sendMessage(gmailTabId, { action: 'editDisplay', data }, (resp) => {
    if (chrome.runtime.lastError) { showResult('Cannot reach Gmail tab — reload the extension.', 'err'); return; }
    if (resp?.success) showResult(`✓ ${resp.changed} field(s) updated.`, 'ok');
    else showResult('No editable email found. Open a sent email thread first.', 'err');
  });
});

// ── Reset ─────────────────────────────────────────────────────
btnReset.addEventListener('click', () => {
  if (!isConnected) return;
  chrome.tabs.sendMessage(gmailTabId, { action: 'resetDisplay' }, () =>
    showResult('Email view restored to original.', 'ok')
  );
});

// ── Screenshot ────────────────────────────────────────────────
btnShot.addEventListener('click', () => {
  if (!isConnected) return;
  btnShot.disabled = true;
  btnShot.textContent = '…';
  setTimeout(() => {
    chrome.tabs.captureVisibleTab(null, { format: 'png', quality: 100 }, (dataUrl) => {
      btnShot.disabled    = false;
      btnShot.textContent = '📸 Screenshot';
      if (chrome.runtime.lastError || !dataUrl) {
        showResult('Screenshot failed.', 'err'); return;
      }
      shotImg.src = dataUrl;
      btnDl._dataUrl = dataUrl;
      shotWrap.classList.add('show');
    });
  }, 80);
});

// ── Download ──────────────────────────────────────────────────
btnDl.addEventListener('click', () => {
  if (!btnDl._dataUrl) return;
  chrome.downloads.download({ url: btnDl._dataUrl, filename: `gmail-sent-${Date.now()}.png`, saveAs: false })
    .catch(() => Object.assign(document.createElement('a'), { href: btnDl._dataUrl, download: `gmail-sent-${Date.now()}.png` }).click());
});

btnClose.addEventListener('click', () => { shotWrap.classList.remove('show'); shotImg.src = ''; });

// ── Diagnose ──────────────────────────────────────────────────
btnDiag.addEventListener('click', () => {
  if (!isConnected) return;
  chrome.tabs.sendMessage(gmailTabId, { action: 'diagnose' }, (resp) => {
    if (chrome.runtime.lastError) { showResult('Cannot reach Gmail tab.', 'err'); return; }
    chrome.scripting.executeScript({
      target: { tabId: gmailTabId },
      func: info => { console.table(info); },
      args: [resp?.info || {}]
    });
    showResult('Diagnose done — open DevTools (F12) on Gmail tab to see results.', 'ok');
  });
});

// ── Result helper ─────────────────────────────────────────────
let resultTimer;
function showResult(msg, type) {
  clearTimeout(resultTimer);
  resultEl.textContent = msg;
  resultEl.className   = `result ${type} show`;
  resultTimer = setTimeout(() => resultEl.classList.remove('show'), 4000);
}

connect();
