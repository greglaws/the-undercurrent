const RSSParser = require('rss-parser');
const fs = require('fs');
const path = require('path');

const parser = new RSSParser();

// RSS feeds for the six outlets (all independently owned)
const FEEDS = [
  { name: 'The New York Times',      url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml' },
  // Semafor replaced The Washington Post, whose RSS feeds stopped working (400/502 from
  // Sept 2026) and whose Google News fallback was rate-limited (429) from CI runners.
  { name: 'Semafor',                 url: 'https://www.semafor.com/rss.xml' },
  { name: 'The Wall Street Journal', url: 'https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness' },
  { name: 'Los Angeles Times',       url: 'https://www.latimes.com/index.rss' },
  { name: 'NPR News',                url: 'https://feeds.npr.org/1001/rss.xml' },
  { name: 'PBS NewsHour',             url: 'https://www.pbs.org/newshour/feeds/rss/headlines' },
];

async function fetchHeadlines() {
  const now = new Date();
  const today = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000); // 24 hours ago
  // Sources that barely publish on weekends/holidays (e.g. Semafor) fall back to this wider
  // window rather than contributing nothing.
  const fallbackCutoff = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const results = [];

  for (const source of FEEDS) {
    try {
      const feed = await parser.parseURL(source.url);
      // rss-parser normalises dates into isoDate; fall back to raw pubDate.
      // Missing or unparseable dates get the benefit of the doubt: kept, and sorted as newest.
      const dated = feed.items.map(item => {
        const raw = item.isoDate || item.pubDate;
        const pub = raw ? new Date(raw) : null;
        return { item, time: pub && !isNaN(pub.getTime()) ? pub.getTime() : Infinity };
      });
      // Not every feed is in date order, so sort newest first before taking the top three
      dated.sort((a, b) => b.time - a.time);
      const pick = since => dated
        .filter(d => d.time >= since.getTime())
        .map(d => (d.item.title || '').trim())
        .map(t => source.titleSuffix && t.endsWith(source.titleSuffix) ? t.slice(0, -source.titleSuffix.length) : t)
        .filter(t => t.length > 0 && !(source.exclude && source.exclude.test(t)))
        .slice(0, 3);
      let headlines = pick(cutoff);
      const recent = dated.filter(d => d.time >= cutoff.getTime());
      if (headlines.length === 0) {
        headlines = pick(fallbackCutoff);
        if (headlines.length > 0) console.log(`  … ${source.name}: nothing in 24h, using last 72h`);
      }
      results.push({
        source: source.name,
        headlines,
      });
      console.log(`  ✓ ${source.name}: ${headlines.length} headlines (${feed.items.length - recent.length} filtered)`);
    } catch (err) {
      console.warn(`  ✗ ${source.name}: ${err.message}`);
      results.push({
        source: source.name,
        headlines: [],
        error: err.message,
      });
    }
  }

  // Save today's headlines
  const dataDir = path.join(__dirname, '..', 'data');
  const headlinesDir = path.join(dataDir, 'headlines');
  if (!fs.existsSync(headlinesDir)) {
    fs.mkdirSync(headlinesDir, { recursive: true });
  }

  const outPath = path.join(headlinesDir, `${today}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ date: today, sources: results }, null, 2));
  console.log(`\nSaved to ${outPath}`);

  return { date: today, sources: results };
}

// Allow running standalone or as module
if (require.main === module) {
  console.log('Fetching headlines...\n');
  fetchHeadlines().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { fetchHeadlines };
