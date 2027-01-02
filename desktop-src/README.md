# Mahade-র ডেস্কটপ সফটওয়্যার — এক কোডবেস, সব প্ল্যাটফর্ম

বিশ্ব মনিটর, পাখি ফুটপ্রিন্ট, XAUUSD ট্রেড জার্নাল, ফরেক্স ওয়াচলিস্ট ও
মাহাদে মেইল (IMAP/SMTP ইমেইল অ্যাপ) — Windows, Mac (Intel ও
Apple Silicon) ও Linux-এ একই কোড থেকে বিল্ড হয়। ফোনের APK-র মতোই: একবার
ইনস্টল, পরে অ্যাপের ভেতর থেকে **আপডেট দেখো / Check for updates** চাপলেই
GitHub থেকে নতুন সংস্করণ ডাউনলোড হয়ে ইনস্টল হবে। অ্যাপ খুললেও নিজে চেক করে।

## কোন ফাইল কোন প্ল্যাটফর্মের

| প্ল্যাটফর্ম | ফাইল |
|---|---|
| Windows | `<app>-<version>-windows-x64-setup.exe` |
| Mac Intel | `<app>-<version>-mac-x64.zip` |
| Mac Apple Silicon (M1/M2/M3) | `<app>-<version>-mac-arm64.zip` |
| Linux | `<app>-<version>-linux-x64.AppImage` (সুপারিশ) বা `.deb` |

সব ফাইল পাওয়া যাবে GitHub Release-এ:
https://github.com/mahade911ksa-cmd/mahade-apps/releases

## ইনস্টল

- **Windows:** setup.exe চালাও। SmartScreen সতর্কবার্তা এলে
  *More info → Run anyway*।
- **Mac:** zip খুলে `.app`-টা Applications-এ রাখো। প্রথমবার
  "developer cannot be verified" এলে অ্যাপে right-click → Open → Open,
  না হলে System Settings → Privacy & Security → Open Anyway।
  (অ্যাপ Apple দিয়ে সাইন করা নয় বলে এই সতর্কবার্তা আসে।)
- **Linux:** AppImage ফাইলে right-click → Properties → Execute অনুমতি দিয়ে
  ডাবল ক্লিক, অথবা `.deb` ইনস্টল করো। অটো-আপডেট AppImage-এই নিজে নিজে হয়;
  .deb হলে নতুন .deb হাতে ইনস্টল করতে হবে।

## আপডেট কীভাবে হয়

প্রতিটা অ্যাপ GitHub Releases-এ `desktop-vX.Y.Z` ট্যাগের সবচেয়ে নতুন
রিলিজ দেখে, নিজের প্ল্যাটফর্মের ফাইলটা ডাউনলোড করে (SHA-256 যাচাইসহ),
তারপর: Windows-এ ইনস্টলার চালু হয়, Linux AppImage নিজেকে বদলে নতুনটা
খোলে, Mac-এ নতুন `.app` পুরনোটার জায়গায় বসে আবার খোলে। কোনো ধাপে
আটকালে অ্যাপ ডাউনলোড পেজ খুলে দেবে, হাতে ইনস্টল করা যাবে।

## নতুন সংস্করণ ছাড়া (পাখির জন্য)

1. `version.json`-এ version বাড়াও (এক জায়গাতেই)।
2. অ্যাপের `app.html` বদলালে মূল `*-pc/app.html` বদলে `python3 prepare.py` চালাও।
3. `desktop-src/` GitHub repo-তে push করলেই Actions সব প্ল্যাটফর্মে বিল্ড
   করে Release তৈরি/হালনাগাদ করবে। ইনস্টল করা অ্যাপগুলো নিজে আপডেট পাবে।

লোকাল বিল্ড: `npm install && npm run prepare-apps && node build.js all`
(prepare স্ক্রিপ্টটা ইচ্ছে করেই `prepare-apps` নামে রাখা, যাতে `npm install`-এর
সময় নিজে থেকে না চলে — GitHub Actions-এ স্থানীয় ফাইল থাকে না বলে ওটা চললে
install ধাপেই build ভেঙে যায়।)
(Linux থেকে Mac বিল্ড packager দিয়ে হয়; CI-তে Mac runner-এ electron-builder।)

> নোট (২০২৬-১২-৩১): GitHub Actions workflow চালু হয়েছে — এখন থেকে desktop-src-তে push হলেই সব প্ল্যাটফর্মে বিল্ড হয়ে Release তৈরি হবে।

> নোট (২০২৬-১২-৩১): Mac build এখন Linux runner-এই হয় (packager দিয়ে),
> GitHub-এর Mac runner-এর ওপর আর নির্ভর করতে হয় না।

- ভিডিও ডাউনলোডার (Video Downloader): YouTube ভিডিও/প্লেলিস্ট, অডিও M4A/MP3।
- মার্কেট পালস (Market Pulse): গোল্ডের বড় দাম, কারেন্সি শক্তি, হিটম্যাপ, টপ গেইনার-লুজার, দামের বোর্ড; টাইমফ্রেম M30/H1/H4/D1/W1।
