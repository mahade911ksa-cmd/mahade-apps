// মাহাদে অফিস — native সাহায্য: ফাইল খোলা/সেভ ডায়ালগ, বাইনারি পড়া/লেখা,
// HTML থেকে PDF বানানো (docx→PDF, ছবি→PDF, স্ক্যান→PDF)। শুধু অফিস অ্যাপেই থাকে।
const fs = require('fs');
const path = require('path');
const { BrowserWindow, dialog } = require('electron');

let dataDir = null;
function init(dir) { dataDir = dir; }

const MAX_BYTES = 120 * 1024 * 1024; // 4GB RAM-এর Mac-এ নিরাপদ সীমা

function readFileB64(p) {
  const st = fs.statSync(p);
  if (st.size > MAX_BYTES) throw new Error('File too large / ফাইলটা অনেক বড়');
  return {
    path: p,
    name: path.basename(p),
    size: st.size,
    dataB64: fs.readFileSync(p).toString('base64'),
  };
}

async function handleOfficeCommand(win, cmd, payload) {
  payload = payload && typeof payload === 'object' ? payload : {};
  switch (cmd) {
    case 'officeOpenFile': {
      const filters = Array.isArray(payload.filters) && payload.filters.length
        ? payload.filters.map(f => ({
            name: String(f.name || 'Files'),
            extensions: (f.extensions || []).map(e => String(e).replace(/^\./, '')),
          }))
        : [{ name: 'All Files', extensions: ['*'] }];
      const r = await dialog.showOpenDialog(win, {
        properties: payload.multi ? ['openFile', 'multiSelections'] : ['openFile'],
        filters,
      });
      if (r.canceled || !r.filePaths.length) return null;
      const files = r.filePaths.map(readFileB64);
      return payload.multi ? files : files[0];
    }
    case 'officeReadFile': {
      if (!payload.path) return null;
      return readFileB64(String(payload.path));
    }
    case 'officeSaveFile': {
      const r = await dialog.showSaveDialog(win, {
        defaultPath: String(payload.defaultName || 'file'),
        filters: Array.isArray(payload.filters) && payload.filters.length
          ? payload.filters.map(f => ({
              name: String(f.name || 'Files'),
              extensions: (f.extensions || []).map(e => String(e).replace(/^\./, '')),
            }))
          : undefined,
      });
      if (r.canceled || !r.filePath) return null;
      const buf = Buffer.from(String(payload.dataB64 || ''), 'base64');
      fs.writeFileSync(r.filePath, buf);
      return { path: r.filePath, name: path.basename(r.filePath), size: buf.length };
    }
    case 'officePrintPdf': {
      // লুকানো উইন্ডোতে HTML বসিয়ে printToPDF; তারপর সেভ ডায়ালগ।
      const html = String(payload.html || '');
      if (!html) throw new Error('Nothing to print');
      const printWin = new BrowserWindow({
        show: false, width: 900, height: 1200,
        webPreferences: { nodeIntegration: false, contextIsolation: true },
      });
      try {
        await printWin.loadURL('data:text/html;charset=utf-8,' +
          encodeURIComponent(html));
        // ছবি/ফন্ট বসতে একটু সময়
        await new Promise(res => setTimeout(res, 350));
        const pdf = await printWin.webContents.printToPDF({
          pageSize: payload.pageSize || 'A4',
          landscape: !!payload.landscape,
          printBackground: true,
          margins: payload.margins || { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
        });
        const r = await dialog.showSaveDialog(win, {
          defaultPath: String(payload.defaultName || 'document.pdf'),
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (r.canceled || !r.filePath) return null;
        fs.writeFileSync(r.filePath, pdf);
        return { path: r.filePath, name: path.basename(r.filePath), size: pdf.length };
      } finally {
        if (!printWin.isDestroyed()) printWin.destroy();
      }
    }
    default:
      return undefined;
  }
}

module.exports = { init, handleOfficeCommand };
