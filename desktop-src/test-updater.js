// আপডেট লজিকের টেস্ট: node test-updater.js
const assert = require('assert');
const { pickUpdate, isNewer } = require('./shell/updater');

assert(isNewer('1.2.0', '1.1.0') && !isNewer('1.2.0', '1.2.0') && !isNewer('1.1.9', '1.2.0'));
const rel = (v, assets) => ({
  tag_name: 'desktop-v' + v, draft: false, prerelease: false,
  html_url: 'https://example.test/' + v, body: 'notes',
  assets: assets.map(name => ({
    name, browser_download_url: 'https://example.test/' + name,
    size: 123, digest: 'sha256:abc',
  })),
});
const releases = [
  rel('1.3.0', ['bishwo-monitor-1.3.0-windows-x64-setup.exe',
    'bishwo-monitor-1.3.0-mac-x64.zip', 'bishwo-monitor-1.3.0-mac-arm64.zip',
    'bishwo-monitor-1.3.0-linux-x64.AppImage', 'bishwo-monitor-1.3.0-linux-x64.deb',
    'pakhi-footprint-1.3.0-windows-x64-setup.exe']),
  rel('1.2.0', ['bishwo-monitor-1.2.0-windows-x64-setup.exe']),
  { tag_name: 'other-v9.9.9', assets: [] },
];
for (const [platform, arch, suffix] of [
  ['win32', 'x64', 'windows-x64-setup.exe'],
  ['darwin', 'x64', 'mac-x64.zip'],
  ['darwin', 'arm64', 'mac-arm64.zip'],
  ['linux', 'x64', 'linux-x64.AppImage'],
]) {
  const u = pickUpdate(releases, 'bishwo-monitor', '1.2.0', platform, arch);
  assert(u && u.version === '1.3.0' && u.asset.name.endsWith(suffix), platform + arch);
  assert.strictEqual(u.asset.sha256, 'abc');
  assert.strictEqual(pickUpdate(releases, 'bishwo-monitor', '1.3.0', platform, arch), null);
}
assert.strictEqual(pickUpdate(releases, 'xauusd-journal', '1.0.0', 'win32', 'x64'), null);
console.log('updater tests PASS');
