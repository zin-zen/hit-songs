// Các hàm thuần (không đụng DOM) — dùng chung cho app và test.
(function (root) {
  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // "Artist - Song (Official Video)" -> { artist, name }
  function splitTitle(song) {
    const t = String(song.title || '')
      .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
      .replace(/\s*[|｜]\s*(official|lyrics?|m\/?v|audio|visuali[sz]er|music video)\b.*$/i, '')
      .replace(/\s+[Il]\s+(official|lyrics?|m\/?v|audio)\b.*$/i, '')
      .replace(/\s+[|｜]\s+/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim();
    let segs = t.split(/\s+[-–—]\s+/).map((x) => x.trim()).filter(Boolean);
    if (segs.length > 1) {
      segs = segs.filter((x, i) => i === 0 || !/^(album|track|ost|from|teaser|full|ep\b)/i.test(x));
      const ch = normalize(firstArtist(song.artist));
      const hit = (x) => { const n = normalize(x); return ch && n && (n.includes(ch) || ch.includes(n)); };
      if (segs.length === 1) return { artist: song.artist || '', name: segs[0], fromTitle: false };
      if (segs.length === 2) {
        let [a, n] = segs;
        if (hit(n) && !hit(a)) [a, n] = [n, a];
        return { artist: a, name: n, fromTitle: true };
      }
      // ≥3 đoạn: "Ca sĩ - Nhóm - Tên bài": tên bài = đoạn cuối không phải ca sĩ
      const rest = segs.filter((x) => !hit(x));
      const name = (rest.length ? rest[rest.length - 1] : segs[segs.length - 1]);
      const artist = segs.find(hit) || segs[0];
      return { artist, name, fromTitle: true };
    }
    return { artist: song.artist || '', name: t, fromTitle: false };
  }

  function firstArtist(a) {
    return String(a || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\s+x\s+)\s*/i)[0].trim();
  }

  // Chọn bản Spotify khớp nhất: tên bài khớp, ưu tiên đúng ca sĩ, rồi gần thời lượng nhất.
  function pickBest(items, name, artist, durationSec) {
    const nn = normalize(name);
    const na = normalize(firstArtist(artist));
    const good = (items || []).filter((t) => {
      const tn = normalize(t.name);
      return tn && nn && (tn.includes(nn) || nn.includes(tn));
    });
    if (!good.length) return null;
    const score = (t) => {
      const artistHit = na && (t.artists || []).some((a) => normalize(a.name).includes(na) || na.includes(normalize(a.name))) ? 0 : 1;
      return [artistHit, Math.abs((t.duration_ms || 0) - durationSec * 1000)];
    };
    good.sort((a, b) => {
      const sa = score(a), sb = score(b);
      return sa[0] - sb[0] || sa[1] - sb[1];
    });
    return good[0];
  }

  // LRC: "[01:23.45] text" -> [{t: ms, text}]
  function parseLrc(s) {
    const out = [];
    for (const raw of String(s || '').split(/\r?\n/)) {
      const times = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      if (!times.length) continue;
      const text = raw.replace(/\[[^\]]*\]/g, '').trim();
      for (const m of times) out.push({ t: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000), text });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // Chỉ số dòng đang hát tại thời điểm ms (-1 nếu chưa tới dòng đầu)
  function findLine(lines, ms) {
    let lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].t <= ms) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  function fmtLikes(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' triệu like';
    return Math.round(n / 1e3) + 'K like';
  }

  function fmtTime(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  const api = { normalize, splitTitle, firstArtist, pickBest, parseLrc, findLine, fmtLikes, fmtTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Lib = api;
})(typeof self !== 'undefined' ? self : globalThis);
