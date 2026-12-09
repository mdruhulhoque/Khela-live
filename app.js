// Khela Live — public page + admin (same page).
// Public visitors only GET /api/board. Admin actions need a token from /api/admin/login.
let board = { categories: [], matches: [], links: [], channels: [] };
let activeTab = 'all'; // 'all' | 'livetv' | category id
let token = localStorage.getItem('kl_token') || '';
let currentChannelId = null;
let tvQuery = '';

// ---- Monetag Direct Links (income) ----
// Ruhul Hoque-র দুটো Monetag Direct Link — 2026-12-08 বসানো হয়েছে।
// দুটো লিংক পালা করে চলবে: উপরের Sponsor বক্সে একটা, Live TV-র নিচের
// বক্সে আরেকটা; চ্যানেলে চাপ দিলেও পালা করে একবার একটা, একবার আরেকটা খুলবে।
// নিয়ম: ব্রাউজার নিজে থেকে নতুন ট্যাব খুলতে দেয় না, তাই বিজ্ঞাপন শুধু
// চাপ দিলেই খুলবে। ২০-৩০ সেকেন্ড পরপর নিজে নিজে ট্যাব খুললে ব্রাউজার
// সেটা আটকে দেয়, আর Monetag অ্যাকাউন্টও বন্ধ হয়ে যেতে পারে।
const MONETAG_LINKS = [
  'https://uplcm.com/4/12449103',
  'https://uplcm.com/4/12449112',
];
let adIndex = 0;
function nextAdLink() {
  const link = MONETAG_LINKS[adIndex % MONETAG_LINKS.length];
  adIndex++;
  return link;
}
let lastAdAt = 0;
function maybeOpenAd() {
  if (!MONETAG_LINKS.length) return;
  const now = Date.now();
  if (now - lastAdAt < 30000) return; // ৩০ সেকেন্ডে একবারের বেশি নয়
  lastAdAt = now;
  window.open(nextAdLink(), '_blank', 'noopener');
}
function setupMonetagAds() {
  const boxes = document.querySelectorAll('[data-monetag]');
  if (!MONETAG_LINKS.length) {
    boxes.forEach(a => { a.style.display = 'none'; });
    return;
  }
  boxes.forEach((a, i) => {
    a.style.display = '';
    a.href = MONETAG_LINKS[i % MONETAG_LINKS.length];
  });
}
// YouTube official live -> embedded player. Direct video (.mp4/.m3u8) -> <video>.
// Any other official page -> tried in an iframe
// (most official sites block embedding).
// Channel logo: official favicon (via Google's favicon service) for the
// channel's official domain; if it fails to load, the initials show instead.
function channelLogo(c) {
  const w = String(c.name || '').replace(/\(.*?\)/g, '').trim().split(/\s+/);
  const mono = ((w[0] || '')[0] || '') + ((w[1] || '')[0] || '');
  const img = c.domain ? `<img src="https://www.google.com/s2/favicons?domain=${esc(c.domain)}&sz=128" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<span class="ch-logo-wrap">${img}${mono.toUpperCase()}</span>`;
}
function youtubeId(url) {
  // embed/live_stream is handled by youtubeLiveChannel, not here —
  // 'live_stream' itself is not a video id.
  if (/youtube\.com\/embed\/live_stream/.test(String(url || ''))) return null;
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?[^#]*v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}
// Permanent live stream for a whole channel (never expires when one
// broadcast ends, unlike a watch?v= link). YouTube's player for this is
// embed/live_stream?channel=UC... — it always plays that channel's
// current live broadcast. Accepted admin formats:
//   https://www.youtube.com/embed/live_stream?channel=UC...
//   https://www.youtube.com/channel/UC.../live
//   https://www.youtube.com/@handle/live  (only for the 3 main channels
//   below, whose UC ids were verified from their official YouTube pages)
function youtubeLiveChannel(url) {
  const s = String(url || '');
  let m = s.match(/youtube\.com\/embed\/live_stream\?[^#]*channel=(UC[A-Za-z0-9_-]{21,})/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{21,})\/live/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/@([A-Za-z0-9_.-]+)\/live/);
  if (m) {
    const known = {
      somoynews360: 'UCxHoBXkY88Tb8z1Ssj6CWsQ', // Somoy TV @somoynews360
      jamunatvbd: 'UCN6sm8iHiPd0cnoUardDAnw', // Jamuna TV @jamunatvbd
      ekattortelevision: 'UCtqvtAVmad5zywaziN6CbfA', // Ekattor TV @ekattortelevision
    };
    return known[m[1].toLowerCase()] || null;
  }
  return null;
}
function playableChannels() {
  return [...board.channels].sort((a, b) => a.sortOrder - b.sortOrder).filter(c => c.url);
}
function playChannel(id) {
  const c = board.channels.find(x => x.id === Number(id));
  if (!c || !c.url) return;
  currentChannelId = c.id;
  $('playerWrap').classList.remove('hidden');
  $('playerTitle').textContent = c.name;
  const liveCh = youtubeLiveChannel(c.url);
  const yt = youtubeId(c.url);
  if (liveCh) {
    $('playerBox').innerHTML = `<iframe src="https://www.youtube.com/embed/live_stream?channel=${liveCh}&autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    $('playerNote').textContent = 'অফিসিয়াল YouTube লাইভ চলছে।';
  } else if (yt) {
    $('playerBox').innerHTML = `<iframe src="https://www.youtube.com/embed/${yt}?autoplay=1&rel=0" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    $('playerNote').textContent = 'অফিসিয়াল YouTube লাইভ চলছে।';
  } else if (/\.(mp4|webm|m3u8)(\?|#|$)/i.test(c.url)) {
    $('playerBox').innerHTML = `<video src="${esc(c.url)}" controls autoplay playsinline></video>`;
    $('playerNote').textContent = 'অফিসিয়াল ভিডিও লিংক চলছে।';
  } else {
    $('playerBox').innerHTML = `<iframe src="${esc(c.url)}" sandbox="allow-scripts allow-same-origin allow-forms" referrerpolicy="no-referrer"></iframe>`;
    $('playerNote').textContent = 'অফিসিয়াল পেজ ভেতরে চলছে।';
  }
  document.querySelectorAll('.channel-tile').forEach(t => t.classList.toggle('active', Number(t.dataset.play) === c.id));
  $('playerWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function stepChannel(dir) {
  const list = playableChannels();
  if (!list.length) return;
  const i = list.findIndex(c => c.id === currentChannelId);
  const next = list[(i + dir + list.length) % list.length];
  playChannel(next.id);
}
function closePlayer() {
  currentChannelId = null;
  $('playerWrap').classList.add('hidden');
  $('playerBox').innerHTML = '';
}

const ICONS = {
  football: '⚽', cricket: '🏏', basketball: '🏀', motorsport: '🏁', boxing: '🥊',
};
const COUNTRY_BN = { bangladesh: 'বাংলাদেশ', india: 'ভারত', other: 'অন্যান্য দেশ' };
const KIND_BN = { news: 'খবর', sports: 'খেলাধুলা', general: 'সাধারণ' };
const STATUS_BN = { live: 'লাইভ', upcoming: 'আসন্ন', finished: 'শেষ' };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadBoard() {
  try {
    const r = await fetch('/api/board');
    board = await r.json();
    render();
  } catch (e) { $('liveList').innerHTML = '<div class="card">তথ্য আনা যাচ্ছে না। ইন্টারনেট দেখে রিফ্রেশ চাপুন।</div>'; }
}

function matchCard(m, admin) {
  const cat = board.categories.find(c => c.id === m.categoryId);
  const score = (m.score1 !== null && m.score1 !== undefined) || (m.score2 !== null && m.score2 !== undefined)
    ? `<div class="score">${esc(m.score1 ?? '')} - ${esc(m.score2 ?? '')}</div>` : '';
  const badge = `<span class="badge ${m.status}">${STATUS_BN[m.status] || m.status}</span>`;
  let adminBtns = '';
  if (admin) {
    adminBtns = `<div class="row">
      ${m.status === 'live' ? `<button class="btn small" data-inc1="${m.id}" type="button">+১ (দল ১)</button><button class="btn small" data-inc2="${m.id}" type="button">+১ (দল ২)</button>` : ''}
      <button class="btn small" data-finish="${m.id}" type="button">ম্যাচ শেষ</button>
      <button class="btn small danger" data-del-match="${m.id}" type="button">মুছুন</button></div>`;
  }
  return `<div class="card"><div class="row between"><span>${esc(cat ? cat.name : '')} ${m.league ? '• ' + esc(m.league) : ''}</span>${badge}</div>
    <div class="teams">${esc(m.team1)} বনাম ${esc(m.team2)}</div>${score}
    <div class="muted">${esc(m.detail || '')} ${m.venue ? '• ' + esc(m.venue) : ''} ${m.startTime ? '• ' + esc(m.startTime) : ''}</div>${adminBtns}</div>`;
}

function render() {
  // Tabs
  const tabs = [['all', 'সব খেলা'], ['livetv', '🔴 Live TV'], ...board.categories.map(c => [String(c.id), (ICONS[c.icon] || '🏅') + ' ' + c.name])];
  $('tabs').innerHTML = tabs.map(([v, label]) => `<button type="button" data-tab="${v}" class="${String(activeTab) === v ? 'active' : ''}">${esc(label)}</button>`).join('');
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { activeTab = b.dataset.tab === 'all' || b.dataset.tab === 'livetv' ? b.dataset.tab : Number(b.dataset.tab); render(); });

  const inTab = (m) => activeTab === 'all' || activeTab === 'livetv' ? true : m.categoryId === activeTab;
  const live = board.matches.filter(m => m.status === 'live' && inTab(m));
  const up = board.matches.filter(m => m.status === 'upcoming' && inTab(m));
  const fin = board.matches.filter(m => m.status === 'finished' && inTab(m));
  const empty = (t) => `<div class="card muted">${t}</div>`;
  $('liveList').innerHTML = live.length ? live.map(m => matchCard(m, !!token)).join('') : empty('এখন কোনো লাইভ ম্যাচ নেই।');
  $('upcomingList').innerHTML = up.length ? up.map(m => matchCard(m, !!token)).join('') : empty('কোনো আসন্ন ম্যাচ যোগ করা হয়নি।');
  $('resultList').innerHTML = fin.length ? fin.map(m => matchCard(m, !!token)).join('') : empty('কোনো ফলাফল এখনো নেই।');

  // Category tiles
  $('catGrid').innerHTML = board.categories.map(c => `<div class="tile" data-cat="${c.id}"><span class="ic">${ICONS[c.icon] || '🏅'}</span><b>${esc(c.name)}</b></div>`).join('');
  document.querySelectorAll('#catGrid .tile').forEach(t => t.onclick = () => { activeTab = Number(t.dataset.cat); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });

  // Links
  $('linkList').innerHTML = board.links.length ? board.links.map(l => `<div class="card"><a href="${esc(l.url)}" target="_blank" rel="noreferrer">${esc(l.title)}</a>${l.note ? `<div class="muted">${esc(l.note)}</div>` : ''}</div>`).join('') : empty('কোনো অফিসিয়াল লিংক এখনো যোগ হয়নি।');

  // Live TV — grid tiles like a TV app. Tap a tile to play its official link.
  const showTv = activeTab === 'all' || activeTab === 'livetv';
  $('tvSection').style.display = showTv ? '' : 'none';
  let tv = '';
  for (const country of ['bangladesh', 'india', 'other']) {
    const chans = board.channels.filter(c => c.country === country && (!tvQuery || c.name.toLowerCase().includes(tvQuery)));
    if (!chans.length) continue;
    tv += `<div class="channel-group"><h3>${COUNTRY_BN[country]}</h3>`;
    for (const kind of ['news', 'sports', 'general']) {
      const list = chans.filter(c => c.kind === kind);
      if (!list.length) continue;
      tv += `<div class="channel-kind">${KIND_BN[kind]} (${list.length})</div><div class="channel-grid">` + list.map(c => {
        const adminEdit = token ? ` <button class="btn small ghost" data-edit-channel="${c.id}" type="button">লিংক বসান</button>` : '';
        if (!c.url) return `<div class="channel-tile no-link" title="অফিসিয়াল লিংক এখনো যোগ হয়নি">${channelLogo(c)}${esc(c.name)}<span class="sub">লিংক নেই</span>${adminEdit}</div>`;
        return `<div class="channel-tile" data-play="${c.id}" title="চাপ দিলে চলবে">${channelLogo(c)}▶ ${esc(c.name)}<span class="sub">LIVE • চাপ দিন</span>${adminEdit}</div>`;
      }).join('') + '</div>';
    }
    tv += '</div>';
  }
  $('tvList').innerHTML = tv || empty(tvQuery ? 'এই নামে কোনো চ্যানেল পাওয়া যায়নি।' : 'কোনো চ্যানেল নেই।');
  document.querySelectorAll('[data-play]').forEach(t => t.onclick = (e) => { if (e.target.closest('[data-edit-channel]')) return; maybeOpenAd(); playChannel(t.dataset.play); });
  setupMonetagAds();

  renderAdminLists();
  $('adminBtn').textContent = token ? 'অ্যাডমিন চালু' : 'অ্যাডমিন';
}

function renderAdminLists() {
  if (!token) { $('adminMatches').innerHTML = ''; $('adminLinks').innerHTML = ''; $('adminChannels').innerHTML = ''; return; }
  $('adminMatches').innerHTML = board.matches.map(m => `<div class="admin-item"><span>${esc(m.team1)} বনাম ${esc(m.team2)}</span><button class="btn small danger" data-del-match="${m.id}" type="button">মুছুন</button></div>`).join('');
  $('adminLinks').innerHTML = board.links.map(l => `<div class="admin-item"><span>${esc(l.title)}</span><button class="btn small danger" data-del-link="${l.id}" type="button">মুছুন</button></div>`).join('');
  $('adminChannels').innerHTML = `<p class="muted small">মোট ${board.channels.length}টি চ্যানেল। কোনো চ্যানেল মুছতে নিচের তালিকায় তার নামের পাশের বোতাম চাপুন — Live TV তালিকায় “লিংক বসান” দিয়েও লিংক যোগ করা যায়।</p>` +
    board.channels.map(c => `<div class="admin-item"><span>${esc(c.name)} (${COUNTRY_BN[c.country]} • ${KIND_BN[c.kind]})</span><span><button class="btn small" data-edit-channel="${c.id}" type="button">লিংক বসান</button> <button class="btn small danger" data-del-channel="${c.id}" type="button">মুছুন</button></span></div>`).join('');
  document.querySelectorAll('[data-del-match]').forEach(b => b.onclick = () => api('DELETE', '/api/matches/' + b.dataset.delMatch));
  document.querySelectorAll('[data-del-link]').forEach(b => b.onclick = () => api('DELETE', '/api/links/' + b.dataset.delLink));
  document.querySelectorAll('[data-del-channel]').forEach(b => b.onclick = () => { if (confirm('এই চ্যানেলটি মুছে ফেলবেন?')) api('DELETE', '/api/channels/' + b.dataset.delChannel); });
  document.querySelectorAll('[data-inc1]').forEach(b => b.onclick = () => api('POST', '/api/matches/' + b.dataset.inc1 + '/increment', { side: 'team1' }));
  document.querySelectorAll('[data-inc2]').forEach(b => b.onclick = () => api('POST', '/api/matches/' + b.dataset.inc2 + '/increment', { side: 'team2' }));
  document.querySelectorAll('[data-finish]').forEach(b => b.onclick = () => api('PUT', '/api/matches/' + b.dataset.finish, { status: 'finished' }));
  document.querySelectorAll('[data-edit-channel]').forEach(b => b.onclick = () => {
    const url = prompt('চ্যানেলের অফিসিয়াল লিংক দিন (https:// দিয়ে শুরু, খালি রাখতে চাইলে ফাঁকা রাখুন):');
    if (url === null) return;
    api('PUT', '/api/channels/' + b.dataset.editChannel, { url: url.trim() || null });
  });
}

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { alert(d.error || 'কিছু একটা ভুল হয়েছে।'); if (r.status === 401) { token = ''; localStorage.removeItem('kl_token'); } return null; }
  await loadBoard();
  return d;
}

// Admin PIN flow
$('adminBtn').onclick = () => {
  if (token) { $('adminPanel').classList.remove('hidden'); return; }
  $('pinModal').classList.remove('hidden'); $('pinError').textContent = ''; $('pinInput').value = ''; $('pinInput').focus();
};
$('pinCancel').onclick = () => $('pinModal').classList.add('hidden');
$('pinSubmit').onclick = async () => {
  const pin = $('pinInput').value.trim();
  const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { $('pinError').textContent = d.error || 'ভুল পিন।'; return; }
  token = d.token; localStorage.setItem('kl_token', token);
  $('pinModal').classList.add('hidden'); $('adminPanel').classList.remove('hidden');
  // fill category select
  $('mCat').innerHTML = board.categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  render();
};
$('adminClose').onclick = () => $('adminPanel').classList.add('hidden');
$('refreshBtn').onclick = loadBoard;

// Forms
$('matchForm').onsubmit = async (e) => {
  e.preventDefault();
  const d = await api('POST', '/api/matches', {
    categoryId: Number($('mCat').value), team1: $('mTeam1').value.trim(), team2: $('mTeam2').value.trim(),
    score1: $('mScore1').value.trim(), score2: $('mScore2').value.trim(), status: $('mStatus').value,
    detail: $('mDetail').value.trim(), league: $('mLeague').value.trim(), venue: $('mVenue').value.trim(), startTime: $('mTime').value.trim(),
  });
  if (d) e.target.reset();
};
$('linkForm').onsubmit = async (e) => {
  e.preventDefault();
  const d = await api('POST', '/api/links', { title: $('lTitle').value.trim(), url: $('lUrl').value.trim(), note: $('lNote').value.trim() });
  if (d) e.target.reset();
};
$('channelForm').onsubmit = async (e) => {
  e.preventDefault();
  const d = await api('POST', '/api/channels', { name: $('cName').value.trim(), country: $('cCountry').value, kind: $('cKind').value, url: $('cUrl').value.trim() || null });
  if (d) e.target.reset();
};

$('playerClose').onclick = closePlayer;
$('prevCh').onclick = () => stepChannel(-1);
$('nextCh').onclick = () => stepChannel(1);
// “বড় করুন” — প্লেয়ারটাকে আসল ফুল স্ক্রিন করবে (আবার চাপলে ছোট হবে)।
// ফোনে পুরো প্লেয়ার (টাইটেল + বোতাম সহ) ফুল স্ক্রিন হয়, যাতে ভিডিওটা
// স্ক্রিন ভরে যায়। আগের কোডে শুধু ভেতরের বক্সটা ফুল স্ক্রিন হতো বলে
// 16:9 আটকে থাকত আর বড় দেখাত না — সেইজন্যই চাপ দিলেও বড় হতো না।
function toggleFullscreen() {
  const wrap = $('playerWrap');
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    return;
  }
  const req = wrap.requestFullscreen || wrap.webkitRequestFullscreen || wrap.mozRequestFullScreen || wrap.msRequestFullscreen;
  if (req) {
    const p = req.call(wrap);
    if (p && p.catch) p.catch(() => fullscreenMediaFallback());
  } else fullscreenMediaFallback();
}
// ফোন/ব্রাউজার div ফুল স্ক্রিন না দিলে: YouTube iframe বা <video> নিজেই ফুল স্ক্রিন হবে।
function fullscreenMediaFallback() {
  const media = $('playerBox').querySelector('iframe, video');
  if (!media) return;
  if (media.tagName === 'VIDEO' && media.webkitEnterFullscreen) { media.webkitEnterFullscreen(); return; }
  const req = media.requestFullscreen || media.webkitRequestFullscreen;
  if (req) { const p = req.call(media); if (p && p.catch) p.catch(() => {}); }
}
$('playerFull').onclick = toggleFullscreen;
document.addEventListener('fullscreenchange', () => {
  $('playerFull').textContent = document.fullscreenElement ? '⛶ ছোট করুন' : '⛶ বড় করুন';
});
document.addEventListener('webkitfullscreenchange', () => {
  $('playerFull').textContent = document.webkitFullscreenElement ? '⛶ ছোট করুন' : '⛶ বড় করুন';
});
$('tvSearch').addEventListener('input', (e) => { tvQuery = e.target.value.trim().toLowerCase(); render(); });

loadBoard();
setInterval(loadBoard, 30000);
