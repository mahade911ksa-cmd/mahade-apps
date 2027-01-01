// GitHub Releases থেকে আপডেট খোঁজার বিশুদ্ধ লজিক (main.js ব্যবহার করে, টেস্টেও চলে)।
const REPO = 'mahade911ksa-cmd/mahade-apps';
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=20`;
const RELEASE_PAGE = `https://github.com/${REPO}/releases`;

function parseVersion(t) {
  return String(t).trim().replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
}
function isNewer(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}
// এই প্ল্যাটফর্মের জন্য Release asset-এর নামের ধরন
function assetPattern(appId, platform, arch) {
  if (platform === 'win32') return new RegExp(`^${appId}-.*-windows-x64-setup\\.exe$`);
  if (platform === 'darwin')
    return new RegExp(`^${appId}-.*-mac-${arch === 'arm64' ? 'arm64' : 'x64'}\\.zip$`);
  if (platform === 'linux') return new RegExp(`^${appId}-.*-linux-x64\\.AppImage$`);
  return null;
}
// releases: GitHub API-র তালিকা। সবচেয়ে নতুন desktop-vX.Y.Z রিলিজ থেকে
// এই অ্যাপ+প্ল্যাটফর্মের asset বেছে দেয়। নতুন না হলে null।
function pickUpdate(releases, appId, currentVersion, platform, arch) {
  const pat = assetPattern(appId, platform, arch);
  if (!pat || !Array.isArray(releases)) return null;
  let best = null;
  for (const rel of releases) {
    const m = /^desktop-v(\d+\.\d+\.\d+)$/.exec(rel.tag_name || '');
    if (!m || rel.draft || rel.prerelease) continue;
    if (!isNewer(m[1], currentVersion)) continue;
    if (best && !isNewer(m[1], best.version)) continue;
    const asset = (rel.assets || []).find(a => pat.test(a.name));
    if (!asset) continue;
    best = {
      version: m[1],
      notes: rel.body || '',
      pageUrl: rel.html_url || RELEASE_PAGE,
      asset: {
        name: asset.name,
        url: asset.browser_download_url,
        size: asset.size,
        sha256: (asset.digest || '').replace(/^sha256:/, '') || null,
      },
    };
  }
  return best;
}
// macOS App Translocation: quarantine-ওয়ালা অ্যাপ Applications-এর বাইরে
// (Downloads/zip) থেকে চালালে macOS তাকে read-only অস্থায়ী জায়গা থেকে
// চালায় — পথে /AppTranslocation/ থাকে, নিজের জায়গায় আপডেট বসানো যায় না।
function isTranslocated(appPath) {
  return typeof appPath === 'string' && appPath.includes('/AppTranslocation/');
}
// Mac-এ নতুন .app কোথায় বসবে তার প্রার্থী তালিকা (ক্রম অনুযায়ী চেষ্টা হবে)।
// Translocated হলে নিজের (read-only) জায়গা বাদ দিয়ে /Applications, তারপর
// ~/Applications। স্বাভাবিক হলে নিজের জায়গাতেই বদলি।
function macDestCandidates(currentApp, newApp, homeDir) {
  if (isTranslocated(currentApp) || !currentApp || !currentApp.endsWith('.app')) {
    return ['/Applications/' + newApp, homeDir + '/Applications/' + newApp];
  }
  return [currentApp];
}
module.exports = { REPO, RELEASES_API, RELEASE_PAGE, parseVersion, isNewer, assetPattern, pickUpdate, isTranslocated, macDestCandidates };
