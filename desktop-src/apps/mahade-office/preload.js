// Windows WebView2 bridge-এর shim: app.html অপরিবর্তিত থাকে।
const { ipcRenderer } = require('electron');
window.chrome = window.chrome || {};
window.chrome.webview = {
  postMessage: msg => ipcRenderer.send('native', msg),
};
ipcRenderer.on('native-reply', (_event, msg) => {
  if (window.__nativeReply) window.__nativeReply(msg);
});
