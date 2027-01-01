// Windows WebView2 bridge-এর shim: app.html অপরিবর্তিত থাকে।
const { ipcRenderer, webUtils } = require('electron');
window.chrome = window.chrome || {};
window.chrome.webview = {
  postMessage: msg => ipcRenderer.send('native', msg),
};
ipcRenderer.on('native-reply', (_event, msg) => {
  if (window.__nativeReply) window.__nativeReply(msg);
});
// ড্র্যাগ-ড্রপ করা ফাইলের আসল পথ (মিডিয়া প্লেয়ার)
window.__getFilePath = file => {
  try { return webUtils.getPathForFile(file); } catch { return file.path || ''; }
};
