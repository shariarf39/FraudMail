/**
 * background.js — MV3 service worker.
 * Handles screenshot capture requests from content.js.
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action !== 'screenshot') return false;

  // captureVisibleTab needs the window ID of the sender tab
  const windowId = sender.tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT;

  chrome.tabs.captureVisibleTab(windowId, { format: 'png', quality: 100 }, (dataUrl) => {
    if (chrome.runtime.lastError) {
      sendResponse({ success: false, error: chrome.runtime.lastError.message });
    } else {
      sendResponse({ success: true, dataUrl });
    }
  });

  return true; // keep message channel open for async sendResponse
});
