// Mahade-র ডেস্কটপ অ্যাপ শেল (Windows/Mac/Linux এক কোডবেস) — Windows (WinForms+WebView2) / Linux (GTK+WebKit)
// সংস্করণের একই app.html ও একই native bridge প্রোটোকল:
//   JS -> native : window.chrome.webview.postMessage({id, cmd, payload})
//   native -> JS : window.__nativeReply({id, ok, result})
// লাইভ দাম আসল ফিড থেকেই আসে (Swissquote/Coinbase/Yahoo), ভুয়া দাম নয়।
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, powerSaveBlocker, session } = require('electron');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { RELEASES_API, RELEASE_PAGE, pickUpdate, isTranslocated, macDestCandidates } = require('./updater');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let dataDir = null;

function ensureDataDir() {
  dataDir = path.join(app.getPath('appData'), CFG.dataDirName);
  fs.mkdirSync(dataDir, { recursive: true });
  return dataDir;
}

// ---------- HTTP helpers (Windows/Linux সংস্করণের মতোই ফিড ও টাইমআউট) ----------
async function getText(url, ua, timeoutMs = 20000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': ua || CFG.userAgent },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.text();
}
async function tryJson(url, ua, timeoutMs) {
  try { return JSON.parse(await getText(url, ua, timeoutMs)); } catch { return null; }
}
const nowMs = () => Date.now();

// ---------- বিশ্ব মনিটর ----------
async function livePrices() {
  const urls = {
    xau: 'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
    xag: 'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAG/USD',
    btc: 'https://api.coinbase.com/v2/prices/BTC-USD/spot',
  };
  const out = {};
  await Promise.all(Object.entries(urls).map(async ([k, u]) => { out[k] = await tryJson(u); }));
  out.fetchedAt = nowMs();
  return out;
}
async function marketMinute() {
  const symbols = { dxy: 'DX-Y.NYB', oil: 'CL=F', goldFutures: 'GC=F' };
  const out = {};
  await Promise.all(Object.entries(symbols).map(async ([k, s]) => {
    out[k] = await tryJson(
      'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?interval=5m&range=1d',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36');
  }));
  out.fetchedAt = nowMs();
  return out;
}
function readCache(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return [doc.data, doc.fetchedAt];
  } catch { return [null, 0]; }
}
function writeCache(file, data, fetchedAt) {
  try { fs.writeFileSync(file, JSON.stringify({ fetchedAt, data })); } catch {}
}
async function fetchCalendar(force) {
  const cachePath = path.join(dataDir, 'calendar-cache.json');
  const [cached, cachedAt] = readCache(cachePath);
  if (cached !== null && nowMs() - cachedAt < 3600000 && !force)
    return { data: cached, fetchedAt: cachedAt, fromCache: true, error: null };
  try {
    const data = JSON.parse(await getText('https://nfs.faireconomy.media/ff_calendar_thisweek.json'));
    const at = nowMs(); writeCache(cachePath, data, at);
    return { data, fetchedAt: at, fromCache: false, error: null };
  } catch (e) {
    if (cached !== null) return { data: cached, fetchedAt: cachedAt, fromCache: true, error: String(e) };
    return { data: null, fetchedAt: 0, fromCache: false, error: String(e) };
  }
}
async function fetchHeadlines(force) {
  const cachePath = path.join(dataDir, 'headlines-cache.json');
  const [cached, cachedAt] = readCache(cachePath);
  if (cached !== null && nowMs() - cachedAt < 3600000 && !force)
    return { data: cached, fetchedAt: cachedAt, fromCache: true, error: null };
  const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
  const [bbc, aj] = await Promise.all([
    getText('https://feeds.bbci.co.uk/news/world/rss.xml', ua).catch(() => null),
    getText('https://www.aljazeera.com/xml/rss/all.xml', ua).catch(() => null),
  ]);
  if (bbc === null && aj === null) {
    if (cached !== null) return { data: cached, fetchedAt: cachedAt, fromCache: true, error: 'feed fetch failed' };
    return { data: null, fetchedAt: 0, fromCache: false, error: 'feed fetch failed' };
  }
  const data = { bbc, aljazeera: aj };
  const at = nowMs(); writeCache(cachePath, data, at);
  return { data, fetchedAt: at, fromCache: false, error: null };
}

// ---------- পাখি ফুটপ্রিন্ট ----------
const validCode = c => typeof c === 'string' && c.length >= 2 && c.length <= 4 && /^[A-Za-z]+$/.test(c);
let fetchGate = 0; const gateWaiters = [];
async function gated(fn) {
  if (fetchGate >= 6) await new Promise(r => gateWaiters.push(r));
  fetchGate++;
  try { return await fn(); }
  finally { fetchGate--; const w = gateWaiters.shift(); if (w) w(); }
}
async function fetchQuoteRaw(base, quote) {
  if (!validCode(base) || !validCode(quote)) return null;
  return gated(() => tryJson(
    `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${base}/${quote}`,
    'PakhiFootprint/1.0', 15000));
}
function tickPath(symbol) {
  const safe = String(symbol).replace(/[^A-Za-z0-9]/g, '');
  if (!safe || safe.length > 12) throw new Error('bad symbol');
  return path.join(dataDir, 'ticks', safe + '.json');
}

// ---------- XAUUSD জার্নাল ----------
async function fetchNews(force) {
  // Windows/Linux-এর মতো: ঘণ্টায় একবারের বেশি ফেচ নয়
  const cachePath = path.join(dataDir, 'news-cache.json');
  const [cached, cachedAt] = readCache(cachePath);
  if (cached !== null && nowMs() - cachedAt < 3600000)
    return { data: cached, fetchedAt: cachedAt, fromCache: true, error: null };
  try {
    const data = JSON.parse(await getText('https://nfs.faireconomy.media/ff_calendar_thisweek.json', null, 30000));
    const at = nowMs(); writeCache(cachePath, data, at);
    return { data, fetchedAt: at, fromCache: false, error: null };
  } catch (e) {
    if (cached !== null) return { data: cached, fetchedAt: cachedAt, fromCache: true, error: String(e) };
    return { data: null, fetchedAt: 0, fromCache: false, error: String(e) };
  }
}

// ---------- ফরেক্স ওয়াচলিস্ট ----------
// ফোনের অ্যাপের মতোই: দৈনিক পরিবর্তন % Yahoo Finance স্ন্যাপশট থেকে।
async function watchlistSnapshot(symbols) {
  const list = (Array.isArray(symbols) ? symbols : [])
    .filter(s => typeof s === 'string' && /^[A-Z]{6}$/.test(s)).slice(0, 30);
  const changes = {};
  await Promise.all(list.map(async sym => {
    const y = sym === 'XAUUSD' ? 'GC=F' : sym === 'XAGUSD' ? 'SI=F' : sym + '=X';
    const data = await tryJson(
      'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(y) + '?interval=1d&range=5d',
      'Mozilla/5.0 (Android)', 15000);
    try {
      const meta = data.chart.result[0].meta;
      if (typeof meta.regularMarketChangePercent === 'number')
        changes[sym] = meta.regularMarketChangePercent;
    } catch {}
  }));
  return { changes, fetchedAt: nowMs() };
}

// ---------- bridge dispatch ----------
async function handleCommand(cmd, payload) {
  payload = payload && typeof payload === 'object' ? payload : {};
  switch (cmd) {
    case 'livePrices': return livePrices();
    case 'marketMinute': return marketMinute();
    case 'fetchCalendar': return fetchCalendar(!!payload.force);
    case 'fetchHeadlines': return fetchHeadlines(!!payload.force);
    case 'getQuote':
      return { data: await fetchQuoteRaw(payload.base || '', payload.quote || ''), fetchedAt: nowMs() };
    case 'getQuotes': {
      const pairs = Array.isArray(payload.pairs) ? payload.pairs.slice(0, 12) : [];
      const quotes = await Promise.all(pairs.map(async p => ({
        symbol: String(p[0]) + String(p[1]),
        data: await fetchQuoteRaw(String(p[0]), String(p[1])),
      })));
      return { quotes, fetchedAt: nowMs() };
    }
    case 'loadTicks': {
      const p = tickPath(payload.symbol || '');
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '[]';
    }
    case 'saveTicks': {
      const data = payload.data;
      if (typeof data !== 'string' || data.length > 8000000) return false;
      if (!Array.isArray(JSON.parse(data))) return false;
      const p = tickPath(payload.symbol || '');
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p + '.tmp', data); fs.renameSync(p + '.tmp', p);
      return true;
    }
    case 'loadState': {
      const p = path.join(dataDir, 'state.json');
      return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
    }
    case 'saveState': {
      const p = path.join(dataDir, 'state.json');
      fs.writeFileSync(p + '.tmp', JSON.stringify(payload));
      fs.renameSync(p + '.tmp', p);
      return true;
    }
    case 'fetchNews': return fetchNews(!!payload.force);
    case 'watchlistSnapshot': return watchlistSnapshot(payload.symbols);
    case 'checkForUpdates': checkForUpdates(true); return true;
    case 'showAbout': showAbout(); return true;
    case 'fullscreen':
      if (win) win.setFullScreen(!win.isFullScreen());
      return true;
    case 'getAutostart': return getAutostart();
    case 'setAutostart': return setAutostart(!!payload.enabled);
    default: {
      // মাহাদে মেইলের কমান্ড (mail.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('mail')) {
        const mail = require('./mail');
        mail.init(dataDir);
        const r = await mail.handleMailCommand(win, cmd, payload);
        if (r !== undefined) return r;
      }
      // মাহাদে অফিসের কমান্ড (office.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('office')) {
        const office = require('./office');
        office.init(dataDir);
        const r = await office.handleOfficeCommand(win, cmd, payload);
        if (r !== undefined) return r;
      }
      // মাহাদে মিডিয়া প্লেয়ারের কমান্ড (media.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('media')) {
        const media = require('./media');
        media.init(win);
        const r = await media.handleMediaCommand(cmd, payload);
        if (r !== undefined) return r;
      }
      // মার্কেট পালসের কমান্ড (pulse.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('pulse')) {
        const pulse = require('./pulse');
        const r = await pulse.handlePulseCommand(cmd, payload);
        if (r !== undefined) return r;
      }
      // গোল্ড ট্রেডার সিস্টেমের কমান্ড (gold.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('gold')) {
        const gold = require('./gold');
        const r = await gold.handleGoldCommand(cmd, payload);
        if (r !== undefined) return r;
      }
      // পাখি ব্রাউজারের কমান্ড (browser.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('browser')) {
        const browser = require('./browser');
        const r = await browser.handleBrowserCommand(cmd, payload);
        if (r !== undefined && r !== null) return r;
      }
      // ভিডিও ডাউনলোডারের কমান্ড (downloader.js শুধু ওই অ্যাপেই থাকে)
      if (cmd.startsWith('dl')) {
        const dl = require('./downloader');
        dl.init(win, dataDir);
        const r = await dl.handleDownloaderCommand(cmd, payload);
        if (r !== undefined) return r;
      }
      return null;
    }
  }
}

// ---------- About / আপডেট ----------
function showAbout() {
  const about = new BrowserWindow({
    width: 380, height: 460, resizable: false, title: 'About',
    parent: win || undefined, modal: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  about.setMenuBarVisibility(false);
  about.loadFile(path.join(__dirname, 'about.html'));
}
// ---------- আপডেট (GitHub Releases) ----------
function autostartFile() {
  return path.join(app.getPath('home'), '.config', 'autostart', CFG.appId + '.desktop');
}
function getAutostart() {
  if (process.platform === 'linux') return fs.existsSync(autostartFile());
  return app.getLoginItemSettings().openAtLogin;
}
function setAutostart(enabled) {
  if (process.platform === 'linux') {
    const f = autostartFile();
    if (enabled) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const exe = process.env.APPIMAGE || process.execPath;
      fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=${CFG.displayName}\nExec="${exe}"\nX-GNOME-Autostart-enabled=true\n`);
    } else { try { fs.unlinkSync(f); } catch {} }
    return enabled;
  }
  app.setLoginItemSettings({ openAtLogin: enabled });
  return enabled;
}

async function downloadAsset(asset, dest) {
  const res = await fetch(asset.url, { headers: { 'User-Agent': CFG.userAgent } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  let done = 0;
  for await (const chunk of res.body) {
    hash.update(chunk); done += chunk.length;
    if (win && asset.size) win.setProgressBar(done / asset.size);
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
  }
  await new Promise((r, j) => out.end(e => e ? j(e) : r()));
  if (win) win.setProgressBar(-1);
  if (asset.sha256 && hash.digest('hex') !== asset.sha256)
    throw new Error('sha256 mismatch');
}
const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, e => e ? reject(e) : resolve()));

// ডাউনলোড করা ফাইল দিয়ে আপডেট বসানো; সফল হলে অ্যাপ বন্ধ/রিস্টার্ট হবে।
async function installUpdate(update) {
  const dir = path.join(app.getPath('temp'), CFG.appId + '-update');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, update.asset.name);
  await downloadAsset(update.asset, file);
  if (process.platform === 'win32') {
    spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
  } else if (process.platform === 'linux') {
    fs.chmodSync(file, 0o755);
    const current = process.env.APPIMAGE;
    if (current) { // AppImage নিজেকে বদলে নতুনটা চালু করে
      const backup = current + '.old';
      try { fs.renameSync(current, backup); } catch {}
      fs.copyFileSync(file, current); fs.chmodSync(current, 0o755);
      spawn(current, [], { detached: true, stdio: 'ignore' }).unref();
      app.quit();
    } else { shell.showItemInFolder(file); }
  } else if (process.platform === 'darwin') {
    // Electron-এর ASAR প্যাচ .asar ফাইলকে ফোল্ডার ভাবে, তাই fs.rmSync
    // .app মোছার সময় ENOTDIR দেয়। /bin/rm দিয়ে মোছো (প্যাচের বাইরে)।
    const removePath = p => run('/bin/rm', ['-rf', p]);
    const extract = path.join(dir, 'extracted');
    await removePath(extract);
    fs.mkdirSync(extract, { recursive: true });
    await run('/usr/bin/ditto', ['-x', '-k', file, extract]);
    // zip-এ .app সরাসরি থাকতে পারে, আবার ফোল্ডারের ভেতরেও থাকতে পারে
    // (যেমন mahade-office-darwin-x64/Mahade Office.app) — recursive খোঁজো।
    // .app-এর ভেতরে ঢুকবে না (ওর ভেতরেও .app থাকতে পারে)।
    const findApp = dirPath => {
      for (const n of fs.readdirSync(dirPath)) {
        const p = path.join(dirPath, n);
        if (n.endsWith('.app')) return p;
        try {
          if (fs.statSync(p).isDirectory()) {
            const found = findApp(p);
            if (found) return found;
          }
        } catch {}
      }
      return null;
    };
    const src = findApp(extract);
    if (!src) throw new Error('no .app in zip');
    const newApp = path.basename(src);
    // নিজে ডাউনলোড করা unsigned অ্যাপে Gatekeeper-এর quarantine সরানো
    await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', src]).catch(() => {});
    const exe = app.getPath('exe'); // .../Name.app/Contents/MacOS/Name
    const currentApp = exe.split('/Contents/MacOS/')[0];
    // App Translocation: অ্যাপ Applications-এর বাইরে থেকে চললে macOS তাকে
    // read-only অস্থায়ী জায়গা থেকে চালায়, সেখানে নতুন সংস্করণ বসানো যায় না
    // (ditto ব্যর্থ হয়)। তখন নতুন সংস্করণ সরাসরি /Applications-এ, না পারলে
    // ~/Applications-এ বসিয়ে সেখান থেকে খোলো — Mahade-কে কিছু করতে হবে না।
    const translocated = isTranslocated(currentApp);
    const candidates = macDestCandidates(currentApp, newApp, os.homedir());
    let lastErr = null;
    for (const dest of candidates) {
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const staging = dest + '.new';
        await removePath(staging);
        await run('/usr/bin/ditto', [src, staging]);
        await removePath(dest);
        fs.renameSync(staging, dest);
        await run('/usr/bin/open', ['-n', dest]);
        app.quit();
        return;
      } catch (e) { lastErr = e; }
    }
    if (translocated) {
      const err = new Error('app translocated; could not install to Applications');
      err.translocated = true;
      err.cause = lastErr;
      throw err;
    }
    throw lastErr || new Error('update install failed');
  }
}

let updateBusy = false;
let pendingUpdate = null;
// নীরব আপডেট ইঙ্গিত: পপআপ নয় — মেনুতে লেখা বদল, Mac Dock-এ ব্যাজ,
// আর অ্যাপের পেজে ছোট খবর (⋮ মেনুতে ইঙ্গিত দেখানোর জন্য)।
function signalUpdateAvailable(update) {
  pendingUpdate = update;
  try {
    const menu = Menu.getApplicationMenu();
    const item = menu && menu.items[0] && menu.items[0].submenu &&
      menu.items[0].submenu.items.find(i => i.id === 'updateItem');
    if (item) item.label =
      `⬆️ নতুন সংস্করণ ${update.version} — আপডেট দেখো / Update ${update.version} available`;
  } catch {}
  try { if (process.platform === 'darwin' && app.dock) app.dock.setBadge('1'); } catch {}
  try {
    if (win && !win.isDestroyed())
      win.webContents.send('native-reply',
        { id: '__updateAvailable', ok: true, result: { version: update.version } });
  } catch {}
}
async function checkForUpdates(manual) {
  if (updateBusy) return;
  updateBusy = true;
  try {
    const releases = JSON.parse(await getText(RELEASES_API, CFG.userAgent, 30000));
    const update = pickUpdate(releases, CFG.appId, CFG.version,
      process.platform, process.arch);
    if (update && !manual) {
      // অ্যাপ খুললেই পপআপ নয় (Mahade-এর অনুরোধ) — শুধু নীরব ইঙ্গিত।
      signalUpdateAvailable(update);
    } else if (update) {
      const r = await dialog.showMessageBox(win, {
        type: 'info', title: 'আপডেট / Update',
        message: `নতুন সংস্করণ ${update.version} এসেছে। / New version ${update.version} is available.`,
        detail: 'এখনই ডাউনলোড করে আপডেট করবে? / Download and update now?',
        buttons: ['আপডেট করো / Update now', 'পরে / Later'],
      });
      if (r.response === 0) {
        try { await installUpdate(update); }
        catch (e) {
          if (win) win.setProgressBar(-1);
          if (e && e.translocated) {
            // অ্যাপটা Applications ফোল্ডারে নেই বলে macOS আপডেট বসাতে দিচ্ছে না।
            const r3 = await dialog.showMessageBox(win, {
              type: 'warning', title: 'আপডেট / Update',
              message: 'অ্যাপটা Applications ফোল্ডারে নিয়ে তারপর খুললে আপডেট হবে। / Move the app to the Applications folder, then reopen it to update.',
              detail: 'এখন অ্যাপটা Downloads বা zip থেকে চলছে, তাই macOS নতুন সংস্করণ বসাতে দিচ্ছে না। Finder-এ অ্যাপটা টেনে Applications ফোল্ডারে রাখো, তারপর সেখান থেকে খোলো। / The app is running from Downloads or a zip, so macOS will not let it update in place.',
              buttons: ['Applications ফোল্ডার খোলো / Open Applications', 'ডাউনলোড পেজ / Download page', 'বন্ধ / Close'],
            });
            if (r3.response === 0) shell.openPath('/Applications');
            else if (r3.response === 1) shell.openExternal(update.pageUrl || RELEASE_PAGE);
            return;
          }
          const r2 = await dialog.showMessageBox(win, {
            type: 'warning', title: 'আপডেট / Update',
            message: 'অটোমেটিক আপডেট হয়নি। / Automatic update failed.',
            detail: String(e && e.message || e) +
              '\n\nডাউনলোড পেজ থেকে হাতে ইনস্টল করতে পারো। / You can install manually from the download page.',
            buttons: ['ডাউনলোড পেজ / Download page', 'বন্ধ / Close'],
          });
          if (r2.response === 0) shell.openExternal(update.pageUrl || RELEASE_PAGE);
        }
      }
    } else if (manual) {
      dialog.showMessageBox(win, {
        type: 'info', title: 'আপডেট / Update',
        message: `তুমি সর্বশেষ সংস্করণই (${CFG.version}) ব্যবহার করছো। / You are on the latest version (${CFG.version}).`,
      });
    }
  } catch (e) {
    if (manual) dialog.showMessageBox(win, {
      type: 'warning', title: 'আপডেট / Update',
      message: 'আপডেট দেখা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করো। / Could not check for updates.',
    });
  } finally { updateBusy = false; }
}

// ---------- window ----------
function createWindow() {
  ensureDataDir();
  let bounds = { width: CFG.width, height: CFG.height };
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'window.json'), 'utf8'));
    if (saved.w >= CFG.minWidth && saved.h >= CFG.minHeight)
      bounds = { x: saved.x, y: saved.y, width: saved.w, height: saved.h };
  } catch {}
  win = new BrowserWindow({
    ...bounds,
    minWidth: CFG.minWidth, minHeight: CFG.minHeight,
    title: CFG.displayName,
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0a0e14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: false,
    },
  });
  win.loadFile(path.join(__dirname, 'app.html'));
  // পাখি ব্রাউজার: টুলবারের নিচে muse.ai-এর ছোট জানালা (persistent লগইন)
  if (CFG.appId === 'pakhi-browser') {
    try { require('./browser').init(win); } catch {}
  }
  if (pendingUpdate) win.webContents.once('did-finish-load',
    () => signalUpdateAvailable(pendingUpdate));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const saveBounds = () => {
    if (!win || win.isFullScreen() || win.isMinimized()) return;
    const b = win.getBounds();
    try {
      fs.writeFileSync(path.join(dataDir, 'window.json'),
        JSON.stringify({ x: b.x, y: b.y, w: b.width, h: b.height }));
    } catch {}
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('close', saveBounds);
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
    if (input.key === 'Escape' && win.isFullScreen()) { win.setFullScreen(false); event.preventDefault(); }
  });
  powerSaveBlocker.start('prevent-display-sleep');
}

ipcMain.on('native', async (event, msg) => {
  try {
    const result = await handleCommand(msg.cmd, msg.payload);
    event.sender.send('native-reply', { id: msg.id, ok: true, result });
  } catch (e) {
    event.sender.send('native-reply', { id: msg.id, ok: false, result: String(e && e.message || e) });
  }
});

app.whenReady().then(() => {
  // মাহাদে অফিসের স্ক্যানারে ক্যামেরা লাগে; বাকি অ্যাপে media চাওয়া হয় না।
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === 'media');
  });
  const template = [
    {
      label: CFG.displayName,
      submenu: [
        { label: 'About', click: showAbout },
        { id: 'updateItem', label: 'আপডেট দেখো / Check for updates', click: () => checkForUpdates(true) },
        { type: 'separator' },
        { role: 'quit', label: 'বন্ধ করো / Quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'ফুল স্ক্রিন / Full Screen', accelerator: 'F11',
          click: () => win && win.setFullScreen(!win.isFullScreen()) },
        { role: 'reload' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();
  setTimeout(() => checkForUpdates(false), 4000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
// Finder/Explorer থেকে মিডিয়া ফাইল খুললে (মিডিয়া প্লেয়ার)
global.__mediaOpenFiles = [];
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  global.__mediaOpenFiles.push(filePath);
  if (win) win.webContents.send('native-reply', { id: '__openFiles', ok: true, result: [filePath] });
});
app.on('window-all-closed', () => app.quit());
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
