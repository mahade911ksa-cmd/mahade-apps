// এক কোডবেস থেকে Windows + Mac (Intel/Apple Silicon) + Linux বিল্ড।
// ব্যবহার: node build.js [win|mac|linux|all] [appId]
// আউটপুট: dist/<platform>/  (version আসে version.json থেকে, prepare.py দিয়ে)
const fs = require('fs');
const path = require('path');
const builder = require('electron-builder');
const { packager } = require('@electron/packager');

const APPS = [
  ['bishwo-monitor', 'Bishwo Monitor', 'com.mahade.bishwomonitor'],
  ['pakhi-footprint', 'Pakhi Footprint', 'com.mahade.pakhifootprint'],
  ['xauusd-journal', 'XAUUSD Trade Journal', 'com.mahade.xauusdjourn'],
  ['forex-watchlist', 'Forex Watchlist', 'com.mahade.forexwatchlist'],
  ['mahade-mail', 'Mahade Mail', 'com.mahade.mahademail'],
  ['mahade-office', 'Mahade Office', 'com.mahade.mahadeoffice'],
  ['mahade-media-player', 'Mahade Media Player', 'com.mahade.mahademediaplayer'],
  ['mahade-music-player', 'Mahade Music Player', 'com.mahade.mahademusicplayer'],
  ['bangla-keyboard', 'Bangla Keyboard', 'com.mahade.banglakeyboard'],
  ['video-downloader', 'Video Downloader', 'com.mahade.videodownloader'],
  ['market-pulse', 'Market Pulse', 'com.mahade.marketpulse'],
  ['gold-trader', 'Gold Trader System', 'com.mahade.goldtrader'],
  ['pakhi-browser', 'Pakhi Browser', 'com.mahade.pakhibrowser'],
];
const VERSION = JSON.parse(fs.readFileSync('version.json', 'utf8')).version;
const wantPlatform = process.argv[2] || 'all';
const wantApp = process.argv[3] || null;

async function buildWithBuilder(dir, platform) {
  const targets = {
    win: builder.Platform.WINDOWS.createTarget(),
    linux: builder.Platform.LINUX.createTarget(),
    mac: builder.Platform.MAC.createTarget(),
  }[platform];
  await builder.build({
    projectDir: path.resolve('apps', dir),
    targets,
    config: {
      directories: { output: path.resolve('dist', platform, dir) },
      // Linux থেকে Windows বিল্ডে wine ছাড়া exe-র আইকন বসানো যায় না;
      // CI-র Windows runner-এ ঠিকমতোই বসবে।
      win: { signAndEditExecutable: process.platform === 'win32' },
    },
  });
  // unpacked ফোল্ডার মুছে ফেলো: workflow-র Collect ধাপ find দিয়ে *.exe
  // খোঁজে, win-unpacked-এর ভেতরের বড় exe-টাও ধরা পড়ে artifact ও
  // Release আপলোড অযথা বিশাল হয়ে যায় (আপলোড fail হয়েছিল)।
  const outDir = path.resolve('dist', platform, dir);
  for (const sub of fs.readdirSync(outDir)) {
    if (sub.endsWith('-unpacked') || sub.endsWith('.blockmap'))
      fs.rmSync(path.join(outDir, sub), { recursive: true, force: true });
  }
  console.log('OK', dir, platform);
}

async function buildWinLocal(dir, name) {
  const { execFileSync } = require('child_process');
  const out = path.resolve('dist', 'win-local', dir);
  const [appPath] = await packager({
    dir: 'apps/' + dir, name, platform: 'win32', arch: 'x64',
    icon: 'apps/' + dir + '/icon',
    appVersion: VERSION, buildVersion: VERSION,
    out, overwrite: true, prune: true,
    ignore: [/icon\.(ico|icns)$/],
  });
  const zipDir = path.resolve('dist', 'win');
  fs.mkdirSync(zipDir, { recursive: true });
  const zip = path.join(zipDir, `${dir}-${VERSION}-windows-x64.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-qry', zip, path.basename(appPath)],
    { cwd: path.dirname(appPath) });
  console.log('OK', dir, 'win portable zip', zip);
}

async function buildMacLocal(dir, name, id) {
  // Linux থেকে electron-builder Mac বানাতে পারে না; packager দিয়ে .app + zip।
  const { execFileSync } = require('child_process');
  for (const arch of ['x64', 'arm64']) {
    const out = path.resolve('dist', 'mac-local', dir + '-' + arch);
    const [appPath] = await packager({
      dir: 'apps/' + dir, name, platform: 'darwin', arch,
      icon: 'apps/' + dir + '/icon', appBundleId: id,
      appVersion: VERSION, buildVersion: VERSION,
      out, overwrite: true, prune: true,
      appCategoryType: 'public.app-category.finance',
      extendInfo: {
        NSHighResolutionCapable: true,
        NSCameraUsageDescription:
          'Document scanner camera / ডকুমেন্ট স্ক্যানারের ক্যামেরা',
      },
      ignore: [/icon\.(ico|icns)$/],
    });
    const zipDir = path.resolve('dist', 'mac');
    fs.mkdirSync(zipDir, { recursive: true });
    const zip = path.join(zipDir, `${dir}-${VERSION}-mac-${arch}.zip`);
    fs.rmSync(zip, { force: true });
    execFileSync('zip', ['-qry', zip, path.basename(appPath)],
      { cwd: path.dirname(appPath) });
    console.log('OK', dir, 'mac', arch, zip);
  }
}

// GitHub-এ আইকন .b64 টেক্সট হিসেবে থাকে; বিল্ডের আগে আসল ফাইলে ফেরানো হয়।
function ensureIcons(dir) {
  for (const ext of ['png', 'ico', 'icns']) {
    const f = path.join('apps', dir, 'icon.' + ext);
    if (!fs.existsSync(f) && fs.existsSync(f + '.b64'))
      fs.writeFileSync(f, Buffer.from(fs.readFileSync(f + '.b64', 'utf8'), 'base64'));
  }
}

function ensureAppDeps(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join('apps', dir, 'package.json'), 'utf8'));
  const deps = Object.keys(pkg.dependencies || {});
  if (!deps.length) return;
  const missing = deps.filter(d => !fs.existsSync(path.join('apps', dir, 'node_modules', d)));
  if (!missing.length) return;
  console.log('installing app dependencies for', dir, missing.join(', '));
  const { execFileSync } = require('child_process');
  // Windows-এ npm.cmd সরাসরি execFile দিয়ে চলে না, shell লাগে
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['install', '--omit=dev', '--no-audit', '--no-fund'],
    { cwd: path.resolve('apps', dir), stdio: 'inherit',
      shell: process.platform === 'win32' });
}

(async () => {
  for (const [dir, name, id] of APPS) {
    if (wantApp && wantApp !== dir) continue;
    ensureIcons(dir);
    ensureAppDeps(dir);
    if (wantPlatform === 'all' || wantPlatform === 'win') {
      // NSIS ইনস্টলার Linux থেকে হয় না (wine লাগে); CI-র Windows runner বানায়।
      // লোকালে portable zip হয়।
      if (process.platform === 'win32') await buildWithBuilder(dir, 'win');
      else await buildWinLocal(dir, name);
    }
    if (wantPlatform === 'all' || wantPlatform === 'linux')
      await buildWithBuilder(dir, 'linux');
    if (wantPlatform === 'all' || wantPlatform === 'mac') {
      if (process.platform === 'darwin') await buildWithBuilder(dir, 'mac');
      else await buildMacLocal(dir, name, id);
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
