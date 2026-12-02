// Tạo data/tiles.json: danh sách bài cho từng thẻ thể loại ở trang Tìm kiếm.
// Chạy trong GitHub Actions (có khóa YouTube) để điện thoại không tốn lượt tìm khi bấm thẻ.
import { writeFile, readFile, mkdir } from 'node:fs/promises';

const KEY = process.env.YOUTUBE_API_KEY;
if (!KEY) { console.error('Thiếu YOUTUBE_API_KEY'); process.exit(1); }
const API = 'https://www.googleapis.com/youtube/v3';
// Tên thẻ phải trùng với thẻ trong app.js. opt: recent = chỉ bài mới 12 tháng + xếp theo lượt xem; mid = video 4-20 phút; max = số giây tối đa.
const TILES = {
  'Piano bất hủ': { q: 'piano nhạc không lời bất hủ', mid: 1, max: 1200 },
  'Guitar không lời': { q: 'guitar acoustic không lời nhạc xưa', mid: 1, max: 1200 },
  'Saxophone': { q: 'saxophone hòa tấu nhạc không lời hay nhất', mid: 1, max: 1200 },
  'Violin': { q: 'violin hòa tấu nhạc không lời bất hủ', mid: 1, max: 1200 },
  'Hot hiện nay': { q: 'nhạc không lời piano cover hot nhất hiện nay', recent: 1, mid: 1, max: 1200 },
  'Nhạc xưa hòa tấu': { q: 'hòa tấu nhạc vàng bolero không lời', mid: 1, max: 1200 },
  'Tone nam': { q: 'karaoke beat tone nam nhạc việt', max: 600 },
  'Tone nữ': { q: 'karaoke beat tone nữ nhạc việt', max: 600 },
  'Nhạc trẻ hot': { q: 'karaoke beat nhạc trẻ hot nhất', recent: 1, max: 600 },
  'Trữ tình, bolero': { q: 'karaoke beat bolero trữ tình', max: 600 },
  'Song ca nam nữ': { q: 'karaoke song ca nam nữ beat chuẩn', max: 600 },
  'Song ca nhạc trẻ': { q: 'karaoke song ca nhạc trẻ beat', recent: 1, max: 600 },
  'Song ca trữ tình': { q: 'karaoke song ca bolero trữ tình', max: 600 },
  'Tiệc tùng': { q: 'nhạc tiệc tùng sôi động remix', max: 600 },
  'Thư giãn': { q: 'nhạc chill thư giãn', max: 600 },
  'Tình yêu': { q: 'nhạc tình yêu hay nhất', max: 600 },
  'Buồn': { q: 'nhạc buồn tâm trạng', max: 600 },
  'Hứng khởi': { q: 'nhạc năng lượng tích cực', max: 600 },
  'Tập trung': { q: 'lofi nhạc tập trung học bài', max: 600 },
  'Ballad': { q: 'ballad việt hay nhất', max: 600 },
  'Rap': { q: 'rap việt hay nhất', max: 600 },
  'K-Pop': { q: 'kpop hits mới nhất', max: 600 },
  'EDM': { q: 'edm hits sôi động', max: 600 },
  'Thập niên 2000': { q: 'nhạc hit 2000s', max: 600 },
};
async function api(path, params) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: KEY })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
const sec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

// Tiết kiệm lượt: giữ dữ liệu cũ, chỉ làm mới thẻ còn thiếu hoặc cũ hơn 6 ngày, tối đa 10 thẻ mỗi lần (~1.000 lượt).
let old = { tiles: {}, stamps: {} };
try { old = JSON.parse(await readFile('data/tiles.json', 'utf8')); old.stamps = old.stamps || {}; } catch {}
const out = { ...old.tiles }, stamps = { ...old.stamps };
let spent = 0;
for (const [name, o] of Object.entries(TILES)) {
  if (out[name] && out[name].length && stamps[name] && Date.now() - Date.parse(stamps[name]) < 6 * 864e5) continue;
  if (spent >= 10) break;
  try {
    spent++;
    const p = { part: 'id', type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: 40, q: o.q, regionCode: 'VN', relevanceLanguage: 'vi' };
    if (o.mid) p.videoDuration = 'medium';
    if (o.recent) { p.publishedAfter = new Date(Date.now() - 365 * 864e5).toISOString(); p.order = 'viewCount'; }
    const s = await api('search', p);
    const ids = (s.items || []).map((x) => x.id.videoId).filter(Boolean);
    if (!ids.length) continue;
    const v = await api('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') });
    out[name] = (v.items || []).map((x) => ({
      id: x.id, title: x.snippet.title,
      artist: x.snippet.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(),
      thumb: (x.snippet.thumbnails.medium || x.snippet.thumbnails.default || {}).url || '',
      likes: Number(x.statistics.likeCount || 0), duration: sec(x.contentDetails.duration), published: x.snippet.publishedAt,
    })).filter((x) => x.duration >= 90 && x.duration <= o.max).slice(0, 30);
    stamps[name] = new Date().toISOString();
    console.log(name, out[name].length);
  } catch (e) { console.warn(name, 'lỗi:', e.message); }
}
if (!Object.keys(out).length) { console.error('Không lấy được thẻ nào, giữ nguyên file cũ.'); process.exit(1); }
await mkdir('data', { recursive: true });
await writeFile('data/tiles.json', JSON.stringify({ updatedAt: new Date().toISOString(), tiles: out, stamps, idmap: old.idmap }));
