// পাখি ব্রাউজার: muse.ai খোলার ছোট জানালা (অফিসিয়াল Muse অ্যাপ নয়)।
// লগইন session (cookies) শুধু এই কম্পিউটারেই থাকে — persistent partition,
// কোথাও পাঠানো বা লগ করা হয় না। Facebook লগইনের popup একই session-এ
// আলাদা জানালায় খোলে; muse.ai/লগইন সাইটের বাইরের লিংক সিস্টেম
// ব্রাউজারে খোলে, যাতে ছোট জানালায় আটকে না যায়।
let electron = {};
try { const e = require('electron'); if (e && typeof e === 'object') electron = e; } catch {}
const { WebContentsView, BrowserView, session, shell } = electron;

const HOME = 'https://muse.ai/';
const PARTITION = 'persist:pakhi-browser';
const TOOLBAR_H = 52;
// মূল জানালা/popup-এর ভেতরে যেসব সাইটে যাওয়া যাবে (muse + লগইন সাইট)
const ALLOWED_HOSTS = [
  'muse.ai',
  'facebook.com',
  'meta.com',
  'accounts.google.com',
  'appleid.apple.com',
];
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function isAllowedUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_HOSTS.some(h => host === h || host.endsWith('.' + h));
  } catch { return false; }
}

let win = null;
let view = null;
let wc = null;
let ses = null;
let loadError = null;

function sendState() {
  if (!win || win.isDestroyed() || !wc) return;
  let url = '';
  try { url = wc.getURL(); } catch {}
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  const nav = wc.navigationHistory;
  win.webContents.send('native-reply', {
    id: '__browserState', ok: true,
    result: {
      url, host,
      title: (() => { try { return wc.getTitle(); } catch { return ''; } })(),
      loading: (() => { try { return wc.isLoading(); } catch { return false; } })(),
      canBack: nav ? nav.canGoBack() : wc.canGoBack(),
      canForward: nav ? nav.canGoForward() : wc.canGoForward(),
      error: loadError,
    },
  });
}

function layout() {
  if (!win || win.isDestroyed() || !view) return;
  const [w, h] = win.getContentSize();
  view.setBounds({ x: 0, y: TOOLBAR_H, width: w, height: Math.max(0, h - TOOLBAR_H) });
}

function showView(show) {
  if (!view) return;
  if (typeof view.setVisible === 'function') view.setVisible(show);
  else if (win && !win.isDestroyed()) {
    if (show) win.setBrowserView(view); else win.setBrowserView(null);
  }
  if (show) layout();
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
}

// popup (Facebook লগইন) ও বাইরের লিংকের নিয়ম — মূল পেজ ও popup দুটোতেই
function wireWebContents(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(url)) {
      // একই session-এ popup, যাতে লগইন শেষে মূল পেজে ফিরতে পারে
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520, height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            session: ses,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        },
      };
    }
    openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  contents.on('did-create-window', child => {
    child.setMenuBarVisibility(false);
    wireWebContents(child.webContents);
    child.on('closed', () => { if (wc && !wc.isDestroyed()) wc.focus(); });
  });
}

function init(mainWin) {
  win = mainWin;
  ses = session.fromPartition(PARTITION);
  // ক্যামেরা/মাইক/নোটিফিকেশন জাতীয় অনুমতি এই ছোট ব্রাউজারে দেওয়া হবে না
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
  ses.setUserAgent(UA);

  const prefs = {
    session: ses,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  };
  if (WebContentsView) {
    view = new WebContentsView({ webPreferences: prefs });
    win.contentView.addChildView(view);
  } else {
    view = new BrowserView({ webPreferences: prefs });
    win.setBrowserView(view);
  }
  wc = view.webContents;
  wc.setUserAgent(UA);
  wireWebContents(wc);

  wc.on('did-start-loading', () => { loadError = null; showView(true); sendState(); });
  wc.on('did-stop-loading', sendState);
  wc.on('did-navigate', sendState);
  wc.on('did-navigate-in-page', sendState);
  wc.on('page-title-updated', sendState);
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = নিজে বাতিল করা
    loadError = desc || ('error ' + code);
    showView(false); // টুলবারের নিচে বাংলায় বার্তা + আবার চেষ্টা বাটন দেখাবে
    sendState();
  });

  win.on('resize', layout);
  layout();
  wc.loadURL(HOME).catch(() => {});
}

async function handleBrowserCommand(cmd) {
  if (!wc) return null;
  const nav = wc.navigationHistory;
  switch (cmd) {
    case 'browserBack':
      if (nav ? nav.canGoBack() : wc.canGoBack())
        nav ? nav.goBack() : wc.goBack();
      return true;
    case 'browserForward':
      if (nav ? nav.canGoForward() : wc.canGoForward())
        nav ? nav.goForward() : wc.goForward();
      return true;
    case 'browserReload': loadError = null; showView(true); wc.reload(); return true;
    case 'browserHome': loadError = null; showView(true); wc.loadURL(HOME).catch(() => {}); return true;
    case 'browserRetry': {
      loadError = null; showView(true);
      const url = wc.getURL();
      wc.loadURL(url && url !== 'about:blank' ? url : HOME).catch(() => {});
      return true;
    }
    case 'browserLogout':
      // লগইন মুছে ফেলা: cookies/storage/cache সব পরিষ্কার, তারপর হোম পেজ
      await ses.clearStorageData();
      await ses.clearCache();
      loadError = null; showView(true);
      wc.loadURL(HOME).catch(() => {});
      return true;
    case 'browserState': sendState(); return true;
    default: return null;
  }
}

module.exports = { init, handleBrowserCommand, isAllowedUrl, HOME, PARTITION, TOOLBAR_H };
