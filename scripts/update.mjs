// Cập nhật danh sách bài hát tiếng Anh có >= 1 triệu like (YouTube Data API v3).
// Chạy: YOUTUBE_API_KEY=xxx node scripts/update.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = process.env.YOUTUBE_API_KEY;
if (!KEY) {
  console.error('Thiếu biến môi trường YOUTUBE_API_KEY');
  process.exit(1);
}

const MIN_LIKES = 1_000_000;
const FRESH_DAYS = 120;        // bài mới phát hành trong 120 ngày gần đây...
const FRESH_MIN_LIKES = 20_000; // ...chỉ cần từ 20 nghìn like (chưa kịp lên 1 triệu)
const MIN_SEC = 90;
const MAX_SEC = 600;
const CHART_REGIONS = ['US', 'GB', 'AU', 'CA', 'IE', 'NZ'];
const SEARCH_REGIONS = ['US', 'GB'];
const SEARCH_QUERIES = ['official music video', 'official audio'];
const FIRST_YEAR = 2010; // quét các bài hit từ năm này đến nay
const GENRES = ['pop', 'rock', 'hip hop', 'r&b', 'country', 'dance', 'indie', 'acoustic'];
const OUT = 'data/songs.json';
const BLOCK = 'data/blocklist.json'; // mảng id video muốn loại bỏ (tuỳ chọn)
const API = 'https://www.googleapis.com/youtube/v3';

async function api(path, params) {
  const url = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: KEY })) url.searchParams.set(k, v);
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${path} ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function parseDuration(iso = '') {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

const NON_LATIN = /[Ѐ-ӿ֐-ۿऀ-෿฀-๿぀-ヿ㐀-鿿가-힯]/;

export function isFresh(v, now = Date.now()) {
  const t = Date.parse(v.snippet?.publishedAt || '');
  return Number.isFinite(t) && now - t <= FRESH_DAYS * 864e5;
}

export function isEligible(v, now = Date.now()) {
  const likes = Number(v.statistics?.likeCount || 0);
  if (likes < MIN_LIKES && !(isFresh(v, now) && likes >= FRESH_MIN_LIKES)) return false;
  const sec = parseDuration(v.contentDetails?.duration);
  if (sec < MIN_SEC || sec > MAX_SEC) return false;
  const s = v.snippet || {};
  const lang = (s.defaultAudioLanguage || s.defaultLanguage || '').toLowerCase();
  if (lang) return lang.startsWith('en');
  // Không khai báo ngôn ngữ: loại tiêu đề/kênh có chữ không phải Latin
  return !NON_LATIN.test(`${s.title} ${s.channelTitle}`);
}

function toSong(v, prev) {
  const s = v.snippet;
  const now = new Date().toISOString();
  return {
    id: v.id,
    title: s.title,
    artist: s.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(),
    thumb: s.thumbnails?.medium?.url || s.thumbnails?.default?.url || '',
    likes: Number(v.statistics.likeCount),
    views: Number(v.statistics.viewCount || 0),
    duration: parseDuration(v.contentDetails.duration),
    published: s.publishedAt,
    addedAt: prev?.addedAt || now,
  };
}

async function fetchVideos(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await api('videos', {
      part: 'snippet,statistics,contentDetails',
      id: ids.slice(i, i + 50).join(','),
      maxResults: 50,
    });
    out.push(...data.items);
  }
  return out;
}

const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const MAX_LOOKUPS = 45; // mỗi lần tra tên trên YouTube tốn 100 điểm quota

// Lấy bài đang hot từ Deezer và Apple Music (miễn phí, không cần khoá). Lỗi thì bỏ qua.
async function chartTracks() {
  const out = [];
  const getJson = async (url) => {
    const r = await fetch(url, { headers: { 'user-agent': 'hit-songs-updater' } });
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    return r.json();
  };
  try {
    const j = await getJson('https://api.deezer.com/chart/0/tracks?limit=100');
    for (const t of j.data || []) out.push({ artist: t.artist?.name, name: t.title_short || t.title });
  } catch (e) { console.warn('Deezer lỗi:', e.message); }
  for (const cc of ['us', 'gb']) {
    try {
      const j = await getJson(`https://rss.marketingtools.apple.com/api/v2/${cc}/music/most-played/100/songs.json`);
      for (const t of j.feed?.results || []) out.push({ artist: t.artistName, name: t.name });
    } catch (e) { console.warn(`Apple ${cc} lỗi:`, e.message); }
  }
  return out;
}

async function collectCandidateIds(known = []) {
  const ids = new Set();
  // 1) Bảng xếp hạng âm nhạc phổ biến theo từng quốc gia nói tiếng Anh
  for (const regionCode of CHART_REGIONS) {
    let pageToken;
    for (let page = 0; page < 2; page++) {
      try {
        const data = await api('videos', {
          part: 'id',
          chart: 'mostPopular',
          videoCategoryId: '10',
          regionCode,
          maxResults: 50,
          ...(pageToken ? { pageToken } : {}),
        });
        data.items.forEach((x) => ids.add(x.id));
        pageToken = data.nextPageToken;
        if (!pageToken) break;
      } catch (e) {
        console.warn(`Chart ${regionCode} lỗi:`, e.message);
        break;
      }
    }
  }
  // 2) Tìm các bài nhiều lượt xem nhất theo từng năm phát hành (các bài này thường đã vượt 1 triệu like)
  let quotaOut = false;
  const searchIds = async (params) => {
    if (quotaOut) return [];
    try {
      const data = await api('search', {
        part: 'id', type: 'video', videoCategoryId: '10', relevanceLanguage: 'en',
        order: 'viewCount', maxResults: 50, ...params,
      });
      return data.items.map((x) => x.id && x.id.videoId).filter(Boolean);
    } catch (e) {
      console.warn('Search lỗi:', e.message);
      if (/quota/i.test(e.message)) quotaOut = true;
      return [];
    }
  };
  const thisYear = new Date().getUTCFullYear();
  for (let y = FIRST_YEAR; y <= thisYear; y++) {
    const range = { publishedAfter: `${y}-01-01T00:00:00Z`, publishedBefore: `${y + 1}-01-01T00:00:00Z` };
    const regions = y >= thisYear - 1 ? SEARCH_REGIONS : ['US'];
    for (const q of SEARCH_QUERIES) {
      for (const regionCode of regions) (await searchIds({ q, regionCode, ...range })).forEach((id) => ids.add(id));
    }
  }
  // 2b) Bài MỚI phát hành (vài tháng gần đây), chưa chắc đã đủ 1 triệu like
  const since = (d) => new Date(Date.now() - d * 864e5).toISOString();
  for (const q of ['official music video', 'official audio', 'official lyric video', 'new song']) {
    for (const regionCode of SEARCH_REGIONS) {
      (await searchIds({ q, regionCode, publishedAfter: since(FRESH_DAYS) })).forEach((id) => ids.add(id));
    }
  }
  for (const days of [14, 45]) {
    for (const regionCode of SEARCH_REGIONS) {
      (await searchIds({ q: 'official music video', regionCode, publishedAfter: since(days), order: 'date' })).forEach((id) => ids.add(id));
    }
  }
  // 2c) Bài hot theo Deezer/Apple Music mà thư viện chưa có -> tra video chính thức trên YouTube
  const have = known.map((k) => norm(k.title + ' ' + k.artist));
  const seen = new Set();
  let lookups = 0;
  for (const t of await chartTracks()) {
    if (lookups >= MAX_LOOKUPS || quotaOut) break;
    const key = norm(t.name);
    if (!key || !t.artist || seen.has(key + norm(t.artist))) continue;
    seen.add(key + norm(t.artist));
    const a = norm(t.artist).split(' ')[0];
    if (have.some((h) => h.includes(key) && h.includes(a))) continue;
    lookups++;
    (await searchIds({ q: `${t.artist} ${t.name} official`, order: 'relevance', maxResults: 3 })).forEach((id) => ids.add(id));
  }
  console.log(`Tra thêm ${lookups} bài từ bảng xếp hạng Deezer/Apple.`);
  // 3) Theo thể loại (mọi thời đại)
  for (const g of GENRES) (await searchIds({ q: `${g} official music video`, regionCode: 'US' })).forEach((id) => ids.add(id));
  return ids;
}

async function main() {
  const lib = await readJson(OUT, { songs: [] });
  const block = new Set(await readJson(BLOCK, []));
  const prevById = new Map((lib.songs || []).map((s) => [s.id, s]));

  const ids = await collectCandidateIds(lib.songs || []);
  prevById.forEach((_, id) => ids.add(id)); // làm mới số liệu của bài đã có
  block.forEach((id) => ids.delete(id));
  console.log(`Kiểm tra ${ids.size} video...`);

  const videos = await fetchVideos([...ids]);
  const songs = videos.filter(isEligible).map((v) => toSong(v, prevById.get(v.id)));
  songs.sort((a, b) => b.likes - a.likes);

  const added = songs.filter((s) => !prevById.has(s.id)).length;
  await mkdir('data', { recursive: true });
  await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), minLikes: MIN_LIKES, freshDays: FRESH_DAYS, songs }, null, 1));
  console.log(`Xong: ${songs.length} bài (${added} bài mới).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
