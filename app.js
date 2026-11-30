'use strict';
const { normalize, splitTitle, firstArtist, parseLrc, findLine, fmtLikes, fmtTime } = Lib;
const $ = (s) => document.querySelector(s);

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let scrub = null; // vị trí đang kéo trên thanh thời gian (0..1)
const state = {
  beat: null,
  songs: [], updatedAt: null,
  lib: LS.get('lib', []),                 // thư viện cá nhân (lưu cả bài tìm từ YouTube)
  lists: { today: [], online: [], local: [], lib: [], hist: [] },
  queue: [], idx: -1, song: null, shuffle: false,
};
const mode = () => LS.get('mode', 'yt');       // 'yt' = phát trong app (lời chuẩn), 'ext' = app nhạc ngoài
const extApp = () => LS.get('app', 'spotify');
const offKey = () => (state.beat ? 'offk:' : 'off:') + state.song.id;
const srcDur = () => (state.beat ? state.beat.duration : state.song.duration);
const offsetMs = () => (state.song ? LS.get(offKey(), 0) : 0); // chỉnh lệch lời riêng cho từng bài

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms); }

/* ---------- Đồng hồ vị trí phát ---------- */
let clock = { base: 0, startedAt: 0, running: false }; // chế độ app ngoài
let yt = null, ytPending = null, ytStart = 0;                      // chế độ YouTube

function isPlaying() {
  if (mode() === 'yt') { try { return yt && yt.getPlayerState() === 1; } catch { return false; } }
  return clock.running;
}
function pos() {
  if (mode() === 'yt') {
    try {
      if (!yt) return 0;
      // đang chiếu quảng cáo: độ dài video khác hẳn độ dài bài -> chưa chạy lời
      const d = yt.getDuration();
      if (d > 0 && state.song && Math.abs(d - srcDur()) > 8) return 0;
      return (yt.getCurrentTime() || 0) * 1000;
    } catch { return 0; }
  }
  return clock.running ? clock.base + (Date.now() - clock.startedAt) : clock.base;
}
function setPos(ms) {
  ms = Math.max(0, ms);
  if (mode() === 'yt') { try { yt.seekTo(ms / 1000, true); } catch {} }
  else { clock.base = ms; clock.startedAt = Date.now(); }
}
function togglePlay() {
  if (!state.song) return;
  if (mode() === 'yt') { try { isPlaying() ? yt.pauseVideo() : yt.playVideo(); } catch {} }
  else if (clock.running) { clock.base = pos(); clock.running = false; }
  else if (clock.base === 0) startExt();
  else { clock.startedAt = Date.now(); clock.running = true; }
  updateChrome();
}

/* ---------- Mở app nhạc ngoài ---------- */
function externalUrl(song) {
  const { artist, name } = splitTitle(song);
  const q = encodeURIComponent(`${firstArtist(artist)} ${name}`);
  switch (extApp()) {
    case 'spotify': return 'https://open.spotify.com/search/' + q;
    case 'apple': return 'https://music.apple.com/search?term=' + q;
    default: return 'https://music.youtube.com/watch?v=' + encodeURIComponent(song.id);
  }
}
const appName = () => ({ ytm: 'YouTube Music', spotify: 'Spotify', apple: 'Apple Music' }[extApp()]);
function openExternal(song) {
  const a = document.createElement('a');
  a.href = externalUrl(song); a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}
function startExt() {
  clock = { base: 0, startedAt: Date.now(), running: true };
  $('#start-box').hidden = true;
  openExternal(state.song);
}
$('#start').onclick = () => { startExt(); updateChrome(); };
$('#reopen').onclick = () => { if (state.song && mode() === 'ext') openExternal(state.song); else toast('Nút này dùng cho chế độ app nhạc ngoài'); };

/* ---------- Trình phát YouTube (chế độ trong app) ---------- */
function ensureYT(videoId, start = 0) {
  ytPending = videoId; ytStart = start;
  if (yt && yt.loadVideoById) { yt.loadVideoById({ videoId, startSeconds: start }); ytPending = null; return; }
  if (document.getElementById('yt-api')) return;
  const s = document.createElement('script');
  s.id = 'yt-api'; s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);
  window.onYouTubeIframeAPIReady = () => {
    yt = new YT.Player('player', {
      width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => { if (ytPending) { yt.loadVideoById({ videoId: ytPending, startSeconds: ytStart }); ytPending = null; } },
        onStateChange: (e) => { if (e.data === 0) { if (!nextFromParty()) playIndex(nextIndex(1)); } updateChrome(); },
      },
    });
  };
}

/* ---------- Chọn bài ---------- */
function nextIndex(dir) {
  const n = state.queue.length;
  if (state.shuffle && dir > 0 && n > 1) { let r; do r = Math.floor(Math.random() * n); while (r === state.idx); return r; }
  return state.idx + dir;
}

function playIndex(i) {
  const list = state.queue;
  if (!list.length) return;
  i = ((i % list.length) + list.length) % list.length;
  const song = list[i];
  state.idx = i; state.song = song; state.beat = null;
  try { addHist(song); renderLib(); } catch {}
  const d = splitTitle(song);
  $('#lv-cover').src = $('#mini-cover').src = song.thumb;
  $('#disc-img').src = LS.get('disc-photo', '') || song.thumb;
  $('#lv-title').textContent = $('#mini-title').textContent = d.name || song.title;
  $('#lv-artist').textContent = $('#mini-artist').textContent = d.fromTitle ? d.artist : song.artist;
  $('#t-all').textContent = fmtTime(song.duration * 1000);
  $('#mini').hidden = false;
  loadLyrics(song);
  setAccent(song);
  showOffset();
  if (mode() === 'yt') {
    if (clock.running) clock.running = false;
    $('#yt-wrap').hidden = false; $('#start-box').hidden = true;
    if (view === 'karaoke') useBeat(song, 0); else ensureYT(song.id);
  } else {
    try { yt && yt.pauseVideo(); } catch {}
    $('#yt-wrap').hidden = true;
    clock = { base: 0, startedAt: 0, running: false };
    $('#start').textContent = 'Phát trong ' + appName();
    $('#start-box').hidden = false;
  }
  openLyrics();
  updateChrome();
  render();
}

function applyLvBg(song) {
  // nền màn hình phát: ưu tiên ảnh gia đình trên đĩa, nếu chưa chọn thì dùng bìa bài hát
  const photo = LS.get('disc-photo', '');
  const src = photo || (song || state.song || {}).thumb || '';
  $('#lv').style.setProperty('--cover', src ? `url("${src.replace(/"/g, '')}")` : 'none');
}
function setAccent(song) {
  const lv = $('#lv');
  applyLvBg(song);
  lv.style.setProperty('--acc', '#1ed760');
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!state.song || state.song.id !== song.id) return;
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 12, 12);
      const d = g.getImageData(0, 0, 12, 12).data;
      let best = null, bs = -1;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        const sat = mx ? (mx - mn) / mx : 0, sc = sat * (mx / 255) + (mx > 90 ? 0.2 : 0);
        if (sc > bs) { bs = sc; best = [r, gg, b]; }
      }
      if (best) {
        const m = Math.max(...best) || 1, k = 235 / m; // làm sáng để dễ đọc trên nền tối
        lv.style.setProperty('--acc', `rgb(${best.map((x) => Math.min(255, Math.round(x * k))).join(',')})`);
      }
    };
    img.src = song.thumb;
  } catch {}
}

const PLAY_SVG = '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4.2" height="14" rx="1.3"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.3"/></svg>';
function updateChrome() {
  $('#reopen').hidden = mode() === 'yt';
  $('#mode-btn').textContent = mode() === 'yt' ? 'Trong app' : '↗ ' + appName();
  const icon = isPlaying() ? PAUSE_SVG : PLAY_SVG;
  $('#play').innerHTML = icon; $('#mini-play').innerHTML = icon;
  $('#lv').classList.toggle('playing', !!isPlaying());
}

/* ---------- Lời bài hát (LRCLIB) ---------- */
let lines = [], curLine = -2, lyricsFor = null, lastUserScroll = 0;

async function fetchLyrics(song) {
  const { artist, name } = splitTitle(song);
  const a = firstArtist(artist), dur = song.duration;
  const pick = (j) => ({ synced: j.syncedLyrics || '', plain: j.plainLyrics || '' });
  let net = false;
  try {
    const r = await fetch('https://lrclib.net/api/get?' + new URLSearchParams({ artist_name: a, track_name: name, duration: dur }));
    net = true;
    if (r.ok) { const j = await r.json(); if (j.syncedLyrics || j.plainLyrics) return pick(j); }
  } catch {}
  for (const params of [{ track_name: name, artist_name: a }, { q: `${a} ${name}` }]) {
    try {
      const r = await fetch('https://lrclib.net/api/search?' + new URLSearchParams(params));
      net = true;
      if (r.ok) {
        const arr = (await r.json()).filter((x) => x.syncedLyrics && Math.abs(x.duration - dur) <= 25)
          .sort((x, y) => Math.abs(x.duration - dur) - Math.abs(y.duration - dur));
        if (arr.length) return pick(arr[0]);
      }
    } catch {}
  }
  return net ? { synced: '', plain: '' } : null; // null = lỗi mạng, không lưu cache
}

async function loadLyrics(song) {
  lyricsFor = song.id; lines = []; curLine = -2;
  const box = $('#lyrics');
  box.innerHTML = '<p class="note">Đang tải lời bài hát...</p>';
  let data = LS.get('ly:' + song.id);
  if (!data) { data = await fetchLyrics(song); if (data) LS.set('ly:' + song.id, data); }
  if (lyricsFor !== song.id) return;
  if (!data) { box.innerHTML = '<p class="note">Không tải được lời (mất mạng?).</p>'; return; }
  lines = parseLrc(data.synced);
  if (lines.length) box.innerHTML = lines.map((l, i) => `<p data-i="${i}">${l.text ? esc(l.text) : '♪'}</p>`).join('');
  else if (data.plain) box.innerHTML = '<p class="note">Bài này chưa có lời đồng bộ theo nhạc, hiển thị lời thường:\n\n' + esc(data.plain) + '</p>';
  else box.innerHTML = '<p class="note">Chưa tìm thấy lời cho bài này.</p>';
  box.scrollTop = 0;
}

function frame() {
  requestAnimationFrame(frame);
  if ($('#lv').hidden || !state.song) return;
  const p = pos(), total = srcDur() * 1000;
  const shown = scrub !== null ? scrub * total : p;
  $('#bar-fill').style.width = Math.min(100, (shown / total) * 100) + '%';
  $('#t-cur').textContent = fmtTime(shown);
  if (mode() === 'ext' && clock.running && p > total + 4000) { clock.base = total; clock.running = false; updateChrome(); }
  if (!lines.length) {
    if (view !== 'lyrics') {
      $('#k-prev').textContent = $('#k-next').textContent = $('#k-next2').textContent = '';
      $('#k-cur').firstElementChild.textContent = lyricsFor === state.song.id ? 'Bài này chưa có lời chạy theo nhạc' : '';
      $('#k-cur').firstElementChild.style.setProperty('--p', '0%');
      $('#disc-line').textContent = '';
    }
    return;
  }
  const i = findLine(lines, p + offsetMs());
  if (view === 'karaoke' && i >= 0) {
    const t0 = lines[i].t, t1 = i + 1 < lines.length ? lines[i + 1].t : t0 + 5000;
    const f = Math.max(0, Math.min(1, (p + offsetMs() - t0) / Math.max(800, Math.min(t1 - t0, 9000) * 0.92)));
    $('#k-cur').firstElementChild.style.setProperty('--p', (f * 100).toFixed(1) + '%');
  }
  if (i === curLine) return;
  curLine = i;
  const tx = (k) => (lines[k] ? lines[k].text || '♪' : '');
  $('#k-prev').textContent = tx(i - 1); $('#k-cur').firstElementChild.textContent = i >= 0 ? tx(i) : '♪';
  $('#k-next').textContent = tx(i + 1); $('#k-next2').textContent = tx(i + 2);
  $('#disc-line').textContent = i >= 0 ? tx(i) : '';
  const kids = $('#lyrics').children;
  for (let k = 0; k < kids.length; k++) kids[k].className = k === i ? 'cur' : k < i ? 'past' : '';
  if (i >= 0 && performance.now() - lastUserScroll > 4000) {
    const el = kids[i], box = $('#lyrics');
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }
}

/* ---------- Chế độ xem: Lời / Đĩa / Karaoke ---------- */
let view = LS.get('view', 'lyrics');
const BEAT_RE = /instrumental|beat|off[\s-]*vocal|no[\s-]*vocal|karaoke|backing|inst\b/i;
const BAD_RE = /with\s*(lead\s*)?vocal|guide|cover|remix|live|reaction|lyrics?\s*video|official\s*(music\s*)?video|\bmv\b|sped|slowed|nightcore/i;
async function findBeats(song) {
  const cached = LS.get('beats2:' + song.id);
  if (cached && cached.length) return cached;
  const key = window.YT_KEY; if (!key) throw new Error('nokey');
  const { artist, name } = splitTitle(song);
  const q = `${name} ${firstArtist(artist)} instrumental karaoke beat`;
  const sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'id', type: 'video', maxResults: 15, q, key }));
  const sj = await sr.json(); if (!sr.ok) throw new Error((sj.error && sj.error.message) || sr.status);
  const ids = (sj.items || []).map((x) => x.id.videoId).filter(Boolean);
  if (!ids.length) return [];
  const vr = await fetch('https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part: 'snippet,contentDetails', id: ids.join(','), key }));
  const vj = await vr.json(); if (!vr.ok) throw new Error((vj.error && vj.error.message) || vr.status);
  const tol = Math.max(40, song.duration * 0.25), nn = normalize(name);
  const list = (vj.items || []).map((v) => ({ id: v.id, title: v.snippet.title, duration: isoSec(v.contentDetails.duration) }))
    .filter((v) => normalize(v.title).includes(nn) && BEAT_RE.test(v.title) && !BAD_RE.test(v.title) && v.duration >= 60 && v.duration <= 900 && Math.abs(v.duration - song.duration) <= tol)
    .map((v) => ({ ...v, score: (normalize(v.title).includes(nn) ? 0 : 1000) + (/instrumental|off[\s-]*vocal|no[\s-]*vocal/i.test(v.title) ? 0 : 200) + Math.abs(v.duration - song.duration) }))
    .sort((x, y) => x.score - y.score).slice(0, 5).map((v) => ({ id: v.id, title: v.title, duration: v.duration }));
  if (list.length) LS.set('beats2:' + song.id, list);
  return list;
}
async function useBeat(song, start, idx) {
  if (mode() !== 'yt') { toast('Karaoke beat chỉ dùng khi phát trong app'); return; }
  toast('Đang tìm bản beat...', 8000);
  let list = [], err = '';
  try { list = await findBeats(song); } catch (e) { err = String(e.message || e); }
  if (state.song !== song || view !== 'karaoke') return;
  if (list.length) {
    let i = idx == null ? LS.get('beatI:' + song.id, 0) : idx;
    i = ((i % list.length) + list.length) % list.length;
    LS.set('beatI:' + song.id, i);
    const b = list[i];
    state.beat = b; ensureYT(b.id, start || 0);
    $('#t-all').textContent = fmtTime(b.duration * 1000);
    toast(`Bản beat ${i + 1}/${list.length}: ${b.title}`.slice(0, 80), 4500);
  } else {
    state.beat = null; try { yt && yt.pauseVideo(); } catch {}
    toast(err === 'nokey' ? 'Cần khóa tìm kiếm YouTube (config.js) để tìm bản beat' : /quota/i.test(err) ? 'Hôm nay hết lượt tìm YouTube' : 'Không tìm thấy bản beat không giọng của bài này', 5000);
  }
  showOffset(); curLine = -2; updateChrome();
}
$('#k-sync').onclick = () => {
  if (!state.song || !lines.length) { toast('Bài này chưa có lời chạy theo nhạc'); return; }
  const off = Math.round(lines[0].t - pos());
  LS.set(offKey(), off); showOffset(); curLine = -2;
  toast('Đã căn lời theo thời điểm bạn bấm');
};
$('#k-beat').onclick = () => { if (state.song) useBeat(state.song, Math.max(0, pos() / 1000), LS.get('beatI:' + state.song.id, 0) + 1); };
function leaveBeat() {
  if (!state.beat || !state.song) return;
  const t = Math.max(0, pos() / 1000);
  state.beat = null;
  $('#t-all').textContent = fmtTime(state.song.duration * 1000);
  if (mode() === 'yt') ensureYT(state.song.id, t);
  showOffset(); curLine = -2;
}
function applyView() {
  const lv = $('#lv');
  lv.classList.remove('v-lyrics', 'v-disc', 'v-karaoke');
  lv.classList.add('v-' + view);
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  curLine = -2;
}
document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => {
  const prev = view; view = b.dataset.v; LS.set('view', view); applyView();
  if (!state.song) return;
  if (view === 'karaoke' && prev !== 'karaoke') useBeat(state.song, Math.max(0, pos() / 1000));
  else if (view !== 'karaoke' && prev === 'karaoke') leaveBeat();
}));
function discSrc() { return LS.get('disc-photo', '') || (state.song ? state.song.thumb : ''); }
function refreshDisc() { $('#disc-img').src = discSrc(); applyLvBg(); }
$('#disc-file').onchange = (e) => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    const s = 480, c = document.createElement('canvas'); c.width = c.height = s;
    const m = Math.min(img.width, img.height);
    c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s);
    try { LS.set('disc-photo', c.toDataURL('image/jpeg', 0.82)); } catch { toast('Ảnh quá lớn'); }
    URL.revokeObjectURL(url); refreshDisc(); toast('Đã đổi ảnh đĩa');
  };
  img.src = url; e.target.value = '';
};
$('#disc-reset').onclick = () => { LS.set('disc-photo', ''); refreshDisc(); };

/* ---------- Màn hình lời ---------- */
let wakeLock = null;
async function wake() { try { if ('wakeLock' in navigator && !$('#lv').hidden && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
function openLyrics() { applyView(); $('#lv').hidden = false; wake(); }
function closeLyrics() { try { toggleSheet(false); } catch {} $('#lv').hidden = true; try { wakeLock && wakeLock.release(); } catch {} }
document.addEventListener('visibilitychange', wake);
$('#lv-close').onclick = closeLyrics;
const toggleSheet = (on) => { $('#sheet').hidden = $('#sheet-bg').hidden = !on; };
$('#more-btn').onclick = () => toggleSheet($('#sheet').hidden);
$('#sheet-bg').onclick = () => toggleSheet(false);
$('#mini').onclick = (e) => { if (e.target.id !== 'mini-play') openLyrics(); };
['touchstart', 'wheel', 'pointerdown'].forEach((ev) => $('#lyrics').addEventListener(ev, () => (lastUserScroll = performance.now()), { passive: true }));

// Chạm một câu = "bây giờ đang hát câu này" -> căn lại đồng hồ
$('#lyrics').addEventListener('click', (e) => {
  const p = e.target.closest('p[data-i]');
  if (!p || !state.song) return;
  setPos(lines[+p.dataset.i].t - offsetMs());
  if (mode() === 'ext') { clock.running = true; $('#start-box').hidden = true; } // nhạc đã phát sẵn ở app khác
  lastUserScroll = 0; curLine = -2; updateChrome();
});
// Tua: chạm hoặc kéo trên thanh thời gian, thả tay thì nhảy tới đó
const barRatio = (e) => { const r = $('#bar').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
$('#bar').addEventListener('pointerdown', (e) => {
  if (!state.song) return;
  scrub = barRatio(e);
  try { $('#bar').setPointerCapture(e.pointerId); } catch {}
  e.preventDefault();
});
$('#bar').addEventListener('pointermove', (e) => { if (scrub !== null) scrub = barRatio(e); });
const endScrub = (e) => {
  if (scrub === null) return;
  const r = scrub; scrub = null;
  if (e.type !== 'pointercancel') { setPos(r * srcDur() * 1000); curLine = -2; }
};
$('#bar').addEventListener('pointerup', endScrub);
$('#bar').addEventListener('pointercancel', endScrub);

$('#play').onclick = togglePlay;
$('#mini-play').onclick = (e) => { e.stopPropagation(); togglePlay(); };
$('#next').onclick = () => { if (nextFromParty()) return; state.queue.length ? playIndex(nextIndex(1)) : toast('Hãy chọn bài từ danh sách'); };
$('#prev').onclick = () => {
  if (!state.queue.length) return;
  if (pos() > 4000) { setPos(0); curLine = -2; } else playIndex(state.idx - 1);
};
$('#shuffle').onclick = () => { state.shuffle = !state.shuffle; $('#shuffle').classList.toggle('on', state.shuffle); toast(state.shuffle ? 'Bật phát ngẫu nhiên' : 'Tắt phát ngẫu nhiên'); };
function showOffset() { const v = offsetMs() / 1000; $('#off-val').textContent = (v > 0 ? '+' : '') + String(v).replace('.', ',') + 's'; }
function bumpOffset(d) { if (!state.song) return; LS.set(offKey(), offsetMs() + d); showOffset(); curLine = -2; }
$('#off-minus2').onclick = () => bumpOffset(-2000);
$('#off-plus2').onclick = () => bumpOffset(2000);
$('#off-minus').onclick = () => bumpOffset(-500);
$('#off-plus').onclick = () => bumpOffset(500);
$('#mode-btn').onclick = () => {
  LS.set('mode', mode() === 'yt' ? 'ext' : 'yt');
  clock = { base: 0, startedAt: 0, running: false };
  try { yt && yt.pauseVideo(); } catch {}
  if (state.song) playIndex(state.idx);
  toast(mode() === 'yt' ? 'Phát trong app: lời chuẩn, giữ màn hình sáng' : 'Mở bằng ' + appName() + ': nghe được khi tắt màn hình');
};

/* ---------- Danh sách ---------- */
const inLib = (id) => state.lib.some((s) => s.id === id);
const slim = (s) => ({ id: s.id, title: s.title, artist: s.artist, thumb: s.thumb, likes: s.likes, duration: s.duration, published: s.published });

function rowHtml(s, list) {
  const d = splitTitle(s);
  const on = state.song && state.song.id === s.id;
  return `<div class="row${on ? ' playing' : ''}" data-id="${esc(s.id)}" data-l="${list}">
    <img class="art" loading="lazy" src="${esc(s.thumb)}" alt="">
    <div class="meta"><b>${esc(d.name || s.title)}</b><span>${esc(d.fromTitle ? d.artist : s.artist)}${s.likes ? ' · ' + fmtLikes(s.likes) : ''}</span></div>
    <button class="qadd" aria-label="Xếp vào hàng chờ karaoke">♫</button>
    <button class="add${inLib(s.id) ? ' in' : ''}" aria-label="Thêm vào thư viện">${inLib(s.id) ? '✓' : '＋'}</button>
  </div>`;
}
function fill(list, el) { $(el).innerHTML = state.lists[list].map((s) => rowHtml(s, list)).join(''); }

const region = () => LS.get('region', 'intl');
function computeToday() {
  const byLikes = (a, b) => b.likes - a.likes;
  const year = new Date().getFullYear();
  const take = (arr, n) => arr.slice(0, n);
  if (region() === 'vn') {
    const vn = state.songs.filter((s) => s.vn);
    const thisYear = vn.filter((s) => new Date(s.published).getFullYear() === year).sort(byLikes);
    let a = take(thisYear, 40);
    if (a.length < 40) { const ids = new Set(a.map((s) => s.id)); a = a.concat(take(vn.filter((s) => !ids.has(s.id)).sort(byLikes), 40 - a.length)); }
    return a;
  }
  const intl = state.songs.filter((s) => !s.vn);
  let a = take(intl.filter((s) => s.hot).sort(byLikes), 40);
  if (a.length < 12) {
    const ids = new Set(a.map((s) => s.id));
    a = a.concat(take(intl.filter((s) => !ids.has(s.id) && Date.now() - Date.parse(s.published) <= 120 * 864e5).sort(byLikes), 40 - a.length));
  }
  if (a.length < 12) { const ids = new Set(a.map((s) => s.id)); a = a.concat(take(intl.filter((s) => !ids.has(s.id)).sort(byLikes), 30 - a.length)); }
  return a;
}

function renderToday() {
  state.lists.today = computeToday();
  document.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.r === region()));
  $('#today-h').textContent = region() === 'vn' ? 'Hot nhất năm ' + new Date().getFullYear() : 'Hot tuần này';
  const [top, ...rest] = state.lists.today;
  $('#hero').innerHTML = top ? (() => {
    const d = splitTitle(top);
    return `<div class="hero" data-id="${esc(top.id)}" data-l="today"><img src="${esc(top.thumb)}" alt=""><div class="shade"></div>
      <div class="txt"><small>NỔI BẬT</small><b>${esc(d.name || top.title)}</b><span>${esc(d.fromTitle ? d.artist : top.artist)} · ${fmtLikes(top.likes)}</span></div></div>`;
  })() : '';
  $('#list-today').innerHTML = rest.map((s) => rowHtml(s, 'today')).join('');
  if (!top) $('#hero').innerHTML = `<p class="foot">${region() === 'vn' ? 'Chưa có nhạc Việt. Vào GitHub → Actions → Run workflow để cập nhật.' : 'Chưa có dữ liệu.'}</p>`;
  $('#date').textContent = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
  $('#updated').textContent = state.updatedAt
    ? `Danh sách cập nhật ${new Date(state.updatedAt).toLocaleDateString('vi-VN')} · ${state.songs.length} bài trong kho`
    : 'Chưa có dữ liệu. Vào GitHub → Actions → Run workflow để tạo danh sách lần đầu.';
}
function addHist(song) {
  const h = (LS.get('hist', []) || []).filter((s) => s.id !== song.id);
  h.unshift(slim(song));
  LS.set('hist', h.slice(0, 50));
}
function renderLib() {
  state.lists.lib = state.lib.slice().reverse();
  state.lists.hist = (LS.get('hist', []) || []).slice(0, 30);
  fill('lib', '#list-lib'); fill('hist', '#list-hist');
  $('#h-hist').hidden = !state.lists.hist.length;
  $('#h-lib').hidden = !state.lib.length || !state.lists.hist.length;
  $('#lib-empty').hidden = state.lib.length > 0 || state.lists.hist.length > 0;
}
$('#hist-clear').onclick = () => { LS.set('hist', []); renderLib(); toast('Đã xóa lịch sử nghe', 1500); };
function render() {
  renderToday(); renderLib(); renderParty();
  fill('local', '#list-local'); fill('online', '#list-online');
}

function openRow(id, l) {
  const list = state.lists[l] || [];
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return;
  state.queue = list;
  playIndex(i);
}
function toggleLib(id) {
  const all = [].concat(state.lists.today, state.lists.online, state.lists.local, state.lists.lib, state.lists.hist, state.songs);
  if (inLib(id)) { state.lib = state.lib.filter((s) => s.id !== id); toast('Đã bỏ khỏi thư viện', 1500); }
  else { const s = all.find((x) => x.id === id); if (!s) return; state.lib.push(slim(s)); toast('Đã thêm vào thư viện', 1500); }
  LS.set('lib', state.lib);
  render();
}
/* ---------- Hàng chờ karaoke ---------- */
const party = () => LS.get('party', []) || [];
/* Phòng chung: các máy cùng mã phòng dùng chung một hàng chờ, qua dịch vụ ntfy.sh (miễn phí, không cần tài khoản) */
const room = () => LS.get('room', '') || '';
const roomUrl = () => 'https://ntfy.sh/hit1m-' + room();
const doneQ = new Set(LS.get('pdone', []) || []);
const newQid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function qApply(ev) {
  let p = party();
  if (ev.t === 'add' && ev.e && ev.e.qid) {
    if (doneQ.has(ev.e.qid) || p.some((x) => x.qid === ev.e.qid)) return;
    p.push(ev.e);
  } else if (ev.t === 'del') { doneQ.add(ev.q); p = p.filter((x) => x.qid !== ev.q); }
  else if (ev.t === 'clear') { p.forEach((x) => doneQ.add(x.qid)); p = []; }
  LS.set('party', p); LS.set('pdone', [...doneQ].slice(-300));
}
function qPublish(ev) {
  qApply(ev); renderParty();
  if (room()) fetch(roomUrl(), { method: 'POST', body: JSON.stringify(ev) }).catch(() => toast('Không gửi được lên phòng chung (mất mạng?)', 2500));
}
let polling = false;
async function pollRoom() {
  if (!room() || polling || document.hidden) return;
  polling = true;
  try {
    const since = LS.get('roomlast', '') || '12h';
    const r = await fetch(`${roomUrl()}/json?poll=1&since=${encodeURIComponent(since)}`);
    const txt = await r.text(); let changed = false;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.event !== 'message') continue;
      LS.set('roomlast', m.id);
      try { qApply(JSON.parse(m.message)); changed = true; } catch {}
    }
    if (changed) renderParty();
  } catch {}
  polling = false;
}
setInterval(pollRoom, 3000);
document.addEventListener('visibilitychange', pollRoom);
function renderRoom() {
  const r = room();
  $('#room-txt').textContent = r ? 'Phòng chung: ' + r.toUpperCase() : 'Hàng chờ riêng trên máy này';
  $('#room-new').hidden = $('#room-join').hidden = !!r; $('#room-leave').hidden = !r;
  $('#tv-title').textContent = r ? 'Hàng chờ · phòng ' + r.toUpperCase() : 'Hàng chờ';
}
function joinRoom(code) {
  LS.set('room', code); LS.set('roomlast', ''); LS.set('party', []); renderRoom(); renderParty(); pollRoom();
}
$('#room-new').onclick = () => {
  const ch = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = '';
  for (let i = 0; i < 6; i++) c += ch[Math.floor(Math.random() * ch.length)];
  joinRoom(c); toast('Đã tạo phòng ' + c.toUpperCase() + '. Báo mã này cho mọi người nhập vào.', 4000);
};
$('#room-join').onclick = () => {
  const c = (window.prompt('Nhập mã phòng (6 ký tự)') || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (c.length >= 4) { joinRoom(c); toast('Đã vào phòng ' + c.toUpperCase(), 2500); }
};
$('#room-leave').onclick = () => { LS.set('room', ''); LS.set('roomlast', ''); renderRoom(); toast('Đã rời phòng chung', 1800); };
function renderParty() {
  const p = party();
  $('#list-party').innerHTML = p.map((s, i) => {
    const d = splitTitle(s);
    return `<div class="prow" data-i="${i}"><span class="pn">${i + 1}</span><img class="art" src="${esc(s.thumb)}" alt="">
      <div class="meta"><b>${esc(d.name || s.title)}</b><span>${s.who ? '🎤 ' + esc(s.who) : esc(d.fromTitle ? d.artist : s.artist)}</span></div>
      <button class="pgo" data-act="go" aria-label="Hát ngay">▶</button><button class="pdel" data-act="del" aria-label="Bỏ">✕</button></div>`;
  }).join('');
  $('#list-party').hidden = !p.length; $('#party-empty').hidden = p.length > 0;
  $('#party-clear').hidden = !p.length;
  renderRoom();
  $('#tv-list').innerHTML = p.length ? p.slice(0, 6).map((s, i) => {
    const d = splitTitle(s);
    return `<div class="tq"><span>${i + 1}</span><div><b>${esc(d.name || s.title)}</b><em>${s.who ? '🎤 ' + esc(s.who) : ''}</em></div></div>`;
  }).join('') : '<p>Chưa có ai xếp hàng.<br>Dùng điện thoại bấm ♫ để xếp bài.</p>';
}
/* chế độ TV: tự bật khi màn hình ngang rộng, hoặc bật tay trong nút ⋯ */
const tvPref = () => LS.get('tv', 'auto');
function applyTv() {
  const p = tvPref();
  const land = window.matchMedia('(orientation: landscape)').matches;
  const on = land && (p === 'on' || (p === 'auto' && window.matchMedia('(min-width: 900px)').matches));
  $('#lv').classList.toggle('tv', on);
  $('#tv-btn').textContent = 'Chế độ TV: ' + (p === 'on' ? 'bật' : p === 'off' ? 'tắt' : 'tự động');
}
$('#tv-btn').onclick = () => { const n = { auto: 'on', on: 'off', off: 'auto' }[tvPref()]; LS.set('tv', n); applyTv(); };
window.addEventListener('resize', applyTv); applyTv();
function addParty(id) {
  const all = [].concat(state.song ? [state.song] : [], state.lists.today, state.lists.online, state.lists.local, state.lists.lib, state.lists.hist, state.songs);
  const s = all.find((x) => x.id === id); if (!s) return;
  const ans = window.prompt('Ai sẽ hát bài này? (để trống nếu không cần)', LS.get('who', '') || '');
  if (ans === null) return;
  const who = ans.trim().slice(0, 16); LS.set('who', who);
  qPublish({ t: 'add', e: Object.assign(slim(s), { who, qid: newQid() }) });
  toast(`Đã xếp vào hàng chờ · thứ ${party().length}${who ? ' · ' + who : ''}`, 1800);
}
function nextFromParty(i = 0) {
  const p = party(); if (!p[i]) return false;
  const s = p[i]; qPublish({ t: 'del', q: s.qid });
  state.queue = state.queue.slice(); state.queue.splice(state.idx + 1, 0, s);
  playIndex(state.idx + 1);
  toast('Đến lượt ' + (s.who || 'bài kế tiếp') + '!', 2200);
  return true;
}
$('#party-clear').onclick = () => { qPublish({ t: 'clear' }); toast('Đã xóa hàng chờ', 1500); };
$('#q-add').onclick = () => { if (state.song) addParty(state.song.id); };
document.addEventListener('click', (e) => {
  const q = e.target.closest('.qadd');
  if (q) { addParty(q.closest('.row').dataset.id); return; }
  const pr = e.target.closest('.prow');
  if (pr) {
    const i = +pr.dataset.i, act = e.target.closest('[data-act]');
    const p = party();
    if (act && act.dataset.act === 'del') { if (p[i]) qPublish({ t: 'del', q: p[i].qid }); }
    else if (p[i]) nextFromParty(i);
    return;
  }
  const add = e.target.closest('.add');
  if (add) { toggleLib(add.closest('.row').dataset.id); return; }
  const r = e.target.closest('.row, .hero');
  if (r) openRow(r.dataset.id, r.dataset.l);
});

$('#seg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  LS.set('region', b.dataset.r); renderToday(); window.scrollTo(0, 0);
});

/* ---------- Thanh tab ---------- */
function showPage(name) {
  document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== 'page-' + name));
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.page === name));
  window.scrollTo(0, 0);
  if (name === 'search') setTimeout(() => $('#q').focus(), 50);
}
$('#tabbar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showPage(b.dataset.page); });

/* ---------- Tìm kiếm ---------- */
function searchLocal(q) {
  const n = normalize(q);
  const seen = new Set();
  const pool = state.lib.concat(state.songs).filter((s) => !seen.has(s.id) && seen.add(s.id));
  state.lists.local = n ? pool.filter((s) => normalize(s.title + ' ' + s.artist).includes(n)).slice(0, 30) : [];
  fill('local', '#list-local');
  $('#h-local').hidden = !state.lists.local.length;
}
const isoSec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

async function searchOnline(q) {
  const key = window.YT_KEY;
  const st = $('#s-status');
  if (!key) { st.textContent = 'Chưa cài khóa tìm kiếm YouTube (xem file config.js). Hiện chỉ tìm trong danh sách của app.'; return; }
  st.textContent = 'Đang tìm trên YouTube...';
  try {
    const sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'id', type: 'video', maxResults: 20, q, key }));
    const sj = await sr.json();
    if (!sr.ok) throw new Error(sj.error && sj.error.message || sr.status);
    const ids = sj.items.map((x) => x.id.videoId).filter(Boolean);
    if (!ids.length) { st.textContent = 'Không tìm thấy trên YouTube.'; state.lists.online = []; fill('online', '#list-online'); $('#h-online').hidden = true; return; }
    const vr = await fetch('https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part: 'snippet,statistics,contentDetails', id: ids.join(','), key }));
    const vj = await vr.json();
    if (!vr.ok) throw new Error(vj.error && vj.error.message || vr.status);
    state.lists.online = vj.items.map((v) => ({
      id: v.id, title: v.snippet.title,
      artist: v.snippet.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(),
      thumb: (v.snippet.thumbnails.medium || v.snippet.thumbnails.default || {}).url || '',
      likes: Number(v.statistics.likeCount || 0), duration: isoSec(v.contentDetails.duration), published: v.snippet.publishedAt,
    })).filter((s) => s.duration >= 60 && s.duration <= 900);
    fill('online', '#list-online');
    $('#h-online').hidden = !state.lists.online.length;
    st.textContent = state.lists.online.length ? '' : 'Chỉ thấy video ngắn (Shorts) hoặc quá dài, không phù hợp.';
  } catch (err) {
    st.textContent = /quota/i.test(String(err.message)) ? 'Hôm nay đã hết lượt tìm trên YouTube, thử lại vào ngày mai.' : 'Không tìm được trên YouTube: ' + err.message;
  }
}
$('#q').addEventListener('input', (e) => {
  const q = e.target.value;
  searchLocal(q);
  if (!q.trim()) { $('#s-status').textContent = ''; state.lists.online = []; fill('online', '#list-online'); $('#h-online').hidden = true; }
});
$('#sform').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (q.length < 2) return;
  $('#q').blur();
  searchLocal(q);
  searchOnline(q);
});

/* ---------- Cài đặt cách phát ---------- */
function openSetup() {
  document.querySelectorAll('input[name=mode]').forEach((r) => (r.checked = r.value === mode()));
  $('#ext-app').value = extApp();
  $('#ext-apps').hidden = mode() !== 'ext';
  $('#setup').hidden = false;
}
document.querySelectorAll('input[name=mode]').forEach((r) => (r.onchange = () => {
  LS.set('mode', r.value); $('#ext-apps').hidden = r.value !== 'ext';
  clock = { base: 0, startedAt: 0, running: false };
  try { yt && yt.pauseVideo(); } catch {}
}));
$('#ext-app').onchange = (e) => LS.set('app', e.target.value);
$('#gear').onclick = openSetup;
$('#setup-close').onclick = () => { $('#setup').hidden = true; LS.set('seen', 1); };

/* ---------- Khởi động ---------- */
async function loadSongs() {
  try {
    const j = await (await fetch('data/songs.json', { cache: 'no-cache' })).json();
    state.songs = j.songs || []; state.updatedAt = j.updatedAt;
  } catch { state.songs = []; }
  // chuyển các bài yêu thích cũ (bản trước) sang thư viện
  const oldFavs = LS.get('favs', []);
  if (oldFavs.length && !state.lib.length) {
    state.lib = state.songs.filter((s) => oldFavs.includes(s.id)).map(slim);
    LS.set('lib', state.lib);
  }
  render();
}

showOffset();
loadSongs();
requestAnimationFrame(frame);
if (!LS.get('seen')) openSetup();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
