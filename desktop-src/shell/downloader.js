// ভিডিও ডাউনলোডার (শুধু ওই অ্যাপেই থাকে) — হালকা রাখতে yt-dlp ও ffmpeg
// অ্যাপের ভেতরে বাঁধা নেই; প্রথমবার দরকার হলে একবার নামিয়ে dataDir/tools-এ
// রাখা হয়, তারপর আর নামে না। ডাউনলোড একটা করে চলে (4GB RAM-এর Mac-এর জন্য)।
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { dialog, shell } = require('electron');

let win = null;
let dataDir = null;
const jobs = new Map(); // jobId -> child process

function init(w, dir) { win = w; dataDir = dir; }
function emit(result) {
  if (win && !win.isDestroyed())
    win.webContents.send('native-reply', { id: '__dl', ok: true, result });
}
function toolsDir() {
  const d = path.join(dataDir, 'tools');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function toolUrls() {
  const p = process.platform, a = process.arch;
  const yt = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
  const ff = 'https://github.com/eugeneware/ffmpeg-static/releases/latest/download/';
  if (p === 'darwin') return {
    ytdlp: yt + 'yt-dlp_macos', ytdlpName: 'yt-dlp',
    ffmpeg: ff + 'ffmpeg-darwin-' + (a === 'arm64' ? 'arm64' : 'x64') + '.gz',
    ffmpegName: 'ffmpeg',
  };
  if (p === 'win32') return {
    ytdlp: yt + 'yt-dlp.exe', ytdlpName: 'yt-dlp.exe',
    ffmpeg: ff + 'ffmpeg-win32-x64.gz', ffmpegName: 'ffmpeg.exe',
  };
  return {
    ytdlp: yt + 'yt-dlp_linux', ytdlpName: 'yt-dlp',
    ffmpeg: ff + 'ffmpeg-linux-' + (a === 'arm64' ? 'arm64' : 'x64') + '.gz',
    ffmpegName: 'ffmpeg',
  };
}
async function downloadFile(url, dest, label) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(label + ' download HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  let got = 0, lastEmit = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
    if (Date.now() - lastEmit > 300) {
      lastEmit = Date.now();
      emit({ type: 'tool', label, got, total });
    }
  }
  await new Promise((resolve, reject) => out.end(err => err ? reject(err) : resolve()));
  if (total && got < total * 0.95) { fs.rmSync(tmp, { force: true }); throw new Error(label + ' incomplete'); }
  fs.renameSync(tmp, dest);
}
async function ensureTools() {
  const dir = toolsDir();
  const u = toolUrls();
  const ytdlp = path.join(dir, u.ytdlpName);
  const ffmpeg = path.join(dir, u.ffmpegName);
  if (!fs.existsSync(ytdlp) || fs.statSync(ytdlp).size < 1000000) {
    emit({ type: 'tool-start', label: 'yt-dlp' });
    await downloadFile(u.ytdlp, ytdlp, 'yt-dlp');
    fs.chmodSync(ytdlp, 0o755);
  }
  if (!fs.existsSync(ffmpeg) || fs.statSync(ffmpeg).size < 1000000) {
    emit({ type: 'tool-start', label: 'ffmpeg' });
    const gz = ffmpeg + '.gz';
    await downloadFile(u.ffmpeg, gz, 'ffmpeg');
    await new Promise((resolve, reject) => {
      fs.createReadStream(gz).pipe(zlib.createGunzip())
        .pipe(fs.createWriteStream(ffmpeg))
        .on('finish', resolve).on('error', reject);
    });
    fs.rmSync(gz, { force: true });
    fs.chmodSync(ffmpeg, 0o755);
  }
  emit({ type: 'tool-done' });
  return { ytdlp, ffmpeg };
}
function spawnEnv() {
  // Electron-কেই node হিসেবে yt-dlp-র JS runtime দেওয়া হয় (আলাদা node লাগে না)
  return { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
}
function baseArgs(ffmpeg) {
  return ['--no-warnings', '--ffmpeg-location', ffmpeg,
    '--js-runtimes', 'node:' + process.execPath,
    '--retries', '10', '--fragment-retries', '10',
    '--retry-sleep', 'http:5', '--socket-timeout', '30'];
}
async function dlInfo(url) {
  if (!/^https?:\/\//.test(String(url || ''))) throw new Error('bad url');
  const { ytdlp, ffmpeg } = await ensureTools();
  const args = [...baseArgs(ffmpeg), '-J', '--flat-playlist', String(url)];
  const json = await new Promise((resolve, reject) => {
    const child = spawn(ytdlp, args, { env: spawnEnv() });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('timeout')); }, 120000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || ('yt-dlp ' + code)));
      try { resolve(JSON.parse(out)); } catch { reject(new Error('bad info')); }
    });
  });
  const thumb = e => {
    const t = (e.thumbnails || []).slice(-1)[0];
    return (t && t.url) || (e.id ? 'https://i.ytimg.com/vi/' + e.id + '/mqdefault.jpg' : '');
  };
  if (Array.isArray(json.entries) && json.entries.length) {
    return {
      kind: 'playlist', title: json.title || 'Playlist',
      entries: json.entries.filter(Boolean).slice(0, 100).map(e => ({
        id: e.id, title: e.title || e.id, duration: e.duration || 0,
        url: e.url && /^https?:/.test(e.url) ? e.url
          : 'https://www.youtube.com/watch?v=' + e.id,
        thumbnail: thumb(e),
      })),
    };
  }
  const heights = [...new Set((json.formats || [])
    .filter(f => f.vcodec && f.vcodec !== 'none' && f.height && f.height <= 1080)
    .map(f => f.height))].sort((a, b) => b - a);
  return {
    kind: 'video', id: json.id, title: json.title || '',
    duration: json.duration || 0, thumbnail: thumb(json),
    uploader: json.uploader || '', heights,
    url: 'https://www.youtube.com/watch?v=' + json.id,
  };
}
async function dlStart(payload) {
  const jobId = String(payload.jobId || Date.now());
  const url = String(payload.url || '');
  if (!/^https?:\/\//.test(url)) throw new Error('bad url');
  const folder = String(payload.folder || '');
  if (!folder) throw new Error('no folder');
  fs.mkdirSync(folder, { recursive: true });
  const { ytdlp, ffmpeg } = await ensureTools();
  const mode = payload.mode || 'video';
  const height = Math.min(1080, Math.max(144, Number(payload.height) || 720));
  const args = [...baseArgs(ffmpeg), '--no-playlist', '--newline',
    '--progress-template',
    'DLP:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s',
    '--print', 'after_move:FILE:%(filepath)s',
    '-o', path.join(folder, '%(title).100s.%(ext)s')];
  if (mode === 'mp3') {
    args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '192K');
  } else if (mode === 'm4a') {
    args.push('-f', 'ba[ext=m4a]/ba/b');
  } else {
    args.push('-f',
      'bv*[height<=' + height + '][ext=mp4]+ba[ext=m4a]/bv*[height<=' + height + ']+ba/b[height<=' + height + ']/b',
      '--merge-output-format', 'mp4');
  }
  args.push(url);
  emit({ type: 'started', jobId });
  return await new Promise(resolve => {
    const child = spawn(ytdlp, args, { env: spawnEnv() });
    jobs.set(jobId, child);
    let errTail = '', filePath = '', cancelled = false;
    child.__cancel = () => { cancelled = true; child.kill('SIGTERM'); };
    const onLine = line => {
      line = line.trim();
      if (line.startsWith('DLP:')) {
        const [got, total, est, speed] = line.slice(4).split('|').map(Number);
        emit({ type: 'progress', jobId, got: got || 0,
          total: total || est || 0, speed: speed || 0 });
      } else if (line.startsWith('FILE:')) {
        filePath = line.slice(5);
      } else if (/\[Merger\]|\[ExtractAudio\]/.test(line)) {
        emit({ type: 'stage', jobId, stage: 'merge' });
      }
    };
    let buf = '';
    child.stdout.on('data', d => {
      buf += d;
      const lines = buf.split('\n'); buf = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', d => { errTail = (errTail + d).slice(-2000); });
    child.on('error', e => { jobs.delete(jobId); resolve({ ok: false, error: String(e.message || e) }); });
    child.on('close', code => {
      jobs.delete(jobId);
      if (buf) onLine(buf);
      if (cancelled) return resolve({ ok: false, cancelled: true });
      if (code === 0) return resolve({ ok: true, filePath });
      const last = errTail.trim().split('\n').filter(Boolean).pop() || ('yt-dlp ' + code);
      resolve({ ok: false, error: last.replace(/^ERROR:\s*/, '') });
    });
  });
}
async function handleDownloaderCommand(cmd, payload) {
  switch (cmd) {
    case 'dlTools': await ensureTools(); return true;
    case 'dlInfo': return dlInfo(payload.url);
    case 'dlStart': return dlStart(payload);
    case 'dlCancel': {
      const child = jobs.get(String(payload.jobId || ''));
      if (child && child.__cancel) child.__cancel();
      return true;
    }
    case 'dlChooseFolder': {
      const r = await dialog.showOpenDialog(win, {
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: payload.folder || undefined,
      });
      return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
    }
    case 'dlDefaultFolder': {
      const { app } = require('electron');
      return app.getPath('downloads');
    }
    case 'dlOpenFolder': shell.openPath(String(payload.folder || '')); return true;
    default: return undefined;
  }
}
module.exports = { init, handleDownloaderCommand };
