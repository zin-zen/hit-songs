'use strict';
// Hit 1M – file gộp từ thư mục js/ (sửa ở js/ rồi chạy node gop-js.mjs; KHÔNG sửa trực tiếp file này)

/* ===== js/00-nhat-ky-loi.js ===== */
// Nhật ký lỗi: thay cho các chỗ "bắt lỗi rồi im lặng". Lỗi được ghi ra console
// và giữ 40 lỗi gần nhất trên máy, để khi cần có thể chép ra gửi người sửa.
function note(e, where = '') {
  const msg = (e && (e.message || e.name)) || String(e);
  console.warn('[Hit 1M]', where, e);
  try {
    const log = JSON.parse(localStorage.getItem('errlog') || '[]');
    log.push({ t: new Date().toISOString(), w: where, m: String(msg).slice(0, 300) });
    localStorage.setItem('errlog', JSON.stringify(log.slice(-40)));
  } catch (_) { /* bộ nhớ đầy hoặc bị chặn: chỉ còn console */ }
}
window.addEventListener('error', (ev) => note(ev.error || ev.message, 'lỗi chưa xử lý'));
window.addEventListener('unhandledrejection', (ev) => note(ev.reason, 'lỗi bất đồng bộ'));

/* ===== js/01-co-ban.js ===== */
// Hit 1M – phần 01-co-ban (tách từ app.js v49, giữ nguyên thứ tự chạy)
const { normalize, splitTitle, firstArtist, parseLrc, findLine, fmtLikes, fmtTime } = Lib;
const $ = (s) => document.querySelector(s);

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { note(e); } },
};

let scrub = null; // vị trí đang kéo trên thanh thời gian (0..1)
const state = {
  beat: null,
  songs: [], updatedAt: null,
  lib: LS.get('lib', []),                 // thư viện cá nhân (lưu cả bài tìm từ YouTube)
  lists: { today: [], online: [], local: [], lib: [], libInst: [], libKs: [], libKd: [], hist: [] },
  queue: [], idx: -1, song: null,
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
let yt = null, ytPending = null, ytStart = 0, ytk = { v: -1, at: 0 }, errSkips = 0;                      // chế độ YouTube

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
      const v = yt.getCurrentTime() || 0, now = performance.now();
      if (v !== ytk.v) { ytk = { v, at: now }; return v * 1000; }
      return (v + (isPlaying() ? Math.min(0.35, (now - ytk.at) / 1000) : 0)) * 1000;
    } catch { return 0; }
  }
  return clock.running ? clock.base + (Date.now() - clock.startedAt) : clock.base;
}
function setPos(ms) {
  ms = Math.max(0, ms);
  if (mode() === 'yt') { try { yt.seekTo(ms / 1000, true); } catch (e) { note(e); } }
  else { clock.base = ms; clock.startedAt = Date.now(); }
}
function togglePlay() {
  if (!state.song) return;
  if (mode() === 'yt') { try { isPlaying() ? yt.pauseVideo() : yt.playVideo(); } catch (e) { note(e); } }
  else if (clock.running) { clock.base = pos(); clock.running = false; }
  else if (clock.base === 0) startExt();
  else { clock.startedAt = Date.now(); clock.running = true; }
  updateChrome();
}

/* ===== js/02-phat-nhac.js ===== */
// Hit 1M – phần 02-phat-nhac (tách từ app.js v49, giữ nguyên thứ tự chạy)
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
        onStateChange: (e) => {
          if (e.data === 1) errSkips = 0;
          if (e.data === 0) {
            if (pmode() === 'one') { try { yt.seekTo(0, true); yt.playVideo(); } catch (e) { note(e); } }
            else if (!nextFromParty()) playIndex(nextIndex(1));
          }
          updateChrome();
        },
        onError: (e) => {
          if (![2, 5, 100, 101, 150].includes(e.data) || !state.song) return;
          if (state.beat) { toast('Bản beat này không phát được, thử bản khác...', 3500); useBeat(state.song, 0, LS.get('beatI:' + state.song.id, 0) + 1); return; }
          if (++errSkips > 4) { toast('Nhiều video liên tiếp không phát được trong app', 4000); return; }
          toast('Video này không cho phát trong app, chuyển bài kế tiếp', 3500);
          setTimeout(() => { if (!nextFromParty()) playIndex(nextIndex(1)); }, 1200);
        },
      },
    });
  };
}

/* ---------- Chọn bài ---------- */
const pmode = () => LS.get('pmode', 'all'); // all = phát tiếp cả danh sách · shuffle · one = lặp 1 bài
function nextIndex(dir) {
  const n = state.queue.length;
  if (pmode() === 'shuffle' && dir > 0 && n > 1) { let r; do r = Math.floor(Math.random() * n); while (r === state.idx); return r; }
  return state.idx + dir;
}

function playIndex(i) {
  const list = state.queue;
  if (!list.length) return;
  i = ((i % list.length) + list.length) % list.length;
  const song = list[i];
  state.idx = i; state.song = song; state.beat = null;
  try { addHist(song); renderLib(); } catch (e) { note(e); }
  const d = splitTitle(song);
  $('#lv-cover').src = $('#mini-cover').src = song.thumb;
  $('#disc-img').src = LS.get('disc-photo', '') || song.thumb;
  $('#lv-title').textContent = $('#mini-title').textContent = d.name || song.title;
  $('#lv-artist').textContent = $('#mini-artist').textContent = d.fromTitle ? d.artist : song.artist;
  $('#t-all').textContent = fmtTime(song.duration * 1000);
  $('#mini').hidden = false;
  const want = song.kind === 'inst' ? 'disc' : (song.kind === 'ks' || song.kind === 'kd') ? 'video' : LS.get('view', 'lyrics');
  { const k = song.kind, lv = $('#lv'); lv.classList.toggle('k-pre', k === 'ks' || k === 'kd'); lv.classList.toggle('k-inst', k === 'inst');
    $('#views [data-v=video] span').textContent = (k === 'ks' || k === 'kd') ? 'Karaoke' : 'Video'; }
  if (view !== want) { view = want; applyView(); }
  if (want === 'video' && !$('#lv').classList.contains('tv') && !LS.get('rot-hint', 0)) { LS.set('rot-hint', 1); toast('Xoay ngang điện thoại để video karaoke choán cả màn hình', 3500); }
  loadLyrics(song);
  setAccent(song);
  showOffset();
  if (mode() === 'yt') {
    if (clock.running) clock.running = false;
    $('#yt-wrap').hidden = false; $('#start-box').hidden = true;
    if (view === 'karaoke') { try { yt && yt.pauseVideo(); } catch (e) { note(e); } useBeat(song, 0); } else ensureYT(song.id);
  } else {
    try { yt && yt.pauseVideo(); } catch (e) { note(e); }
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
  } catch (e) { note(e); }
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

/* ===== js/03-loi-karaoke.js ===== */
// Hit 1M – phần 03-loi-karaoke (tách từ app.js v49, giữ nguyên thứ tự chạy)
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
  } catch (e) { note(e); }
  for (const params of [{ track_name: name, artist_name: a }, { q: `${a} ${name}` }]) {
    try {
      const r = await fetch('https://lrclib.net/api/search?' + new URLSearchParams(params));
      net = true;
      if (r.ok) {
        const arr = (await r.json()).filter((x) => x.syncedLyrics && Math.abs(x.duration - dur) <= 25)
          .sort((x, y) => Math.abs(x.duration - dur) - Math.abs(y.duration - dur));
        if (arr.length) return pick(arr[0]);
      }
    } catch (e) { note(e); }
  }
  return net ? { synced: '', plain: '' } : null; // null = lỗi mạng, không lưu cache
}

async function loadLyrics(song) {
  lyricsFor = song.id; lines = []; curLine = -2;
  const box = $('#lyrics');
  if (song.kind === 'inst') { box.innerHTML = '<p class="note">Đây là bản nhạc không lời.</p>'; return; }
  if (song.kind === 'ks' || song.kind === 'kd') { box.innerHTML = '<p class="note">Đây là bản karaoke. Lời hiện ngay trên video, bấm tab Video để xem.</p>'; return; }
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
  let cand;
  try {
    const sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: 15, q, key }));
    const sj = await sr.json(); if (!sr.ok) throw new Error((sj.error && sj.error.message) || sr.status);
    const ids = (sj.items || []).map((x) => x.id.videoId).filter(Boolean);
    if (!ids.length) return [];
    const vr = await fetch('https://www.googleapis.com/youtube/v3/videos?' + new URLSearchParams({ part: 'snippet,contentDetails', id: ids.join(','), key }));
    const vj = await vr.json(); if (!vr.ok) throw new Error((vj.error && vj.error.message) || vr.status);
    cand = (vj.items || []).map((v) => ({ id: v.id, title: v.snippet.title, duration: isoSec(v.contentDetails.duration) }));
  } catch (e) {
    if (!isQuotaErr(e)) throw e;
    try { cand = (await freeSearch(q)).map((v) => ({ id: v.id, title: v.title, duration: v.duration })); } catch { throw e; }
  }
  const tol = Math.max(40, song.duration * 0.25), nn = normalize(name);
  const list = cand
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
    state.beat = null; try { yt && yt.pauseVideo(); } catch (e) { note(e); }
    toast(err === 'nokey' ? 'Chức năng tìm bản beat đang tạm tắt' : /quota/i.test(err) ? 'Hôm nay hết lượt tìm YouTube' : 'Không tìm thấy bản beat không giọng của bài này', 5000);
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
  lv.classList.remove('v-lyrics', 'v-disc', 'v-karaoke', 'v-video');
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

/* ---------- Màn hình lời ---------- */
let wakeLock = null;
async function wake() { try { if ('wakeLock' in navigator && !$('#lv').hidden && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { note(e); } }
function openLyrics() { applyView(); $('#lv').hidden = false; document.body.classList.add('lv-open'); wake(); }
function closeLyrics() { try { toggleSheet(false); } catch (e) { note(e); } $('#lv').hidden = true; document.body.classList.remove('lv-open'); try { wakeLock && wakeLock.release(); } catch (e) { note(e); } }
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
  try { $('#bar').setPointerCapture(e.pointerId); } catch (e) { note(e); }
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
const PM = {
  all: { t: 'Phát tiếp cả danh sách, hết bài tự sang bài sau', p: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>' },
  shuffle: { t: 'Phát ngẫu nhiên', p: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>' },
  one: { t: 'Lặp lại bài đang chọn', p: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3M11 10h1.5v5"/>' },
};
function setPmode(m, say) {
  LS.set('pmode', m);
  $('#shuffle').firstElementChild.innerHTML = PM[m].p;
  $('#shuffle').classList.toggle('on', m !== 'all');
  $('#shuffle').setAttribute('aria-label', PM[m].t);
  if (say) toast(PM[m].t, 2200);
}
$('#shuffle').onclick = () => setPmode({ all: 'shuffle', shuffle: 'one', one: 'all' }[pmode()], true);
setPmode(pmode());
function showOffset() { const v = offsetMs() / 1000; $('#off-val').textContent = (v > 0 ? '+' : '') + String(v).replace('.', ',') + 's'; }
function bumpOffset(d) { if (!state.song) return; LS.set(offKey(), offsetMs() + d); showOffset(); curLine = -2; }
$('#off-minus2').onclick = () => bumpOffset(-2000);
$('#off-plus2').onclick = () => bumpOffset(2000);
$('#off-minus').onclick = () => bumpOffset(-500);
$('#off-minus1').onclick = () => bumpOffset(-100);
$('#off-plus1').onclick = () => bumpOffset(100);
$('#off-plus').onclick = () => bumpOffset(500);
$('#mode-btn').onclick = () => {
  LS.set('mode', mode() === 'yt' ? 'ext' : 'yt');
  clock = { base: 0, startedAt: 0, running: false };
  try { yt && yt.pauseVideo(); } catch (e) { note(e); }
  if (state.song) playIndex(state.idx);
  toast(mode() === 'yt' ? 'Phát trong app: lời chuẩn, giữ màn hình sáng' : 'Mở bằng ' + appName() + ': nghe được khi tắt màn hình');
};

/* ===== js/04-danh-sach.js ===== */
// Hit 1M – phần 04-danh-sach (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- Danh sách ---------- */
const inLib = (id) => state.lib.some((s) => s.id === id);
const slim = (s) => ({ id: s.id, title: s.title, artist: s.artist, thumb: s.thumb, likes: s.likes, duration: s.duration, published: s.published, ...(s.kind && s.kind !== 'song' ? { kind: s.kind } : {}) });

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
  $('#today-h').hidden = !rest.length;
  $('#hero-act').hidden = !top;
  if (!top) {
    // Hướng dẫn kỹ thuật chỉ ghi vào console cho người quản trị, người dùng thấy lời nhắn dễ hiểu
    console.info('[Hit 1M] data/songs.json trống: vào GitHub → Actions → chạy workflow "Cập nhật bài hát hàng tuần".');
    $('#hero').innerHTML = `<div class="empty-card"><b>${region() === 'vn' ? 'Bảng nhạc Việt đang được chuẩn bị' : 'Bảng nhạc tuần này đang được chuẩn bị'}</b>
      <span>Danh sách tự cập nhật mỗi tuần. Trong lúc chờ, bạn vẫn tìm và hát mọi bài ở mục Tìm kiếm.</span>
      <button type="button" class="primary" data-go="search">Mở Tìm kiếm</button></div>`;
    $('#hero [data-go]').onclick = () => showPage('search');
  }
  $('#date').textContent = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
  $('#updated').textContent = state.updatedAt
    ? `Danh sách cập nhật ${new Date(state.updatedAt).toLocaleDateString('vi-VN')} · ${state.songs.length} bài trong kho`
    : '';
}
function addHist(song) {
  const h = (LS.get('hist', []) || []).filter((s) => s.id !== song.id);
  h.unshift(slim(song));
  LS.set('hist', h.slice(0, 50));
}
function renderLib() {
  const all = state.lib.slice().reverse();
  state.lists.libInst = all.filter((s) => s.kind === 'inst');
  state.lists.libKs = all.filter((s) => s.kind === 'ks');
  state.lists.libKd = all.filter((s) => s.kind === 'kd');
  state.lists.lib = all.filter((s) => !['inst', 'ks', 'kd'].includes(s.kind));
  state.lists.hist = (LS.get('hist', []) || []).slice(0, 30);
  fill('lib', '#list-lib'); fill('hist', '#list-hist'); fill('libInst', '#list-lib-inst'); fill('libKs', '#list-lib-ks'); fill('libKd', '#list-lib-kd'); try { renderTodayPl(); } catch (e) { note(e); }
  $('#h-lib-inst').hidden = !state.lists.libInst.length; $('#h-lib-ks').hidden = !state.lists.libKs.length; $('#h-lib-kd').hidden = !state.lists.libKd.length;
  $('#h-hist').hidden = !state.lists.hist.length;
  $('#h-lib').hidden = !state.lists.lib.length;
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
function toggleLib(id, song) {
  const all = (song ? [song] : []).concat(state.lists.today, state.lists.online, state.lists.local, state.lists.lib, state.lists.libInst, state.lists.libKs, state.lists.libKd, state.lists.hist, state.songs);
  if (inLib(id)) { state.lib = state.lib.filter((s) => s.id !== id); toast('Đã bỏ khỏi thư viện', 1500); }
  else { const s = all.find((x) => x.id === id); if (!s) return; state.lib.push(slim(s)); toast('Đã thêm vào thư viện', 1500); }
  LS.set('lib', state.lib);
  render();
}

/* ===== js/05-hang-cho.js ===== */
// Hit 1M – phần 05-hang-cho (tách từ app.js v49, giữ nguyên thứ tự chạy)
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
      try { qApply(JSON.parse(m.message)); changed = true; } catch (e) { note(e); }
    }
    if (changed) renderParty();
  } catch (e) { note(e); }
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
  const on = land && (p === 'on' || (p === 'auto' && window.matchMedia('(min-width: 700px)').matches));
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

/* ===== js/06-tim-kiem.js ===== */
// Hit 1M – phần 06-tim-kiem (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- Thanh tab ---------- */
function showPage(name) {
  document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== 'page-' + name));
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.page === name));
  window.scrollTo(0, 0);
}
$('#tabbar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.page) showPage(b.dataset.page); });
$('#ha-play').onclick = () => { if (!state.lists.today.length) return; state.queue = state.lists.today; playIndex(0); };
$('#ha-shuf').onclick = () => { const l = state.lists.today; if (!l.length) return; state.queue = l; setPmode('shuffle'); playIndex(Math.floor(Math.random() * l.length)); };
$('#ha-save').onclick = () => { const t = state.lists.today[0]; if (t) toggleLib(t.id); };

/* ---------- Tìm kiếm (kiểu Apple: ô lớn, thẻ thể loại, gợi ý khi gõ, tìm gần đây) ---------- */
const TGROUPS = [
  { h: 'Đang trend', kind: 'song', tiles: [
    { n: 'Hợp gu bạn', c: '#ff6b6b,#7a1fa2', e: '✨', q: 'nhạc trending hiện nay', me: 1 },
    { n: 'Trend Việt Nam', c: '#ff5a5f,#a3121f', e: '🔥', q: 'nhạc trẻ việt đang trend' },
    { n: 'Trend thế giới', c: '#5b8def,#2a2a8a', e: '🌍', q: 'trending music worldwide' },
    { n: 'Đang lên', c: '#22c28e,#0b5a52', e: '🚀', q: 'new viral songs' },
    { n: 'Gu của nhà mình', c: '#f5a524,#b4540a', e: '💛', q: 'new songs' } ] },
  { h: 'Hot nhất', kind: 'song', tiles: [
    { n: 'Nhạc Việt', c: '#34a853,#176b32', e: '🇻🇳', go: 'vn' },
    { n: 'Quốc tế', c: '#ff5e8a,#b3144f', e: '🌍', go: 'intl' } ] },
  { h: 'Nhạc không lời', kind: 'inst', tiles: [
    { n: 'Piano bất hủ', c: '#6f86d6,#2b3a7a', e: '🎹', q: 'piano nhạc không lời bất hủ' },
    { n: 'Guitar không lời', c: '#d9902f,#7a4210', e: '🎸', q: 'guitar acoustic không lời nhạc xưa' },
    { n: 'Saxophone', c: '#e0a33a,#8a5a00', e: '🎷', q: 'saxophone hòa tấu nhạc không lời hay nhất' },
    { n: 'Violin', c: '#a3556b,#4b1d33', e: '🎻', q: 'violin hòa tấu nhạc không lời bất hủ' },
    { n: 'Hot hiện nay', c: '#ff6a88,#b3124b', e: '🔥', q: 'nhạc không lời piano cover hot nhất hiện nay' },
    { n: 'Nhạc xưa hòa tấu', c: '#7a8f6a,#33442b', e: '📻', q: 'hòa tấu nhạc vàng bolero không lời' } ] },
  { h: 'Karaoke hát đơn', kind: 'ks', tiles: [
    { n: 'Tone nam', c: '#2f8fe0,#0b3f8a', e: '🎤', q: 'karaoke beat tone nam nhạc việt' },
    { n: 'Tone nữ', c: '#ff5e8a,#a3174a', e: '🎤', q: 'karaoke beat tone nữ nhạc việt' },
    { n: 'Nhạc trẻ hot', c: '#a65cf0,#4a1b99', e: '✨', q: 'karaoke beat nhạc trẻ hot nhất' },
    { n: 'Trữ tình, bolero', c: '#c9803a,#6b3a10', e: '🌹', q: 'karaoke beat bolero trữ tình' } ] },
  { h: 'Karaoke song ca', kind: 'kd', tiles: [
    { n: 'Song ca nam nữ', c: '#ff7a59,#b3262e', e: '💞', q: 'karaoke song ca nam nữ beat chuẩn' },
    { n: 'Song ca nhạc trẻ', c: '#10c8ff,#0645a8', e: '👫', q: 'karaoke song ca nhạc trẻ beat' },
    { n: 'Song ca trữ tình', c: '#8a68b8,#3a2660', e: '🎶', q: 'karaoke song ca bolero trữ tình' } ] },
  { h: 'Tâm trạng và thể loại', kind: 'song', tiles: [
    { n: 'Tiệc tùng', c: '#b13a8c,#4e1450', e: '🎉', q: 'nhạc tiệc tùng sôi động remix' },
    { n: 'Thư giãn', c: '#2aa3c0,#0a4f63', e: '🌊', q: 'nhạc chill thư giãn' },
    { n: 'Tình yêu', c: '#ff7eb3,#c42a63', e: '💗', q: 'nhạc tình yêu hay nhất' },
    { n: 'Buồn', c: '#5a6ea0,#1f2740', e: '🌧️', q: 'nhạc buồn tâm trạng' },
    { n: 'Hứng khởi', c: '#ffa23c,#c4500a', e: '☀️', q: 'nhạc năng lượng tích cực' },
    { n: 'Tập trung', c: '#7aa03e,#33501a', e: '🎧', q: 'lofi nhạc tập trung học bài' },
    { n: 'Ballad', c: '#8a68b8,#3a2660', e: '🎹', q: 'ballad việt hay nhất' },
    { n: 'Rap', c: '#f2c230,#8a5a00', e: '🔥', q: 'rap việt hay nhất' },
    { n: 'K-Pop', c: '#ff4fa3,#8f1260', e: '💜', q: 'kpop hits mới nhất' },
    { n: 'EDM', c: '#10c8ff,#0645a8', e: '⚡', q: 'edm hits sôi động' },
    { n: 'Thập niên 2000', c: '#d08440,#5e3010', e: '📼', q: 'nhạc hit 2000s' } ] },
];
// Biểu tượng vẽ bằng SVG thay cho emoji (hiển thị giống nhau trên mọi máy)
const ICO_P = {
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  flame: '<path d="M12 22c4 0 7-2.7 7-6.6 0-3.9-3-6.4-4-9.4-1.6 1.5-2.4 3-2.5 4.6C11.4 9 10 7 10 3 6.6 5.6 5 9.6 5 13.4 5 18.6 8 22 12 22z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  heart: '<path d="M12 20s-7.5-4.6-9-9.3C2 7.5 4.2 5 7 5c2 0 3.5 1.2 5 3 1.5-1.8 3-3 5-3 2.8 0 5 2.5 4 5.7-1.5 4.7-9 9.3-9 9.3z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  keys: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v9M12 5v9M16 5v9M8 14v5M12 14v5M16 14v5"/>',
  note: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  duet: '<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 20c.6-3.6 2.8-5.5 5.5-5.5s4.9 1.9 5.5 5.5M13.5 15c.9-.6 1.9-.9 3-.9 2.4 0 4.3 1.7 4.9 5"/>',
  party: '<path d="M4 20l4.5-12L16 15.5z"/><path d="M14 4v2M19 9h2M17.5 5.5l-1.5 1.5M13 9c1-1 2.5-1 3.5 0"/>',
  wave: '<path d="M2 9c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5-1"/><path d="M2 15c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.5 5-1"/>',
  rain: '<path d="M7 15a4 4 0 0 1-.6-8A6 6 0 0 1 18 8.5 3.3 3.3 0 0 1 17.5 15z"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  phones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.5"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.5"/>',
  radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><circle cx="15.5" cy="14" r="3"/><path d="M6.5 12.5h4M6.5 15.5h4M7 8l9-5"/>',
  tape: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><circle cx="16" cy="11" r="2"/><path d="M10 11h4M6.5 19l1.5-3.5h8l1.5 3.5"/>',
  bolt: '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  flag: '<path d="M5 21V4M5 4h13l-2.5 4.5L18 13H5"/>',
  rose: '<circle cx="12" cy="8" r="4.5"/><path d="M12 12.5V22M12 17c-2.5 0-4-1.3-4.5-3.5M12 19c2.3 0 3.8-1.2 4.3-3.2"/>',
};
const EMO2ICO = { '✨': 'spark', '🔥': 'flame', '🌍': 'globe', '🚀': 'up', '💛': 'heart', '💗': 'heart', '💞': 'heart', '💜': 'heart', '🇻🇳': 'flag', '🎹': 'keys', '🎸': 'note', '🎷': 'note', '🎻': 'note', '🎶': 'note', '📻': 'radio', '🎤': 'mic', '👫': 'duet', '🌹': 'rose', '🎉': 'party', '🌊': 'wave', '🌧️': 'rain', '☀️': 'sun', '🎧': 'phones', '⚡': 'bolt', '📼': 'tape' };
const ico = (e) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICO_P[EMO2ICO[e]] || ICO_P.star}</svg>`;
const TILES = TGROUPS.flatMap((g) => g.tiles.map((t) => ({ ...t, kind: g.kind })));
const tileBtn = (t) => { const [a, b] = t.c.split(','); return `<button type="button" class="tile" data-i="${TILES.indexOf(t)}" style="background:linear-gradient(145deg,${a},${b})"><b>${esc(t.n)}</b><i>${ico(t.e)}</i></button>`; };
$('#s-tiles').innerHTML = TGROUPS.map((g) => `<h2 class="sec">${esc(g.h)}</h2><div class="tgrid">${g.tiles.map((t) => tileBtn(TILES.find((x) => x.n === t.n))).join('')}</div>`).join('');
// dải playlist gợi ý ở trang Hôm nay
const PL_BASE = ['Hợp gu bạn', 'Gu của nhà mình', 'Trend Việt Nam', 'Trend thế giới', 'Đang lên', 'Piano bất hủ', 'Guitar không lời', 'Saxophone', 'Violin', 'Tone nam', 'Tone nữ', 'Song ca nam nữ', 'Thư giãn', 'Tình yêu'];
function renderTodayPl() {
  const sc = { inst: 0, ks: 0, kd: 0, song: 0 };
  (LS.get('hist', []) || []).concat(LS.get('lib', []) || []).forEach((x) => { sc[x.kind && sc[x.kind] !== undefined ? x.kind : 'song']++; });
  const items = PL_BASE.map((n, i) => ({ t: TILES.find((x) => x.n === n), i })).filter((o) => o.t);
  items.sort((a, b) => (sc[b.t.kind] - sc[a.t.kind]) || (a.i - b.i));
  $('#today-pl').innerHTML = items.map((o) => tileBtn(o.t)).join('');
}
renderTodayPl();

const scope = () => ($('#s-scope .on') || {}).dataset?.s || 'all';
const recents = () => LS.get('recent', []) || [];
function addRecent(q) { const r = recents().filter((x) => x.toLowerCase() !== q.toLowerCase()); r.unshift(q); LS.set('recent', r.slice(0, 12)); }
function renderRecent() {
  const r = recents();
  $('#s-recent').innerHTML = r.length
    ? `<h2 class="sec">Tìm kiếm gần đây <button type="button" class="link" id="rc-clear">Xóa</button></h2><div class="group">${r.map((x) => `<div class="sg" data-q="${esc(x)}"><svg viewBox="0 0 24 24"><path d="M12 7v5l3 2M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(x)}</span></div>`).join('')}</div>`
    : `<div class="s-empty"><svg viewBox="0 0 24 24"><path d="M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg><b>Chưa có tìm kiếm gần đây</b><span>Các tìm kiếm của bạn sẽ hiện ở đây</span></div>`;
}
// Trạng thái trang: idle (thẻ thể loại) · focus (gần đây) · typing (gợi ý + kết quả) · cat (kết quả thể loại)
function setSearchState(st) {
  if (st !== 'cat') state.cat = null;
  const pg = $('#page-search');
  pg.dataset.st = st;
  const typing = st === 'typing', focus = st === 'focus', cat = st === 'cat', idle = st === 'idle';
  $('#s-tiles').hidden = !idle; if (!idle) $('#cat-act').hidden = true;
  $('#s-title').hidden = !idle;
  $('#s-recent').hidden = !focus;
  $('#s-sug').hidden = !typing;
  $('#s-scope').hidden = idle || cat;
  $('#q-x').hidden = idle;
  $('#cat-head').hidden = !cat;
  if (focus) renderRecent();
  if (idle || focus) {
    state.lists.online = []; state.lists.local = []; fill('online', '#list-online'); fill('local', '#list-local');
    $('#h-online').hidden = $('#h-local').hidden = true; $('#s-status').textContent = '';
  }
}
function exitSearch() { $('#q').value = ''; $('#q').blur(); sugSeq++; setSearchState('idle'); window.scrollTo(0, 0); }

function searchLocal(q) {
  const n = normalize(q);
  const seen = new Set();
  const pool = state.lib.concat(LS.get('hist', []) || [], state.songs).filter((s) => !seen.has(s.id) && seen.add(s.id));
  state.lists.local = n ? pool.filter((s) => normalize(s.title + ' ' + s.artist).includes(n)).slice(0, 30) : [];
  fill('local', '#list-local');
  $('#h-local').hidden = !state.lists.local.length;
}
const isoSec = (iso = '') => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

// Nhớ kết quả 12 giờ để đỡ tốn lượt tìm YouTube miễn phí mỗi ngày
function cacheGet(q) { const c = LS.get('qcache', {}) || {}; const e = c[q.toLowerCase()]; return e && Date.now() - e.t < 12 * 3600e3 ? e.items : null; }
function cachePut(q, items) {
  const c = LS.get('qcache', {}) || {}; c[q.toLowerCase()] = { t: Date.now(), items: items.map(slim) };
  const ks = Object.keys(c).sort((a, b) => c[b].t - c[a].t).slice(0, 10); const o = {}; ks.forEach((k) => (o[k] = c[k])); LS.set('qcache', o);
}

/* ---------- Tìm miễn phí khi hết lượt YouTube (Invidious / Piped, không cần khóa) ---------- */
const FREE_INV = ['yewtu.be', 'inv.nadeko.net', 'invidious.nerdvpn.de', 'invidious.privacyredirect.com'];
const FREE_PIPED = ['pipedapi.kavin.rocks', 'pipedapi.adminforge.de', 'api.piped.private.coffee'];
const isQuotaErr = (e) => /quota|exceeded|403/i.test(String((e && e.message) || e));
async function freeSearch(q) {
  const get = async (url, ms = 5000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } };
  const tries = [
    ...FREE_INV.map((h) => get(`https://${h}/api/v1/search?type=video&q=${encodeURIComponent(q)}`).then((j) => { if (!Array.isArray(j) || !j.length) throw 0; return j.filter((x) => x.videoId).map((x) => ({ id: x.videoId, title: x.title, artist: String(x.author || '').replace(/\s*-\s*Topic$/i, ''), duration: x.lengthSeconds || 0, likes: 0, published: x.published ? new Date(x.published * 1000).toISOString() : '' })); })),
    ...FREE_PIPED.map((h) => get(`https://${h}/search?filter=videos&q=${encodeURIComponent(q)}`).then((j) => { const a = j && j.items; if (!a || !a.length) throw 0; return a.filter((x) => x.url && /watch\?v=/.test(x.url)).map((x) => ({ id: x.url.split('v=')[1], title: x.title, artist: String(x.uploaderName || '').replace(/\s*-\s*Topic$/i, ''), duration: x.duration || 0, likes: 0, published: '' })); })),
  ];
  const res = await Promise.any(tries);
  return res.map((s) => ({ ...s, thumb: 'https://i.ytimg.com/vi/' + s.id + '/mqdefault.jpg' })).filter((s) => s.duration >= 60 && s.duration <= 900);
}
async function searchOnline(q) {
  const key = window.YT_KEY;
  const st = $('#s-status');
  const hit = cacheGet(q);
  if (hit) { state.lists.online = hit; fill('online', '#list-online'); $('#h-online').hidden = !hit.length; st.textContent = ''; return; }
  if (!key) { console.info('[Hit 1M] Chưa có khóa YouTube trong config.js'); st.textContent = 'Tìm trên YouTube đang tạm tắt. Hiện tìm được các bài có sẵn trong app.'; return; }
  st.textContent = 'Đang tìm trên YouTube...';
  try {
    const sr = await fetch('https://www.googleapis.com/youtube/v3/search?' + new URLSearchParams({ part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: 20, q, key }));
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
    if (state.lists.online.length) cachePut(q, state.lists.online);
    st.textContent = state.lists.online.length ? '' : 'Chỉ thấy video ngắn (Shorts) hoặc quá dài, không phù hợp.';
  } catch (err) {
    if (isQuotaErr(err)) {
      st.textContent = 'Hết lượt YouTube hôm nay, đang tìm bằng nguồn dự phòng...';
      try {
        const list = await freeSearch(q);
        if (list.length) { state.lists.online = list; fill('online', '#list-online'); $('#h-online').hidden = false; cachePut(q, list); st.textContent = 'Kết quả từ nguồn dự phòng (không tốn lượt YouTube).'; return; }
      } catch (e) { note(e); }
      const h = new Date(Date.now() + 7 * 3600e3).getUTCHours();
      st.textContent = 'Hôm nay đã hết lượt tìm trên YouTube và các nguồn dự phòng cũng không phản hồi. Lượt tìm có lại khoảng 15 giờ ' + (h >= 15 ? 'chiều mai' : 'chiều nay') + ' (giờ Việt Nam). Bạn vẫn dùng được các bài trong app và ô tìm "Trong app".';
    } else st.textContent = 'Không tìm được trên YouTube: ' + err.message;
  }
}

// Gợi ý khi đang gõ (miễn phí, không tốn lượt tìm)
let sugSeq = 0;
function fetchSuggest(q) {
  return new Promise((res) => {
    const cb = 'sg' + Date.now() + Math.floor(Math.random() * 1e4);
    const s = document.createElement('script');
    const done = (v) => { clearTimeout(t); delete window[cb]; s.remove(); res(v); };
    const t = setTimeout(() => done([]), 2500);
    window[cb] = (d) => done(((d && d[1]) || []).map((x) => (Array.isArray(x) ? x[0] : x)).filter(Boolean).slice(0, 6));
    s.onerror = () => done([]);
    s.src = 'https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&hl=vi&q=' + encodeURIComponent(q) + '&jsonp=' + cb;
    document.head.appendChild(s);
  });
}
let sugTimer = 0;
function showSuggest(q) {
  clearTimeout(sugTimer);
  const my = ++sugSeq;
  sugTimer = setTimeout(async () => {
    const list = await fetchSuggest(q);
    if (my !== sugSeq || $('#page-search').dataset.st !== 'typing') return;
    $('#s-sug').innerHTML = list.map((x) => `<div class="sg" data-q="${esc(x)}"><svg viewBox="0 0 24 24"><path d="M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg><span>${esc(x)}</span></div>`).join('');
  }, 180);
}

function runSearch(q) {
  q = q.trim(); if (q.length < 2) return;
  $('#q').value = q; $('#q').blur();
  addRecent(q); sugSeq++;
  setSearchState('typing'); $('#s-sug').hidden = true; $('#s-sug').innerHTML = '';
  searchLocal(q);
  if (scope() === 'all') searchOnline(q); else $('#s-status').textContent = '';
}
let tilesData = null;
async function loadTiles() { if (tilesData) return tilesData; try { const r = await fetch('data/tiles.json', { cache: 'no-cache' }); tilesData = r.ok ? ((await r.json()).tiles || {}) : {}; } catch { tilesData = {}; } return tilesData; }
function catFill(t, list) {
  state.lists.online = list.map((s) => ({ ...s, kind: t.kind }));
  fill('online', '#list-online'); $('#h-online').hidden = true;
  const c = state.lists.online.slice(0, 4).map((s) => `<img src="${esc(s.thumb)}" alt="">`).join('');
  $('#cat-cover').innerHTML = c; $('#cat-cover').hidden = !c;
  $('#cat-act').hidden = !state.lists.online.length;
}

// "Hợp gu bạn": xếp các bài đang trend theo nghệ sĩ/từ khóa trong thư viện và lịch sử nghe của chính bạn (tính trên máy, không tốn lượt)
function forYou(td) {
  const mine = state.lib;
  const art = new Map(); mine.forEach((s) => { const a = normalize(s.artist || ''); if (a) art.set(a, (art.get(a) || 0) + 1); });
  const heard = new Set(mine.map((s) => s.id));
  const pool = []; const seen = new Set();
  ['Gu của nhà mình', 'Trend Việt Nam'].forEach((k) => (td[k] || []).forEach((s, i) => { if (!seen.has(s.id)) { seen.add(s.id); pool.push({ s, rank: i }); } }));
  ['Đang lên', 'Trend thế giới'].forEach((k) => (td[k] || []).forEach((s, i) => { if (!seen.has(s.id) && art.has(normalize(s.artist || ''))) { seen.add(s.id); pool.push({ s, rank: i }); } }));
  const pref = (LS.get('hist', []) || []).slice(0, 20).map((s) => s.kind).filter(Boolean);
  const sc = ({ s, rank }) => (art.get(normalize(s.artist || '')) || 0) * 10 + (heard.has(s.id) ? -3 : 0) + (30 - rank) / 10 + (s.likes > 1e5 ? 0.5 : 0);
  return pool.sort((a, b) => sc(b) - sc(a)).slice(0, 30).map((x) => x.s);
}
async function openCat(t) {
  if (t.go) { LS.set('region', t.go); renderToday(); showPage('today'); return; }
  showPage('search');
  setSearchState('cat'); $('#cat-name').textContent = t.n; $('#cat-sub').textContent = TGROUPS.find((g) => g.kind === t.kind && g.tiles.some((x) => x.n === t.n)).h;
  $('#cat-head').style.background = `linear-gradient(145deg,${t.c.split(',')[0]},${t.c.split(',')[1]})`;
  state.lists.local = []; fill('local', '#list-local'); $('#h-local').hidden = true; $('#cat-act').hidden = true; $('#cat-cover').hidden = true;
  state.lists.online = []; fill('online', '#list-online');
  window.scrollTo(0, 0);
  state.cat = t;
  let pre = (await loadTiles())[t.n];
  if (t.me) pre = forYou(await loadTiles());
  if (pre && pre.length) { $('#s-status').textContent = ''; catFill(t, pre); return; }
  $('#s-status').textContent = 'Danh sách này chưa được tạo sẵn, đang tìm trên YouTube...';
  await searchOnline(t.q);
  if (state.cat === t && state.lists.online.length) catFill(t, state.lists.online);
}
$('#s-tiles').addEventListener('click', (e) => { const b = e.target.closest('.tile'); if (b) openCat(TILES[+b.dataset.i]); });
$('#today-pl').addEventListener('click', (e) => { const b = e.target.closest('.tile'); if (b) openCat(TILES[+b.dataset.i]); });
$('#ca-play').onclick = () => { const l = state.lists.online; if (!l.length) return; state.queue = l; setPmode('all'); playIndex(0); };
$('#ca-shuf').onclick = () => { const l = state.lists.online; if (!l.length) return; state.queue = l; setPmode('shuffle'); playIndex(Math.floor(Math.random() * l.length)); };
$('#cat-back').onclick = exitSearch;
$('#q-x').onclick = exitSearch;
$('#s-scope').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#s-scope button').forEach((x) => x.classList.toggle('on', x === b));
  const q = $('#q').value.trim();
  if (q.length >= 2 && $('#page-search').dataset.st === 'typing') { if (scope() === 'all') searchOnline(q); else { state.lists.online = []; fill('online', '#list-online'); $('#h-online').hidden = true; $('#s-status').textContent = ''; } }
});
function sgTap(e) {
  const r = e.target.closest('#rc-clear'); if (r) { LS.set('recent', []); renderRecent(); return; }
  const s = e.target.closest('.sg'); if (s) runSearch(s.dataset.q);
}
$('#s-recent').addEventListener('click', sgTap);
$('#s-sug').addEventListener('click', sgTap);
$('#q').addEventListener('focus', () => { if (!$('#q').value.trim() && $('#page-search').dataset.st !== 'cat') setSearchState('focus'); });
$('#q').addEventListener('input', (e) => {
  const q = e.target.value;
  if (!q.trim()) { sugSeq++; setSearchState('focus'); return; }
  setSearchState('typing');
  searchLocal(q);
  if (q.trim().length >= 2) showSuggest(q.trim());
});
$('#sform').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#q').value); });
setSearchState('idle');

/* ===== js/07-khoi-dong.js ===== */
// Hit 1M – phần 07-khoi-dong (tách từ app.js v49, giữ nguyên thứ tự chạy)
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
  try { yt && yt.pauseVideo(); } catch (e) { note(e); }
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
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(note);

/* ===== js/08-giao-dien-mau.js ===== */
// Hit 1M – phần 08-giao-dien-mau (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- v37: nền theo dải màu của ảnh ---------- */
function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
const hsl = (h, s, l) => `hsl(${Math.round(h)},${Math.round(s * 100)}%,${Math.round(l * 100)}%)`;
function palette(src, cb) {
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const N = 24, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data, px = [];
      for (let i = 0; i < d.length; i += 4) { const [h, s, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]); if (l > .08 && l < .95) px.push({ h, s, l, w: s * (1 - Math.abs(l - .5)) + .05 }); }
      px.sort((a, b) => b.w - a.w);
      const out = [];
      for (const p of px) { if (out.every((o) => Math.min(Math.abs(o.h - p.h), 360 - Math.abs(o.h - p.h)) > 28 || Math.abs(o.l - p.l) > .25)) out.push(p); if (out.length === 4) break; }
      if (!out.length) return cb(null);
      while (out.length < 4) { const b = out[out.length % Math.max(1, out.length)]; out.push({ h: (b.h + 24 * out.length) % 360, s: b.s, l: b.l }); }
      cb(out.map((p) => ({ h: p.h, s: Math.min(.68, Math.max(.3, p.s * 1.05)), l: p.l })));
    } catch { cb(null); }
  };
  img.onerror = () => cb(null);
  img.src = src;
}
function applyPalette(song) {
  const lv = $('#lv'), root = document.documentElement.style;
  const src = LS.get('disc-photo', '') || (song && song.thumb) || '';
  if (!src) return;
  palette(src, (p) => {
    if (!p || (state.song && song && state.song.id !== song.id)) return;
    const set = (k, v) => { lv.style.setProperty(k, v); root.setProperty(k, v); };
    set('--c0', hsl(p[0].h, .5, .1));
    set('--c1', hsl(p[0].h, p[0].s, Math.min(.5, Math.max(.3, p[0].l))));
    set('--c2', hsl(p[1].h, p[1].s, Math.min(.46, Math.max(.26, p[1].l))));
    set('--c3', hsl(p[2].h, p[2].s, Math.min(.42, Math.max(.22, p[2].l))));
    set('--c4', hsl(p[3].h, p[3].s, Math.min(.4, Math.max(.2, p[3].l))));
    set('--acc', hsl(p[0].h, Math.max(.6, p[0].s), .72));
  });
}
{ const _sa = setAccent; setAccent = function (song) { _sa(song); applyPalette(song); }; }

/* ===== js/09-menu.js ===== */
// Hit 1M – phần 09-menu (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- v37: menu ⋯ kiểu Apple Music ---------- */
const CTX_I = {
  plus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="currentColor"/><path d="M12 7.6v8.8M7.6 12h8.8" stroke="#000" stroke-width="2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="currentColor"/><path d="M7.8 12.4l3 3 5.6-6.2" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3.5M7.8 7.6L12 3.4l4.2 4.2M6 11H5a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 5 21h14a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 19 11h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M3.5 6.5h11M3.5 12h7M3.5 17.5h11M18 9.5v8M14 13.5h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  disc: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="7" r="2.3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="17" r="2.3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};
let ctxSong = null, ctxFromPlayer = false;
function closeCtx() { $('#ctx').hidden = $('#ctx-bg').hidden = true; }
function openCtx(song, anchor, fromPlayer) {
  if (!song) return;
  ctxSong = song; ctxFromPlayer = !!fromPlayer;
  const d = splitTitle(song), isNorm = !song.kind || song.kind === 'song';
  const lib = inLib(song.id);
  $('#ctx').innerHTML = `
    <div class="cx-head"><img src="${esc(song.thumb)}" alt=""><div><b>${esc(d.name || song.title)}</b><span>${esc(d.fromTitle ? d.artist : song.artist)}</span></div></div>
    <div class="cx-top">
      <button data-c="lib">${lib ? CTX_I.check : CTX_I.plus}<span>${lib ? 'Đã trong thư viện' : 'Thêm vào thư viện'}</span></button>
      <button data-c="share">${CTX_I.share}<span>Chia sẻ</span></button>
    </div>
    <div class="cx-list">
      <button data-c="queue">${CTX_I.list}<span>Thêm vào hàng chờ karaoke</span></button>
      ${isNorm ? `<button data-c="kara">${CTX_I.mic}<span>Hát karaoke bài này</span></button>` : ''}
      <button data-c="artist">${CTX_I.person}<span>Đi tới nghệ sĩ<small>${esc(d.fromTitle ? d.artist : song.artist)}</small></span></button>
      ${fromPlayer ? `<button data-c="disc">${CTX_I.disc}<span>Ảnh đĩa & cài đặt phát</span></button>` : ''}
    </div>`;
  $('#ctx').hidden = $('#ctx-bg').hidden = false;
  const W = innerWidth, H = innerHeight, cx = $('#ctx'), w = Math.min(330, W - 24);
  cx.style.width = w + 'px';
  const r = anchor ? anchor.getBoundingClientRect() : { right: W - 16, bottom: H / 2, top: H / 2 };
  const hh = cx.offsetHeight;
  let top = r.bottom + 8; if (top + hh > H - 12) top = Math.max(12, r.top - hh - 8);
  cx.style.top = top + 'px'; cx.style.left = Math.max(12, Math.min(W - w - 12, r.right - w)) + 'px';
}
$('#ctx-bg').onclick = closeCtx;
$('#ctx').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b || !ctxSong) return;
  const song = ctxSong, act = b.dataset.c, d = splitTitle(song);
  closeCtx();
  if (act === 'lib') toggleLib(song.id, song);
  else if (act === 'queue') addParty(song.id);
  else if (act === 'share') {
    const url = 'https://youtu.be/' + song.id, title = (d.name || song.title) + ' – ' + (d.fromTitle ? d.artist : song.artist);
    try { if (navigator.share) await navigator.share({ title, url }); else { await navigator.clipboard.writeText(url); toast('Đã chép liên kết', 1500); } } catch (e) { note(e); }
  } else if (act === 'artist') {
    const a = d.fromTitle ? d.artist : song.artist;
    closeLyrics(); showPage('search'); runSearch(a);
  } else if (act === 'kara') {
    if (!state.song || state.song.id !== song.id) { state.queue = [song]; state.lists.__ctx = state.queue; playIndex(0); }
    view = 'karaoke'; LS.set('view', 'karaoke'); applyView(); openLyrics(); if (state.song) useBeat(state.song, Math.max(0, pos() / 1000));
  } else if (act === 'disc') toggleSheet(true);
});
// nút ⋯ trên trình phát mở menu mới (cài đặt cũ nằm trong mục "Ảnh đĩa & cài đặt phát")
$('#more-btn').onclick = () => openCtx(state.song, $('#more-btn'), true);
// nhấn giữ một hàng bài hát = mở menu
{
  let t = null, sx = 0, sy = 0, held = false;
  const clr = () => { clearTimeout(t); t = null; };
  document.addEventListener('touchstart', (e) => { const r = e.target.closest('.row'); if (!r || e.target.closest('button')) return; held = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    t = setTimeout(() => { held = true; const id = r.dataset.id, all = [].concat(state.lists.today, state.lists.online, state.lists.local, state.lists.lib, state.lists.libInst, state.lists.libKs, state.lists.libKd, state.lists.hist, state.songs);
      const s = all.find((x) => x && x.id === id); if (s) { try { navigator.vibrate && navigator.vibrate(12); } catch (e) { note(e); } openCtx(s, r, false); } }, 480); }, { passive: true });
  document.addEventListener('touchmove', (e) => { if (t && (Math.abs(e.touches[0].clientX - sx) > 8 || Math.abs(e.touches[0].clientY - sy) > 8)) clr(); }, { passive: true });
  document.addEventListener('touchend', clr, { passive: true });
  document.addEventListener('click', (e) => { if (held) { held = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
{ const _rd = refreshDisc; refreshDisc = function () { _rd(); try { applyPalette(state.song); } catch (e) { note(e); } }; }

/* ===== js/10-sao-luu.js ===== */
// Hit 1M – phần 10-sao-luu (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- v39: sao lưu / khôi phục ---------- */
const BK_KEYS = ['lib', 'hist', 'disc-photo', 'recent', 'pmode', 'view', 'tv', 'party'];
$('#bk-save').onclick = async () => {
  const data = { app: 'hit1m', ver: 39, at: new Date().toISOString(), ls: {} };
  BK_KEYS.forEach((k) => { const v = LS.get(k, undefined); if (v !== undefined && v !== null && v !== '') data.ls[k] = v; });
  const name = 'hit1m-saoluu-' + new Date().toISOString().slice(0, 10) + '.json';
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  try {
    const f = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Sao lưu Hit 1M' }); LS.set('bk-last', Date.now()); toast('Đã tạo file sao lưu', 2000); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  LS.set('bk-last', Date.now()); toast('Đã tải file sao lưu', 2000);
};
$('#bk-file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || d.app !== 'hit1m' || !d.ls) throw new Error('bad');
    let n = 0;
    // thư viện/lịch sử: gộp với dữ liệu đang có, không trùng bài
    for (const k of ['lib', 'hist']) {
      if (!Array.isArray(d.ls[k])) continue;
      const cur = LS.get(k, []) || [], ids = new Set(cur.map((s) => s.id));
      const add = d.ls[k].filter((s) => s && s.id && !ids.has(s.id));
      LS.set(k, cur.concat(add)); n += add.length;
    }
    ['disc-photo', 'recent', 'pmode', 'view', 'tv', 'party'].forEach((k) => { if (d.ls[k] !== undefined && (k !== 'disc-photo' || !LS.get('disc-photo', ''))) LS.set(k, d.ls[k]); });
    toast('Đã nạp xong, thêm ' + n + ' bài. Đang tải lại...', 2500);
    setTimeout(() => location.reload(), 1200);
  } catch { toast('File không đúng, không nạp được', 3000); }
};

/* ---------- v42: bảo vệ dữ liệu ---------- */
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { note(e); }
$('#bk-hist').onclick = () => {
  const cur = LS.get('lib', []) || [], ids = new Set(cur.map((s) => s.id));
  const add = (LS.get('hist', []) || []).filter((s) => s && s.id && !ids.has(s.id));
  if (!add.length) { toast('Lịch sử đã nằm hết trong thư viện', 2200); return; }
  LS.set('lib', cur.concat(add)); toast('Đã thêm ' + add.length + ' bài vào thư viện. Đang tải lại...', 2200); setTimeout(() => location.reload(), 1200);
};
// nhắc sao lưu mỗi 7 ngày khi thư viện có bài
setTimeout(() => {
  try {
    const last = LS.get('bk-last', 0), n = (LS.get('lib', []) || []).length;
    if (n >= 3 && Date.now() - last > 7 * 864e5) { toast('Nhớ sao lưu thư viện: ⋯ → Ảnh đĩa & cài đặt phát → Lưu thư viện ra file', 6000); LS.set('bk-last', Date.now()); }
    if (!last) LS.set('bk-last', Date.now());
  } catch (e) { note(e); }
}, 6000);

/* ===== js/11-thu-am.js ===== */
// Hit 1M – phần 11-thu-am (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- v45: thu âm giọng hát ---------- */
const RDB = () => new Promise((ok, no) => { const q = indexedDB.open('hit1m', 1); q.onupgradeneeded = () => q.result.createObjectStore('rec', { keyPath: 'id', autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const rdb = async (mode, fn) => { const db = await RDB(); return new Promise((ok, no) => { const tx = db.transaction('rec', mode), st = tx.objectStore('rec'), r = fn(st); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }); };
let recM = null, recChunks = [], recT0 = 0, recTick = null, recStream = null, recSong = null;
const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function recUi() {
  const b = $('#rec-btn'), on = !!recM;
  b.classList.toggle('on', on);
  b.querySelector('span').textContent = on ? mmss((Date.now() - recT0) / 1000) : 'Thu';
}
async function recStart() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Máy này chưa hỗ trợ thu âm', 3000); return; }
  try {
    // tắt khử vọng để thu được cả tiếng beat phát ra loa lẫn giọng hát
    recStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch { toast('Chưa được cấp quyền micro. Vào Cài đặt → Safari → Micro để cho phép.', 4500); return; }
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  recChunks = []; recM = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined); recSong = state.song;
  recM.ondataavailable = (e) => e.data && e.data.size && recChunks.push(e.data);
  recM.onstop = async () => {
    const dur = (Date.now() - recT0) / 1000, type = recM.mimeType || mime || 'audio/mp4';
    recStream.getTracks().forEach((t) => t.stop()); clearInterval(recTick); recM = null; recUi();
    if (dur < 2) { toast('Bản thu quá ngắn', 1800); return; }
    const d = recSong ? splitTitle(recSong) : { name: 'Bản thu', artist: '' };
    try { await rdb('readwrite', (st) => st.add({ title: (d.name || (recSong && recSong.title) || 'Bản thu'), artist: recSong ? (d.fromTitle ? d.artist : recSong.artist) : '', at: Date.now(), dur, type, blob: new Blob(recChunks, { type }) })); toast('Đã lưu bản thu trong Thư viện → Bản thu của tôi', 3500); renderRec(); }
    catch { toast('Không lưu được bản thu (hết dung lượng?)', 3500); }
  };
  recT0 = Date.now(); recM.start(1000); recTick = setInterval(recUi, 500); recUi();
}
$('#rec-btn').onclick = () => { if (recM) recM.stop(); else recStart(); };
// chỉ hiện nút thu ở chế độ Karaoke (cả bản của app lẫn video karaoke làm sẵn)
function recVis() { const lv = $('#lv'); $('#rec-btn').hidden = !(lv.classList.contains('v-karaoke') || lv.classList.contains('v-video')) && !recM; }
{ const _av = applyView; applyView = function () { _av(); recVis(); }; }
let recAudio = null;
async function renderRec() {
  let all = []; try { all = await rdb('readonly', (st) => st.getAll()); } catch (e) { note(e); }
  all.sort((a, b) => b.at - a.at);
  $('#h-rec').hidden = !all.length;
  $('#list-rec').innerHTML = all.map((r) => `<div class="rec-row" data-id="${r.id}"><div class="rec-i"><b>${esc(r.title)}</b><span>${esc(r.artist ? r.artist + ' · ' : '')}${new Date(r.at).toLocaleDateString('vi-VN')} · ${mmss(r.dur)}</span></div><button data-a="play" aria-label="Nghe lại">▶</button><button data-a="share" aria-label="Chia sẻ">⤴</button><button data-a="del" aria-label="Xóa">✕</button></div>`).join('');
}
$('#list-rec').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const id = +b.closest('.rec-row').dataset.id, r = await rdb('readonly', (st) => st.get(id)); if (!r) return;
  if (b.dataset.a === 'play') {
    try { if (recAudio) { recAudio.pause(); URL.revokeObjectURL(recAudio.src); } } catch (e) { note(e); }
    try { yt && yt.pauseVideo(); } catch (e) { note(e); }
    recAudio = new Audio(URL.createObjectURL(r.blob)); recAudio.play().catch(() => toast('Không phát được bản thu', 2500));
  } else if (b.dataset.a === 'share') {
    const ext = /webm/.test(r.type) ? 'webm' : 'm4a', f = new File([r.blob], (r.title || 'ban-thu') + '.' + ext, { type: r.type });
    try { if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: r.title }); else toast('Máy này chưa chia sẻ được file', 2500); } catch (e) { note(e); }
  } else if (b.dataset.a === 'del') {
    if (!confirm('Xóa bản thu này?')) return;
    await rdb('readwrite', (st) => st.delete(id)); renderRec();
  }
});
renderRec();

/* ===== js/12-ho-so-chia-se.js ===== */
// Hit 1M – phần 12-ho-so-chia-se (tách từ app.js v49, giữ nguyên thứ tự chạy)
/* ---------- v46: người nghe (hồ sơ), tổng kết năm, chia sẻ link có chọn ---------- */
const PFK = ['lib', 'hist', 'stats'];
const profiles = () => { const p = LS.get('profiles', null); return Array.isArray(p) && p.length ? p : [{ id: 'p1', name: 'Tôi' }]; };
const curPf = () => { const id = LS.get('profile', 'p1'); return profiles().find((x) => x.id === id) || profiles()[0]; };
function switchProfile(id) {
  const cur = curPf(); if (cur.id === id) return;
  PFK.forEach((k) => LS.set(`pf:${cur.id}:${k}`, LS.get(k, k === 'stats' ? {} : [])));
  PFK.forEach((k) => LS.set(k, LS.get(`pf:${id}:${k}`, k === 'stats' ? {} : [])));
  LS.set('profile', id); LS.set('who', (profiles().find((x) => x.id === id) || {}).name || '');
  location.reload();
}
function pfLabel() { $('#pf-btn span').textContent = curPf().name; }
pfLabel();
function menuHtml(inner) { $('#ctx').innerHTML = inner; $('#ctx').hidden = $('#ctx-bg').hidden = false; $('#ctx').style.width = Math.min(340, innerWidth - 24) + 'px'; $('#ctx').style.left = Math.max(12, (innerWidth - Math.min(340, innerWidth - 24)) / 2) + 'px'; $('#ctx').style.top = Math.max(12, innerHeight * 0.18) + 'px'; $('#ctx').style.zIndex = 300; $('#ctx-bg').style.zIndex = 299; ctxSong = null; }
$('#pf-btn').onclick = () => {
  const cur = curPf();
  menuHtml(`<div class="cx-head"><div><b>Ai đang nghe?</b><span>Mỗi người có thư viện và tổng kết riêng</span></div></div><div class="cx-list">${profiles().map((p) => `<button data-pf="${p.id}">${p.id === cur.id ? '✓ ' : ''}${esc(p.name)}</button>`).join('')}<button data-pf="+share">Chia sẻ app qua link…</button><button data-pf="+recv">Nhận từ link…</button><button data-pf="+new">＋ Thêm người</button><button data-pf="+ren">Đổi tên "${esc(cur.name)}"</button>${profiles().length > 1 ? '<button data-pf="+del">Xóa "' + esc(cur.name) + '"</button>' : ''}</div>`);
};
$('#ctx').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pf]'); if (!b) return;
  const v = b.dataset.pf; closeCtx();
  const list = profiles();
  if (v === '+share') return openShareDialog();
  if (v === '+recv') return $('#recv-link').onclick();
  if (v === '+new') { const n = (window.prompt('Tên người mới (ví dụ: Ba, Mẹ, Zen)') || '').trim().slice(0, 14); if (!n) return; const id = 'p' + Date.now().toString(36); LS.set('profiles', list.concat([{ id, name: n }])); switchProfile(id); }
  else if (v === '+ren') { const n = (window.prompt('Tên mới', curPf().name) || '').trim().slice(0, 14); if (!n) return; LS.set('profiles', list.map((p) => (p.id === curPf().id ? { ...p, name: n } : p))); LS.set('who', n); pfLabel(); toast('Đã đổi tên', 1500); }
  else if (v === '+del') { if (!confirm('Xóa "' + curPf().name + '" cùng thư viện và lịch sử của người này?')) return; const id = curPf().id, rest = list.filter((p) => p.id !== id); PFK.forEach((k) => localStorage.removeItem(`pf:${id}:${k}`)); LS.set('profiles', rest); LS.set('profile', rest[0].id); PFK.forEach((k) => LS.set(k, LS.get(`pf:${rest[0].id}:${k}`, k === 'stats' ? {} : []))); location.reload(); }
  else switchProfile(v);
});

// đếm lượt nghe để làm tổng kết năm (chỉ lưu trên máy)
function statsGet() { const y = new Date().getFullYear(), s = LS.get('stats', {}) || {}; return s.y === y ? s : { y, songs: {}, artists: {}, sec: 0, plays: 0 }; }
let lastCount = { id: '', t: 0 };
function statsHit(song) {
  if (!song || (lastCount.id === song.id && Date.now() - lastCount.t < 20000)) return; lastCount = { id: song.id, t: Date.now() };
  const s = statsGet(), d = splitTitle(song), art = (d.fromTitle ? d.artist : song.artist) || '';
  const e = s.songs[song.id] || [0, d.name || song.title, art]; e[0]++; s.songs[song.id] = e;
  if (art) s.artists[art] = (s.artists[art] || 0) + 1; s.plays++; LS.set('stats', s);
}
setInterval(() => { try { if (isPlaying()) { const s = statsGet(); s.sec += 10; LS.set('stats', s); } } catch (e) { note(e); } }, 10000);
{ const _pi = playIndex; playIndex = function (i) { _pi(i); try { statsHit(state.song); } catch (e) { note(e); } }; }

function wrapCanvas() {
  const s = statsGet(), W = 1080, H = 1440, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const cs = getComputedStyle(document.documentElement), c1 = cs.getPropertyValue('--c1').trim() || '#5b3a8a', c2 = cs.getPropertyValue('--c2').trim() || '#8a2f4f', c3 = cs.getPropertyValue('--c3').trim() || '#1f3f6f';
  const bgG = g.createLinearGradient(0, 0, W, H); bgG.addColorStop(0, c1); bgG.addColorStop(0.55, c2); bgG.addColorStop(1, '#120d16'); g.fillStyle = bgG; g.fillRect(0, 0, W, H);
  const r = g.createRadialGradient(W * 0.2, H * 0.1, 10, W * 0.2, H * 0.1, 700); r.addColorStop(0, 'rgba(255,255,255,.18)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H);
  const F = '-apple-system,"SF Pro Display","Segoe UI",Roboto,sans-serif'; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `600 44px ${F}`; g.globalAlpha = .75; g.fillText('TỔNG KẾT ' + s.y, 80, 130); g.globalAlpha = 1;
  g.font = `800 96px ${F}`; g.fillText(curPf().name, 80, 245);
  const top = Object.values(s.songs).sort((a, b) => b[0] - a[0]).slice(0, 5), ta = Object.entries(s.artists).sort((a, b) => b[1] - a[1])[0];
  g.font = `600 40px ${F}`; g.globalAlpha = .8; g.fillText(`${s.plays} lượt nghe · ${Math.round(s.sec / 60)} phút`, 80, 320); g.globalAlpha = 1;
  g.font = `700 46px ${F}`; g.fillText('Bài nghe nhiều nhất', 80, 440);
  top.forEach((e, i) => { const y = 520 + i * 118; g.font = `800 64px ${F}`; g.globalAlpha = .55; g.fillText(String(i + 1), 80, y); g.globalAlpha = 1; g.font = `700 44px ${F}`; let t = e[1]; while (g.measureText(t).width > 700 && t.length > 4) t = t.slice(0, -2); g.fillText(t === e[1] ? t : t + '…', 170, y - 12); g.font = `500 34px ${F}`; g.globalAlpha = .7; g.fillText((e[2] || '') + ' · ' + e[0] + ' lần', 170, y + 28); g.globalAlpha = 1; });
  if (!top.length) { g.font = `500 42px ${F}`; g.globalAlpha = .7; g.fillText('Chưa có lượt nghe nào. Hãy nghe thêm nhé!', 80, 540); g.globalAlpha = 1; }
  if (ta) { g.font = `700 46px ${F}`; g.fillText('Nghệ sĩ nghe nhiều nhất', 80, 1190); g.font = `800 64px ${F}`; let t = ta[0]; while (g.measureText(t).width > 920 && t.length > 4) t = t.slice(0, -2); g.fillText(t, 80, 1265); }
  g.font = `600 38px ${F}`; g.globalAlpha = .85; g.fillText('Hit 1M · designed by', 80, 1370); const w = g.measureText('Hit 1M · designed by ').width; g.fillStyle = '#fa2d48'; g.fillText('♥', 80 + w, 1370); g.fillStyle = '#fff'; g.fillText(' papa Zin & Zen ', 80 + w + g.measureText('♥').width, 1370); const w2 = g.measureText(' papa Zin & Zen ').width; g.fillStyle = '#fa2d48'; g.fillText('♥', 80 + w + g.measureText('♥').width + w2, 1370);
  return c;
}
$('#wrap-btn').onclick = () => {
  const c = wrapCanvas(), url = c.toDataURL('image/png');
  const o = document.createElement('div'); o.id = 'wrap-o'; o.innerHTML = `<div class="wrap-box"><img src="${url}" alt=""><div class="wrap-act"><button id="wrap-share">Chia sẻ ảnh</button><button id="wrap-close">Đóng</button></div></div>`;
  document.body.appendChild(o);
  $('#wrap-close').onclick = () => o.remove();
  $('#wrap-share').onclick = () => c.toBlob(async (b) => { const f = new File([b], 'tong-ket-hit1m.png', { type: 'image/png' }); try { if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'Tổng kết Hit 1M' }); else { const a = document.createElement('a'); a.href = url; a.download = f.name; a.click(); } } catch (e) { note(e); } });
};

/* chia sẻ app qua link, tùy chọn kèm playlist / ảnh đĩa */
const b64u = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (t) => { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; const b = atob(t), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
async function packData(o) { const st = new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream('deflate-raw')); return b64u(new Uint8Array(await new Response(st).arrayBuffer())); }
async function unpackData(t) { const st = new Blob([unb64u(t)]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return JSON.parse(await new Response(st).text()); }
function tinyPhoto() {
  return new Promise((ok) => { const src = LS.get('disc-photo', ''); if (!src) return ok(''); const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 120; c.getContext('2d').drawImage(im, 0, 0, 120, 120); ok(c.toDataURL('image/jpeg', 0.5)); }; im.onerror = () => ok(''); im.src = src; });
}
const SHARE_MAX = 6500;
function openShareDialog() {
  toggleSheet(false);
  const nLib = state.lib.length, hasPh = !!LS.get('disc-photo', '');
  menuHtml(`<div class="cx-head"><div><b>Chia sẻ Hit 1M</b><span>Chọn thứ bạn muốn gửi kèm link</span></div></div>
    <div class="cx-list"><label class="ck"><input type="checkbox" id="sh-pl" ${nLib ? 'checked' : 'disabled'}><span>Kèm playlist đã chọn<small>${nLib ? nLib + ' bài trong thư viện' : 'Thư viện đang trống'}</small></span></label>
    <label class="ck"><input type="checkbox" id="sh-ph" ${hasPh ? 'checked' : 'disabled'}><span>Kèm ảnh đĩa hát<small>${hasPh ? 'Ảnh bạn đã chọn cho đĩa' : 'Chưa đặt ảnh đĩa'}</small></span></label>
    <button data-sh="go">Chia sẻ link</button></div><p class="foot" style="padding:6px 10px">Bỏ chọn cả hai thì chỉ gửi link app. Người nhận sẽ được hỏi trước khi nhận.</p>`);
}
$('#share-app').onclick = openShareDialog;
$('#ctx').addEventListener('click', async (e) => {
  if (!e.target.closest('[data-sh]')) return;
  const wantPl = $('#sh-pl') && $('#sh-pl').checked, wantPh = $('#sh-ph') && $('#sh-ph').checked; closeCtx();
  const base = location.origin + location.pathname; let link = base, note = '';
  if (wantPl || wantPh) {
    let list = wantPl ? state.lib.slice(0, 60) : [], photo = wantPh ? await tinyPhoto() : '';
    const build = async () => base + '#s=' + await packData({ v: 1, n: curPf().name, l: list.map((s) => [s.id, s.title, s.artist, s.duration || 0, s.kind || 0]), p: photo });
    link = await build();
    if (link.length > SHARE_MAX && photo) { photo = ''; link = await build(); note = 'Ảnh đĩa hơi lớn nên chưa kèm được vào link. '; }
    while (link.length > SHARE_MAX && list.length > 10) { list = list.slice(0, Math.floor(list.length * 0.7)); link = await build(); note = (note || '') + 'Link dài nên chỉ gửi ' + list.length + ' bài đầu. '; }
  }
  try { if (navigator.share) await navigator.share({ title: 'Hit 1M', text: 'Mời bạn nghe nhạc cùng Hit 1M', url: link }); else { await navigator.clipboard.writeText(link); toast('Đã chép link. ' + note, 3500); return; } if (note) toast(note, 4500); } catch (e) { note(e); }
});
async function receiveShared(packed) {
  let d; try { d = await unpackData(packed); } catch { toast('Link chia sẻ không đọc được', 3000); return; }
  const idok = /^[\w-]{11}$/, kinds = new Set(['inst', 'ks', 'kd']);
  const songs = (Array.isArray(d.l) ? d.l : []).filter((x) => Array.isArray(x) && idok.test(x[0])).slice(0, 80).map((x) => ({ id: x[0], title: String(x[1] || '').slice(0, 140), artist: String(x[2] || '').slice(0, 80), thumb: 'https://i.ytimg.com/vi/' + x[0] + '/mqdefault.jpg', likes: 0, duration: +x[3] || 0, published: '', ...(kinds.has(x[4]) ? { kind: x[4] } : {}) }));
  const photo = typeof d.p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.p) && d.p.length < 40000 ? d.p : '';
  if (!songs.length && !photo) { toast('Link này không kèm playlist hay ảnh', 2500); return; }
  menuHtml(`<div class="cx-head"><div><b>${esc(String(d.n || 'Một người bạn').slice(0, 20))} chia sẻ với bạn</b><span>Bạn muốn nhận gì?</span></div></div><div class="cx-list">${songs.length ? `<label class="ck"><input type="checkbox" id="rc-pl" checked><span>Playlist ${songs.length} bài<small>Thêm vào thư viện của bạn</small></span></label>` : ''}${photo ? `<label class="ck"><input type="checkbox" id="rc-ph" checked><span>Ảnh đĩa hát<small>Thay ảnh đĩa hiện tại của bạn</small></span><img src="${photo}" alt="" class="ph"></label>` : ''}<button data-rc="go">Nhận</button><button data-rc="no">Không nhận</button></div>`);
  window.__rc = { songs, photo };
}
$('#ctx').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rc]'); if (!b || !window.__rc) return;
  const { songs, photo } = window.__rc, pl = $('#rc-pl') && $('#rc-pl').checked, ph = $('#rc-ph') && $('#rc-ph').checked; window.__rc = null; closeCtx();
  if (b.dataset.rc !== 'go') return;
  if (pl) { const cur = state.lib, ids = new Set(cur.map((s) => s.id)); state.lib = cur.concat(songs.filter((s) => !ids.has(s.id))); LS.set('lib', state.lib); }
  if (ph) LS.set('disc-photo', photo);
  toast('Đã nhận. Đang tải lại...', 1800); setTimeout(() => location.reload(), 1000);
});
$('#recv-link').onclick = () => { toggleSheet(false); const t = (window.prompt('Dán link chia sẻ vào đây') || '').trim(); const i = t.indexOf('#s='); if (i < 0) { if (t) toast('Đây không phải link chia sẻ của Hit 1M', 2800); return; } receiveShared(t.slice(i + 3)); };
if (location.hash.startsWith('#s=')) { const p = location.hash.slice(3); history.replaceState(null, '', location.pathname + location.search); setTimeout(() => receiveShared(p), 600); }

/* ---------- v50: chép nhật ký lỗi để gửi người sửa ---------- */
$('#err-copy').onclick = async () => {
  const log = LS.get('errlog', []) || [];
  if (!log.length) { toast('Chưa ghi nhận lỗi nào', 2200); return; }
  const txt = 'Hit 1M v50 – ' + navigator.userAgent + '\n' + log.map((x) => `${x.t}  ${x.w}  ${x.m}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Đã chép ' + log.length + ' dòng lỗi', 2500); } catch (e) { note(e, 'chép nhật ký'); toast('Máy không cho chép tự động', 2500); }
};
