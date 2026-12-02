// Bảng nhạc trend lấy từ nhiều nguồn ngoài YouTube (Apple Music charts + iTunes), ghi vào data/tiles.json.
// YouTube chỉ dùng để tìm video phát cho từng bài (kết quả nhớ trong data/idmap.json nên rất ít tốn lượt).
import { writeFile, readFile, mkdir } from 'node:fs/promises';
const KEY = process.env.YOUTUBE_API_KEY;
const API = 'https://www.googleapis.com/youtube/v3';
const sec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const BAD = /mashup|liên khúc|tổng hợp|playlist|compilation|nonstop|full album|karaoke|beat|instrumental|reaction|shorts|teaser|behind/i;
const rj = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'Hit1M/1.0' } }); if (!r.ok) throw new Error(u.split('?')[0] + ' ' + r.status); return r.json(); };
const rd = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };
const key = (a, n) => (a + '|' + n).toLowerCase().replace(/\s+/g, ' ').trim();

// 1) Nguồn bảng xếp hạng
const apple = async (cc, n = 50) => (await rj(`https://rss.marketingtools.apple.com/api/v2/${cc}/music/most-played/${n}/songs.json`)).feed.results
  .map((x, i) => ({ name: x.name, artist: x.artistName, rank: i, released: x.releaseDate || '' }));
const itunes = async (artist, cc) => {
  const j = await rj(`https://itunes.apple.com/search?${new URLSearchParams({ term: artist, entity: 'song', attribute: 'artistTerm', country: cc, limit: '12' })}`);
  return (j.results || []).filter((x) => x.trackName && x.artistName).map((x) => ({ name: x.trackName, artist: x.artistName, released: (x.releaseDate || '').slice(0, 10), rank: 99 }));
};
const src = {};
for (const [name, cc] of [['Trend Việt Nam', 'vn'], ['Trend thế giới', 'us']]) { try { src[name] = await apple(cc); console.log(name, 'Apple', src[name].length); } catch (e) { console.warn(name, e.message); } }
const taste = (await rd('data/artists.json', [])).map((s) => s.toLowerCase());
const mine = [];
for (const a of taste.slice(0, 25)) { try { mine.push(...(await itunes(a, 'vn')).filter((s) => s.artist.toLowerCase().includes(a.split(' - ')[0].toLowerCase()))); } catch (e) { console.warn(a, e.message); } }
const cut = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
const uniq = (l) => { const s = new Set(); return l.filter((x) => { const k = key(x.artist, x.name); return !s.has(k) && s.add(k); }); };
const fromChart = (src['Trend Việt Nam'] || []).filter((s) => taste.some((a) => s.artist.toLowerCase().includes(a.split(' - ')[0])));
const likeYou = uniq([...fromChart, ...mine.filter((s) => s.released >= cut).sort((a, b) => b.released.localeCompare(a.released))]).slice(0, 40);
const rising = uniq((src['Trend Việt Nam'] || []).filter((s) => s.released >= new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10))).slice(0, 30);
const want = { 'Gu của nhà mình': likeYou, 'Trend Việt Nam': (src['Trend Việt Nam'] || []).slice(0, 40), 'Đang lên': rising, 'Trend thế giới': (src['Trend thế giới'] || []).slice(0, 30) };

// 2) Tìm video YouTube cho từng bài (có nhớ lại)
const old = await rd('data/tiles.json', { tiles: {}, stamps: {} });
const idmap = old.idmap || {};
let budget = 30, dead = !KEY;
async function yt(path, p) { const r = await fetch(`${API}/${path}?${new URLSearchParams({ ...p, key: KEY })}`); const j = await r.json(); if (!r.ok) { const e = new Error((j.error && j.error.message) || r.status); e.quota = r.status === 403; throw e; } return j; }
async function resolve(s) {
  const k = key(s.artist, s.name), hit = idmap[k];
  if (hit !== undefined && (hit || Date.now() - (idmap[k + '#t'] || 0) < 3 * 864e5)) return hit || null;
  if (dead || budget <= 0) return null;
  budget--;
  try {
    const r = await yt('search', { part: 'snippet', type: 'video', videoCategoryId: '10', maxResults: '5', q: `${s.artist} ${s.name} official` });
    const ids = (r.items || []).map((x) => x.id.videoId).join(','); if (!ids) { idmap[k] = 0; idmap[k + '#t'] = Date.now(); return null; }
    const v = await yt('videos', { part: 'snippet,contentDetails,status,statistics', id: ids });
    const first = s.name.toLowerCase().replace(/\(.*?\)/g, '').trim().slice(0, 6);
    const ok = (v.items || []).filter((x) => x.status.embeddable && !BAD.test(x.snippet.title) && sec(x.contentDetails.duration) >= 100 && sec(x.contentDetails.duration) <= 420);
    const best = ok.find((x) => x.snippet.title.toLowerCase().includes(first)) || null;
    if (best) { idmap[k] = { id: best.id, d: sec(best.contentDetails.duration), l: Number(best.statistics.likeCount || 0), p: best.snippet.publishedAt }; return idmap[k]; }
    idmap[k] = 0; idmap[k + '#t'] = Date.now(); return null;
  } catch (e) { if (e.quota) dead = true; console.warn('tìm video lỗi:', e.message); return null; }
}
const out = { ...old.tiles }, stamps = { ...(old.stamps || {}) }; let any = 0;
for (const [name, list] of Object.entries(want)) {
  budget = 10; // mỗi bảng được tìm tối đa 10 bài mỗi lần chạy, để bảng nào cũng đầy dần
  const items = [];
  for (const s of list) { const m = await resolve(s); if (m) items.push({ id: m.id, title: `${s.artist} - ${s.name}`, artist: s.artist, thumb: `https://i.ytimg.com/vi/${m.id}/mqdefault.jpg`, likes: m.l || 0, duration: m.d || 0, published: m.p || s.released }); }
  if (items.length >= 5 || (items.length && !out[name])) { out[name] = items; stamps[name] = new Date().toISOString(); any++; console.log(name, items.length, '/', list.length); }
  else console.log(name, 'chưa đủ bài đã tìm được video (' + items.length + '/' + list.length + '), giữ bản cũ; chạy lại sau để tìm tiếp');
}
await mkdir('data', { recursive: true });
if (!any && !Object.values(want).some((l) => l.length)) { console.error('Không lấy được bảng nào'); process.exit(1); }
await writeFile('data/tiles.json', JSON.stringify({ updatedAt: new Date().toISOString(), tiles: out, stamps, idmap }));
