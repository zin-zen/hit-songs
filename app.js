'use strict';
const { normalize, splitTitle, firstArtist, parseLrc, findLine, fmtLikes, fmtTime } = Lib;
const $ = (s) => document.querySelector(s);

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const state = {
  songs: [], updatedAt: null, tab: 'new', q: '',
  favs: new Set(LS.get('favs', [])),
  queue: [], idx: -1, song: null, shuffle: false,
};
const mode = () => LS.get('mode', 'yt');       // 'yt' = phát trong app (lời chuẩn), 'ext' = app nhạc ngoài
const extApp = () => LS.get('app', 'spotify');
const offsetMs = () => (state.song ? LS.get('off:' + state.song.id, 0) : 0); // chỉnh lệch lời riêng cho từng bài
const FRESH_MS = 120 * 864e5;
const isFreshSong = (s) => Date.now() - Date.parse(s.published) <= FRESH_MS;

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms); }

/* ---------- Đồng hồ vị trí phát ---------- */
let clock = { base: 0, startedAt: 0, running: false }; // chế độ app ngoài
let yt = null, ytPending = null;                      // chế độ YouTube

function isPlaying() {
  if (mode() === 'yt') { try { return yt && yt.getPlayerState() === 1; } catch { return false; } }
  return clock.running;
}
function pos() {
  if (mode() === 'yt') { try { return ((yt && yt.getCurrentTime()) || 0) * 1000; } catch { return 0; } }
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
function ensureYT(videoId) {
  ytPending = videoId;
  if (yt && yt.loadVideoById) { yt.loadVideoById(videoId); ytPending = null; return; }
  if (document.getElementById('yt-api')) return;
  const s = document.createElement('script');
  s.id = 'yt-api'; s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);
  window.onYouTubeIframeAPIReady = () => {
    yt = new YT.Player('player', {
      width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => { if (ytPending) { yt.loadVideoById(ytPending); ytPending = null; } },
        onStateChange: (e) => { if (e.data === 0) playIndex(nextIndex(1)); updateChrome(); },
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
  state.idx = i; state.song = song;
  const d = splitTitle(song);
  $('#lv-cover').src = $('#mini-cover').src = song.thumb;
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
    ensureYT(song.id);
  } else {
    try { yt && yt.pauseVideo(); } catch {}
    $('#yt-wrap').hidden = true;
    clock = { base: 0, startedAt: 0, running: false };
    $('#start').textContent = '▶ Phát trong ' + appName();
    $('#start-box').hidden = false;
  }
  openLyrics();
  updateChrome();
  render();
}

function setAccent(song) {
  const lv = $('#lv');
  lv.style.setProperty('--cover', `url("${song.thumb.replace(/"/g, '')}")`);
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

function updateChrome() {
  $('#reopen').hidden = mode() === 'yt';
  $('#mode-btn').textContent = mode() === 'yt' ? 'Trong app' : '↗ ' + appName();
  const icon = isPlaying() ? '⏸' : '▶';
  $('#play').textContent = icon; $('#mini-play').textContent = icon;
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
  const p = pos(), total = state.song.duration * 1000;
  $('#bar-fill').style.width = Math.min(100, (p / total) * 100) + '%';
  $('#t-cur').textContent = fmtTime(p);
  if (mode() === 'ext' && clock.running && p > total + 4000) { clock.base = total; clock.running = false; updateChrome(); }
  if (!lines.length) return;
  const i = findLine(lines, p + offsetMs());
  if (i === curLine) return;
  curLine = i;
  const kids = $('#lyrics').children;
  for (let k = 0; k < kids.length; k++) kids[k].className = k === i ? 'cur' : k < i ? 'past' : '';
  if (i >= 0 && performance.now() - lastUserScroll > 4000) {
    const el = kids[i], box = $('#lyrics');
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }
}

/* ---------- Màn hình lời ---------- */
let wakeLock = null;
async function wake() { try { if ('wakeLock' in navigator && !$('#lv').hidden && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
function openLyrics() { $('#lv').hidden = false; wake(); }
function closeLyrics() { $('#lv').hidden = true; try { wakeLock && wakeLock.release(); } catch {} }
document.addEventListener('visibilitychange', wake);
$('#lv-close').onclick = closeLyrics;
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
$('#bar').addEventListener('click', (e) => {
  if (!state.song) return;
  const r = $('#bar').getBoundingClientRect();
  setPos(((e.clientX - r.left) / r.width) * state.song.duration * 1000);
  curLine = -2;
});

$('#play').onclick = togglePlay;
$('#mini-play').onclick = (e) => { e.stopPropagation(); togglePlay(); };
$('#next').onclick = () => (state.queue.length ? playIndex(nextIndex(1)) : toast('Hãy chọn bài từ danh sách'));
$('#prev').onclick = () => {
  if (!state.queue.length) return;
  if (pos() > 4000) { setPos(0); curLine = -2; } else playIndex(state.idx - 1);
};
$('#shuffle').onclick = () => { state.shuffle = !state.shuffle; $('#shuffle').classList.toggle('on', state.shuffle); toast(state.shuffle ? 'Bật phát ngẫu nhiên' : 'Tắt phát ngẫu nhiên'); };
function showOffset() { const v = offsetMs() / 1000; $('#off-val').textContent = (v > 0 ? '+' : '') + String(v).replace('.', ',') + 's'; }
function bumpOffset(d) { if (!state.song) return; LS.set('off:' + state.song.id, offsetMs() + d); showOffset(); curLine = -2; }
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
function visible() {
  let a = state.songs.slice();
  if (state.tab === 'new') { a = a.filter(isFreshSong).sort((x, y) => Date.parse(y.published) - Date.parse(x.published)); }
  else if (state.tab === 'fav') a = a.filter((s) => state.favs.has(s.id));
  else a.sort((x, y) => y.likes - x.likes);
  const q = normalize(state.q);
  if (q) a = a.filter((s) => normalize(s.title + ' ' + s.artist).includes(q));
  return a;
}

function ago(iso) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return d < 1 ? 'hôm nay' : d < 31 ? d + ' ngày trước' : Math.floor(d / 30) + ' tháng trước';
}

function render() {
  const list = visible();
  const rank = state.tab === 'all' && !state.q;
  $('#list').innerHTML = list.map((s, i) => {
    const d = splitTitle(s);
    const fresh = isFreshSong(s);
    const sub = state.tab === 'new' ? `${ago(s.published)} · ${fmtLikes(s.likes)}` : fmtLikes(s.likes);
    return `<div class="row-song${state.song && state.song.id === s.id ? ' playing' : ''}" data-id="${esc(s.id)}">
      ${rank ? `<i class="rk">${i + 1}</i>` : ''}
      <img loading="lazy" src="${esc(s.thumb)}" alt="">
      <div class="meta"><b class="t">${esc(d.name || s.title)}${fresh && state.tab !== 'new' ? ' <em class="new">MỚI</em>' : ''}</b><span class="a">${esc(d.fromTitle ? d.artist : s.artist)}</span><span class="l">${sub}</span></div>
      <button class="fav" aria-label="Yêu thích">${state.favs.has(s.id) ? '♥' : '♡'}</button>
    </div>`;
  }).join('');
  renderHero();
  const empty = $('#empty');
  empty.hidden = list.length > 0;
  if (!list.length) {
    empty.textContent = !state.songs.length
      ? 'Chưa có dữ liệu bài hát.\nVào GitHub → Actions → "Cập nhật bài hát hàng tuần" → Run workflow để tạo danh sách lần đầu.'
      : state.tab === 'fav' ? 'Chưa có bài yêu thích. Bấm ♡ ở một bài.' : state.tab === 'new' ? 'Chưa có bài mới phát hành trong danh sách. Xem tab "Hot nhất".' : 'Không tìm thấy.';
  }
}

function renderHero() {
  const show = state.tab === 'new' && !state.q;
  const fresh = state.songs.filter(isFreshSong).sort((x, y) => y.likes - x.likes).slice(0, 10);
  $('#hero').hidden = !show || fresh.length < 3;
  $('#hero-row').innerHTML = fresh.map((s) => {
    const d = splitTitle(s);
    return `<div class="card-s" data-id="${esc(s.id)}"><img loading="lazy" src="${esc(s.thumb)}" alt=""><b>${esc(d.name || s.title)}</b><span>${esc(d.fromTitle ? d.artist : s.artist)}</span></div>`;
  }).join('');
}

$('#list').addEventListener('click', (e) => {
  const row = e.target.closest('.row-song');
  if (!row) return;
  const id = row.dataset.id;
  if (e.target.closest('.fav')) {
    state.favs.has(id) ? state.favs.delete(id) : state.favs.add(id);
    LS.set('favs', [...state.favs]);
    return render();
  }
  const list = visible();
  state.queue = list;
  playIndex(list.findIndex((s) => s.id === id));
});
$('#hero-row').addEventListener('click', (e) => {
  const c = e.target.closest('.card-s'); if (!c) return;
  const list = state.songs.filter(isFreshSong).sort((x, y) => y.likes - x.likes).slice(0, 10);
  state.queue = list;
  playIndex(list.findIndex((s) => s.id === c.dataset.id));
});
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.tab = b.dataset.tab;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  render();
});
$('#q').addEventListener('input', (e) => { state.q = e.target.value; render(); });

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
  $('#updated').textContent = state.updatedAt
    ? `Cập nhật ${new Date(state.updatedAt).toLocaleDateString('vi-VN')} · ${state.songs.length} bài`
    : 'Chưa có dữ liệu';
  render();
}

showOffset();
loadSongs();
requestAnimationFrame(frame);
if (!LS.get('seen')) openSetup();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
