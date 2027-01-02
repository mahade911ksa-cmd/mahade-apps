// গোল্ড ট্রেডার সিস্টেমের ডেটা (শুধু ওই অ্যাপেই থাকে):
// COMEX গোল্ড ফিউচার্স GC=F (Yahoo Finance চার্ট API) — 30-মিনিট বার
// (গত ~60 দিন, Time Machine-এর জন্য) ও দৈনিক বার (D1 ট্রেন্ডের জন্য)।
// XM স্পট দাম থেকে সামান্য পার্থক্য থাকতে পারে — অ্যাপে লেবেল দেওয়া আছে।
// দাম কখনো বানানো হয় না; ফেচ ব্যর্থ হলে error যায়, অ্যাপ সৎভাবে বলে।
// বড় US নিউজ: ForexFactory-র সাপ্তাহিক ক্যালেন্ডার (faireconomy মিরর)।

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
let cache = null; // {at, data}
const CACHE_MS = 55 * 1000;
let newsCache = null;
const NEWS_CACHE_MS = 30 * 60 * 1000;

async function fetchBars(interval, range) {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
    encodeURIComponent('GC=F') + '?interval=' + interval + '&range=' + range;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  const r = data && data.chart && data.chart.result && data.chart.result[0];
  if (!r || !r.meta) throw new Error('no data');
  const ts = r.timestamp || [];
  const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open && q.open[i], h = q.high && q.high[i];
    const l = q.low && q.low[i], c = q.close && q.close[i];
    if ([o, h, l, c].every(v => typeof v === 'number' && v > 0))
      bars.push([ts[i], o, h, l, c]);
  }
  return { meta: r.meta, bars };
}

async function goldData() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const [m30, daily] = await Promise.all([
    fetchBars('30m', '60d'),
    fetchBars('1d', '1y').catch(() => null),
  ]);
  if (!m30.bars.length) throw new Error('no bars');
  const last = m30.bars[m30.bars.length - 1];
  const price = typeof m30.meta.regularMarketPrice === 'number' &&
    m30.meta.regularMarketPrice > 0 ? m30.meta.regularMarketPrice : last[4];
  const timeMs = (m30.meta.regularMarketTime || last[0]) * 1000;
  const data = {
    price, time: timeMs, fetchedAt: Date.now(),
    bars30: m30.bars,
    daily: daily ? daily.bars : [],
  };
  cache = { at: Date.now(), data };
  return data;
}

async function goldNews() {
  if (newsCache && Date.now() - newsCache.at < NEWS_CACHE_MS)
    return newsCache.data;
  const res = await fetch(
    'https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(20000),
    });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const all = await res.json();
  const events = (Array.isArray(all) ? all : [])
    .filter(e => e && e.country === 'USD' && e.impact === 'High')
    .map(e => ({ title: String(e.title || ''), time: Date.parse(e.date) }))
    .filter(e => isFinite(e.time))
    .sort((a, b) => a.time - b.time);
  const data = { events, fetchedAt: Date.now() };
  newsCache = { at: Date.now(), data };
  return data;
}

async function handleGoldCommand(cmd) {
  if (cmd === 'goldData') return goldData();
  if (cmd === 'goldNews') return goldNews();
  return undefined;
}

module.exports = { handleGoldCommand };
