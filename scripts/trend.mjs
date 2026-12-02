// Lấy bảng nhạc đang trend thật của YouTube (mỗi vùng chỉ tốn ~1 lượt) và ghi vào data/tiles.json.
import { writeFile, readFile, mkdir } from 'node:fs/promises';
const KEY = process.env.YOUTUBE_API_KEY;
if (!KEY) { console.error('Thiếu YOUTUBE_API_KEY'); process.exit(1); }
const API = 'https://www.googleapis.com/youtube/v3';
const sec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
async function chart(region, withCat) {
  const p = new URLSearchParams({ part: 'snippet,statistics,contentDetails,status', chart: 'mostPopular', regionCode: region, maxResults: '50', key: KEY });
  if (withCat) p.set('videoCategoryId', '10');
  const r = await fetch(`${API}/videos?${p}`); const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
  return (j.items || []).filter((x) => x.status && x.status.embeddable).map((x) => ({
    id: x.id, title: x.snippet.title,
    artist: x.snippet.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(),
    thumb: (x.snippet.thumbnails.medium || x.snippet.thumbnails.default || {}).url || '',
    likes: Number(x.statistics.likeCount || 0), duration: sec(x.contentDetails.duration), published: x.snippet.publishedAt,
  })).filter((x) => x.duration >= 120 && x.duration <= 400 && !/mashup|liên khúc|lien khuc|nhạc lộn xộn|tổng hợp|playlist|compilation|nonstop|full album|\b\d+\s?k\b.*nhạc|top \d+|\d+ bài/i.test(x.title));
}
let old = { tiles: {}, stamps: {} };
try { old = JSON.parse(await readFile('data/tiles.json', 'utf8')); old.stamps = old.stamps || {}; } catch {}
const out = { ...old.tiles }, stamps = { ...old.stamps };
const REG = { 'Trend Việt Nam': 'VN', 'Trend thế giới': 'US' };
const got = {};
for (const [name, rc] of Object.entries(REG)) {
  try {
    let l = await chart(rc, true); if (l.length < 8) l = await chart(rc, false);
    if (l.length) { out[name] = l.slice(0, 40); stamps[name] = new Date().toISOString(); got[name] = l; console.log(name, l.length); }
  } catch (e) { console.warn(name, 'lỗi:', e.message); }
}
// Đang lên: bài mới ra trong 3 tuần gần đây nhưng đã lọt bảng trend
const cut = Date.now() - 21 * 864e5, seen = new Set(), rising = [];
for (const l of Object.values(got)) for (const s of l) if (!seen.has(s.id) && Date.parse(s.published) > cut) { seen.add(s.id); rising.push(s); }
if (rising.length) { out['Đang lên'] = rising.sort((a, b) => b.likes - a.likes).slice(0, 30); stamps['Đang lên'] = new Date().toISOString(); console.log('Đang lên', rising.length); }
if (!Object.keys(got).length) { console.error('Không lấy được bảng trend nào'); process.exit(1); }
await mkdir('data', { recursive: true });
await writeFile('data/tiles.json', JSON.stringify({ updatedAt: new Date().toISOString(), tiles: out, stamps }));
