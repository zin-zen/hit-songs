// Tạo data/tiles.json: danh sách bài cho từng thẻ thể loại ở trang Tìm kiếm.
// Chạy trong GitHub Actions (có khóa YouTube) để điện thoại không tốn lượt tìm khi bấm thẻ.
import { writeFile, mkdir } from 'node:fs/promises';

const KEY = process.env.YOUTUBE_API_KEY;
if (!KEY) { console.error('Thiếu YOUTUBE_API_KEY'); process.exit(1); }
const API = 'https://www.googleapis.com/youtube/v3';
const TILES = {
  'Karaoke': 'karaoke beat chuẩn nhạc việt',
  'Tiệc tùng': 'nhạc tiệc tùng sôi động remix',
  'Thư giãn': 'nhạc chill thư giãn',
  'Tình yêu': 'nhạc tình yêu hay nhất',
  'Buồn': 'nhạc buồn tâm trạng',
  'Hứng khởi': 'nhạc năng lượng tích cực',
  'Tập trung': 'lofi nhạc tập trung học bài',
  'Ballad': 'ballad việt hay nhất',
  'Rap': 'rap việt hay nhất',
  'K-Pop': 'kpop hits mới nhất',
  'EDM': 'edm hits sôi động',
  'Thập niên 2000': 'nhạc hit 2000s',
};
async function api(path, params) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: KEY })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
const sec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

const out = {};
for (const [name, q] of Object.entries(TILES)) {
  try {
    const s = await api('search', { part: 'id', type: 'video', videoCategoryId: '10', maxResults: 25, q });
    const ids = (s.items || []).map((x) => x.id.videoId).filter(Boolean);
    if (!ids.length) continue;
    const v = await api('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') });
    out[name] = (v.items || []).map((x) => ({
      id: x.id, title: x.snippet.title,
      artist: x.snippet.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(),
      thumb: (x.snippet.thumbnails.medium || x.snippet.thumbnails.default || {}).url || '',
      likes: Number(x.statistics.likeCount || 0), duration: sec(x.contentDetails.duration), published: x.snippet.publishedAt,
    })).filter((x) => x.duration >= 60 && x.duration <= 900);
    console.log(name, out[name].length);
  } catch (e) { console.warn(name, 'lỗi:', e.message); }
}
if (!Object.keys(out).length) { console.error('Không lấy được thẻ nào, giữ nguyên file cũ.'); process.exit(1); }
await mkdir('data', { recursive: true });
await writeFile('data/tiles.json', JSON.stringify({ updatedAt: new Date().toISOString(), tiles: out }));
