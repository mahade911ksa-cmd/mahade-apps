// মাহাদে মিডিয়া প্লেয়ারের native অংশ: ফাইল/ফোল্ডার বাছা, লাইব্রেরি স্ক্যান,
// ID3 ট্যাগ (নাম/শিল্পী/অ্যালবাম/কভার), সাবটাইটেল পড়া, স্ক্রিনশট সেভ।
const { dialog } = require('electron');
const fs = require('fs');
const path = require('path');

let win = null;
function init(w) { win = w; }

const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'wma', 'aiff', 'aif', 'amr', 'mid', 'midi']);
const VIDEO_EXT = new Set(['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'flv', '3gp', 'mpg', 'mpeg', 'ts', 'm2ts', 'ogv']);
const extOf = p => (path.extname(p).slice(1) || '').toLowerCase();
const kindOf = p => AUDIO_EXT.has(extOf(p)) ? 'audio' : VIDEO_EXT.has(extOf(p)) ? 'video' : null;

function itemFor(p) {
  let st;
  try { st = fs.statSync(p); } catch { return null; }
  if (!st.isFile()) return null;
  const kind = kindOf(p);
  if (!kind) return null;
  return {
    path: p, name: path.basename(p, path.extname(p)), fileName: path.basename(p),
    folder: path.dirname(p), folderName: path.basename(path.dirname(p)),
    kind, ext: extOf(p), size: st.size, mtime: st.mtimeMs,
    title: '', artist: '', album: '', cover: '', duration: 0,
  };
}

// ---------- ID3v2 (mp3) ও FLAC/Vorbis comment হালকা পাঠ ----------
function readTags(p) {
  const out = { title: '', artist: '', album: '', cover: '' };
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const head = Buffer.alloc(10);
    fs.readSync(fd, head, 0, 10, 0);
    if (head.toString('latin1', 0, 3) === 'ID3') {
      const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) |
        ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
      const len = Math.min(size, 4 * 1024 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, 10);
      const major = head[3];
      let off = 0;
      const decode = (b, enc) => {
        try {
          if (enc === 1) return b.toString('utf16le').replace(/^﻿/, '');
          if (enc === 2) { // UTF-16BE
            const s = Buffer.alloc(b.length);
            for (let i = 0; i + 1 < b.length; i += 2) { s[i] = b[i + 1]; s[i + 1] = b[i]; }
            return s.toString('utf16le');
          }
          return b.toString('utf8');
        } catch { return ''; }
      };
      while (off + 10 <= buf.length) {
        const id = buf.toString('latin1', off, off + 4);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        let fsize;
        if (major >= 4) fsize = ((buf[off + 4] & 0x7f) << 21) | ((buf[off + 5] & 0x7f) << 14) |
          ((buf[off + 6] & 0x7f) << 7) | (buf[off + 7] & 0x7f);
        else fsize = buf.readUInt32BE(off + 4);
        if (fsize <= 0 || off + 10 + fsize > buf.length + 10) break;
        const body = buf.subarray(off + 10, Math.min(off + 10 + fsize, buf.length));
        if (id === 'TIT2' || id === 'TPE1' || id === 'TALB') {
          const txt = decode(body.subarray(1), body[0]).replace(/\0.*$/s, '').trim();
          if (id === 'TIT2') out.title = txt;
          if (id === 'TPE1') out.artist = txt;
          if (id === 'TALB') out.album = txt;
        } else if (id === 'APIC' && body.length > 14) {
          const enc = body[0];
          let i = 1;
          while (i < body.length && body[i] !== 0) i++;
          const mime = body.toString('latin1', 1, i) || 'image/jpeg';
          i += 2; // mime null + picture type
          if (enc === 1 || enc === 2) { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; }
          else { while (i < body.length && body[i] !== 0) i++; i += 1; }
          const img = body.subarray(i);
          if (img.length > 100 && img.length < 2 * 1024 * 1024)
            out.cover = `data:${mime};base64,` + img.toString('base64');
        }
        off += 10 + fsize;
      }
    }
  } catch {} finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
  return out;
}

function scanFolder(root, out, depth) {
  if (out.length >= 8000 || depth > 12) return;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= 8000) return;
    if (e.name.startsWith('.')) continue;
    const p = path.join(root, e.name);
    if (e.isDirectory()) scanFolder(p, out, depth + 1);
    else if (e.isFile()) { const it = itemFor(p); if (it) out.push(it); }
  }
}

function listDir(dir) {
  const folders = [], files = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { return { dir, folders, files, error: String(e.message || e) }; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) folders.push({ path: p, name: e.name });
    else if (e.isFile()) { const it = itemFor(p); if (it) files.push(it); }
  }
  folders.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.fileName.localeCompare(b.fileName));
  return { dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, folders, files };
}

async function handleMediaCommand(cmd, payload) {
  switch (cmd) {
    case 'mediaOpenFiles': {
      const r = await dialog.showOpenDialog(win, {
        title: 'গান / ভিডিও বাছো', properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Media', extensions: [...AUDIO_EXT, ...VIDEO_EXT] },
          { name: 'Audio', extensions: [...AUDIO_EXT] },
          { name: 'Video', extensions: [...VIDEO_EXT] },
          { name: 'All files', extensions: ['*'] },
        ],
      });
      if (r.canceled) return [];
      return r.filePaths.map(itemFor).filter(Boolean);
    }
    case 'mediaOpenFolder': {
      const r = await dialog.showOpenDialog(win, {
        title: 'ফোল্ডার বাছো', properties: ['openDirectory', 'multiSelections'],
      });
      if (r.canceled) return { folders: [], items: [] };
      const items = [];
      for (const f of r.filePaths) scanFolder(f, items, 0);
      return { folders: r.filePaths, items };
    }
    case 'mediaScanFolders': {
      const items = [];
      for (const f of (Array.isArray(payload.folders) ? payload.folders.slice(0, 30) : []))
        if (typeof f === 'string') scanFolder(f, items, 0);
      return items;
    }
    case 'mediaItemsForPaths': {
      const items = [];
      for (const p of (Array.isArray(payload.paths) ? payload.paths.slice(0, 2000) : [])) {
        if (typeof p !== 'string') continue;
        try {
          if (fs.statSync(p).isDirectory()) scanFolder(p, items, 0);
          else { const it = itemFor(p); if (it) items.push(it); }
        } catch {}
      }
      return items;
    }
    case 'mediaTags': {
      const p = String(payload.path || '');
      return kindOf(p) === 'audio' ? readTags(p) : { title: '', artist: '', album: '', cover: '' };
    }
    case 'mediaListDir': {
      const dir = String(payload.dir || '');
      return listDir(dir || require('os').homedir());
    }
    case 'mediaHome': {
      const { app } = require('electron');
      const dirs = {};
      for (const k of ['home', 'music', 'videos', 'downloads', 'desktop', 'documents']) {
        try { dirs[k] = app.getPath(k); } catch {}
      }
      return dirs;
    }
    case 'mediaFindSubtitle': {
      const p = String(payload.path || '');
      const base = p.replace(/\.[^.]+$/, '');
      for (const ext of ['.srt', '.vtt']) {
        for (const cand of [base + ext, base + '.bn' + ext, base + '.en' + ext]) {
          if (fs.existsSync(cand))
            return { path: cand, name: path.basename(cand), text: fs.readFileSync(cand, 'utf8') };
        }
      }
      return null;
    }
    case 'mediaOpenSubtitle': {
      const r = await dialog.showOpenDialog(win, {
        title: 'সাবটাইটেল ফাইল বাছো (.srt / .vtt)', properties: ['openFile'],
        filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      const p = r.filePaths[0];
      return { path: p, name: path.basename(p), text: fs.readFileSync(p, 'utf8') };
    }
    case 'mediaSaveScreenshot': {
      const data = String(payload.dataUrl || '');
      const m = data.match(/^data:image\/png;base64,(.+)$/);
      if (!m) return false;
      const r = await dialog.showSaveDialog(win, {
        title: 'স্ক্রিনশট সেভ করো',
        defaultPath: 'screenshot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png',
        filters: [{ name: 'PNG', extensions: ['png'] }],
      });
      if (r.canceled || !r.filePath) return false;
      fs.writeFileSync(r.filePath, Buffer.from(m[1], 'base64'));
      return r.filePath;
    }
    case 'mediaInitialFiles': {
      const files = (global.__mediaOpenFiles || []).concat(
        process.argv.slice(1).filter(a => kindOf(a) && fs.existsSync(a)));
      global.__mediaOpenFiles = [];
      return [...new Set(files)].map(itemFor).filter(Boolean);
    }
    default:
      return undefined;
  }
}

module.exports = { init, handleMediaCommand };
