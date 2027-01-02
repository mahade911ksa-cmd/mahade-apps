// মার্কেট পালসের ডেটা (শুধু ওই অ্যাপেই থাকে): Yahoo Finance চার্ট API থেকে
// টাইমফ্রেম অনুযায়ী % পরিবর্তন। লাইভ স্পট দাম আসে Swissquote থেকে
// (shell-এর getQuotes), এখানে শুধু ইতিহাসভিত্তিক পরিবর্তন হিসাব হয়।
// দাম কখনো বানানো হয় না — কোনো সিম্বল ব্যর্থ হলে সেটা বাদ থাকে,
// অ্যাপে "ডেটা পাওয়া যায়নি" দেখায়।
//
// টাইমফ্রেমের সংজ্ঞা (সৎভাবে যা হিসাব করা যায়):
//   M30/H1/H4 : শেষ পাওয়া দাম বনাম 30 মিনিট / 1 ঘণ্টা / 4 ঘণ্টা আগের দাম
//   D1        : শেষ পাওয়া দাম বনাম 24 ঘণ্টা আগের দাম
//   W1        : শেষ পাওয়া দাম বনাম 7 দিন আগের দাম
// ছুটি/সাপ্তাহিক বন্ধের ফাঁক পড়লে সবচেয়ে কাছের ট্রেডিং দাম নেওয়া হয় এবং
// approx=true থাকে (অ্যাপে ~ চিহ্ন ও নোট দেখায়); ফাঁক খুব বড় হলে ওই
// সিম্বলের ডেটা দেওয়া হয় না।
// গোল্ড/সিলভার/তেলের টাইমফ্রেম পরিবর্তন Yahoo ফিউচার্স (GC=F/SI=F/CL=F)
// থেকে; স্পট দামের সঙ্গে সামান্য পার্থক্য হতে পারে।

const SYMBOLS = {
  XAUUSD: 'GC=F', XAGUSD: 'SI=F', OIL: 'CL=F',
  EURUSD: 'EURUSD=X', GBPUSD: 'GBPUSD=X', USDJPY: 'USDJPY=X',
  USDCHF: 'USDCHF=X', AUDUSD: 'AUDUSD=X', USDCAD: 'USDCAD=X',
  NZDUSD: 'NZDUSD=X',
  EURGBP: 'EURGBP=X', EURJPY: 'EURJPY=X', EURCHF: 'EURCHF=X',
  EURAUD: 'EURAUD=X', EURCAD: 'EURCAD=X', EURNZD: 'EURNZD=X',
  GBPJPY: 'GBPJPY=X', GBPCHF: 'GBPCHF=X', GBPAUD: 'GBPAUD=X',
  GBPCAD: 'GBPCAD=X', GBPNZD: 'GBPNZD=X',
  AUDJPY: 'AUDJPY=X', AUDCHF: 'AUDCHF=X', AUDCAD: 'AUDCAD=X',
  AUDNZD: 'AUDNZD=X',
  CADJPY: 'CADJPY=X', CADCHF: 'CADCHF=X',
  NZDCAD: 'NZDCAD=X', NZDJPY: 'NZDJPY=X', NZDCHF: 'NZDCHF=X',
  CHFJPY: 'CHFJPY=X',
};

const TIMEFRAMES = {
  M30: { interval: '30m', range: '1mo', lookbackSec: 30 * 60, barSec: 30 * 60 },
  H1: { interval: '60m', range: '1mo', lookbackSec: 3600, barSec: 3600 },
  H4: { interval: '60m', range: '1mo', lookbackSec: 4 * 3600, barSec: 3600 },
  D1: { interval: '60m', range: '1mo', lookbackSec: 86400, barSec: 3600 },
  W1: { interval: '60m', range: '1mo', lookbackSec: 7 * 86400, barSec: 3600 },
};

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const cache = new Map(); // "interval/range" -> {at, series: {SYM: raw|null}}
const CACHE_MS = 55 * 1000;

async function fetchSeries(yahooSym, interval, range) {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
    encodeURIComponent(yahooSym) + '?interval=' + interval + '&range=' + range;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  const r = data && data.chart && data.chart.result && data.chart.result[0];
  if (!r || !r.meta) throw new Error('no data');
  const ts = r.timestamp || [];
  const quote = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  const opens = quote.open || [], closes = quote.close || [];
  const bars = [];
  for (let i = 0; i < ts.length; i++)
    if (typeof closes[i] === 'number' && closes[i] > 0)
      bars.push([ts[i], typeof opens[i] === 'number' && opens[i] > 0 ? opens[i] : closes[i], closes[i]]);
  return { meta: r.meta, bars };
}

async function seriesFor(tf) {
  const key = tf.interval + '/' + tf.range;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.series;
  const names = Object.keys(SYMBOLS);
  const series = {};
  // একসঙ্গে সর্বোচ্চ 6টা অনুরোধ — হালকা মেশিন ও ফিড দুটোর জন্যই ভালো
  for (let i = 0; i < names.length; i += 6) {
    await Promise.all(names.slice(i, i + 6).map(async name => {
      try {
        series[name] = await fetchSeries(SYMBOLS[name], tf.interval, tf.range);
      } catch { series[name] = null; }
    }));
  }
  // একটাও সফল না হলে ক্যাশে রেখো না, পরের চেষ্টায় আবার ফেচ হবে
  if (names.some(n => series[n])) cache.set(key, { at: Date.now(), series });
  return series;
}

function changeFor(raw, tf) {
  if (!raw) return null;
  const meta = raw.meta, bars = raw.bars;
  const lastBar = bars.length ? bars[bars.length - 1] : null;
  const price = typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0
    ? meta.regularMarketPrice : (lastBar ? lastBar[2] : null);
  if (!price) return null;
  const timeMs = (meta.regularMarketTime || (lastBar ? lastBar[0] : 0)) * 1000;
  let change = null, refTimeMs = 0, approx = false;
  if (lastBar) {
    // শেষ বার শেষ হওয়ার সময়ের পরের সময়কে "এখন" ধরো না — বাজার বন্ধ
    // থাকলে (সাপ্তাহিক ছুটি) হিসাবটা শেষ ট্রেডিং সময়েই আটকে থাকে।
    const endSec = Math.min(meta.regularMarketTime || Infinity, lastBar[0] + tf.barSec);
    const target = endSec - tf.lookbackSec;
    // ওই সময়ের সবচেয়ে কাছের বারের open দামই তখনকার দাম।
    let ref = null, refDiff = Infinity;
    for (const bar of bars) {
      const diff = Math.abs(bar[0] - target);
      if (diff < refDiff) { refDiff = diff; ref = bar; }
    }
    if (ref && ref[1] > 0 && refDiff <= tf.lookbackSec + tf.barSec) {
      change = (price / ref[1] - 1) * 100;
      refTimeMs = ref[0] * 1000;
      approx = refDiff > tf.barSec;
    }
  }
  if (typeof change !== 'number' || !isFinite(change)) return null;
  return { price, time: timeMs, change, refTime: refTimeMs, approx };
}

async function pulseData(tfName) {
  const tf = TIMEFRAMES[tfName] || TIMEFRAMES.H1;
  const series = await seriesFor(tf);
  const items = {};
  for (const name of Object.keys(SYMBOLS)) {
    const item = changeFor(series[name], tf);
    if (item) items[name] = item;
  }
  return { tf: TIMEFRAMES[tfName] ? tfName : 'H1', fetchedAt: Date.now(), items };
}

async function handlePulseCommand(cmd, payload) {
  if (cmd === 'pulseData') return pulseData(payload && payload.tf);
  return undefined;
}

module.exports = { handlePulseCommand, TIMEFRAMES, SYMBOLS };
