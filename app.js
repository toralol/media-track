(() => {
  'use strict';

  const STORAGE_KEY = 'media-track.v1';
  const TOKEN_KEY = 'media-track.github-token';
  const PENDING_KEY = 'media-track.pending';
  const BASE_KEY = 'media-track.base';
  const VIEW_KEY = 'media-track.view';
  const SORT_KEY = 'media-track.sort';
  const COLLAPSED_KEY = 'media-track.collapsed';
  const REPO = 'toralol/media-track';
  const CONTENTS_URL = 'https://api.github.com/repos/' + REPO + '/contents/data.json';
  const RAW_URL = 'https://raw.githubusercontent.com/' + REPO + '/main/data.json';
  const PAGES_URL = 'https://toralol.github.io/media-track/data.json';
  const STATUSES = ['to-watch', 'in-progress', 'finished'];
  const MARKS = { 'to-watch': '[ ]', 'in-progress': '[~]', finished: '[x]' };
  const LABELS = { 'to-watch': 'watch', 'in-progress': 'progress', finished: 'done' };

  const TABS = [
    { id: 'movie', label: 'MOVIES', noun: 'movies', source: 'WIKIPEDIA', search: searchMovies },
    { id: 'tv', label: 'TV', noun: 'series', source: 'TVMAZE', search: searchTV },
    { id: 'anime', label: 'ANIME', noun: 'anime', source: 'ANILIST', search: searchAnime },
    { id: 'game', label: 'GAMES', noun: 'games', source: 'WIKIPEDIA', search: searchGames }
  ];

  const $ = (sel) => document.querySelector(sel);
  const els = {
    nav: $('#nav'),
    overview: $('#overview'),
    list: $('#list'),
    empty: $('#empty'),
    listTitle: $('#listTitle'),
    search: $('#search'),
    sourceLabel: $('#sourceLabel'),
    results: $('#results'),
    statusLeft: $('#statusLeft'),
    clock: $('#clock'),
    exportBtn: $('#exportBtn'),
    importBtn: $('#importBtn'),
    importInput: $('#importInput'),
    clearBtn: $('#clearBtn'),
    viewToggle: $('#viewToggle'),
    sortToggle: $('#sortToggle'),
    listWrap: $('.list-wrap'),
    token: $('#token'),
    saveToken: $('#saveToken'),
    syncNow: $('#syncNow'),
    syncState: $('#syncState'),
    syncHint: $('#syncHint'),
    info: $('#info'),
    infoClose: $('#infoClose'),
    infoPoster: $('#infoPoster'),
    infoTitle: $('#infoTitle'),
    infoMeta: $('#infoMeta'),
    infoDesc: $('#infoDesc'),
    infoLink: $('#infoLink'),
    infoExtra: $('#infoExtra'),
    infoCredits: $('#infoCredits'),
    infoScores: $('#infoScores'),
    help: $('#help'),
    helpBtn: $('#helpBtn'),
    closeHelp: $('#closeHelp')
  };

  let state = load();
  let selected = 0;
  let results = [];
  let resultIndex = 0;
  let searchTimer = null;
  let flashTimer = null;
  let abort = null;
  let seq = 0;

  let token = localStorage.getItem(TOKEN_KEY) || '';
  let dirty = localStorage.getItem(PENDING_KEY) === '1';
  let pushing = false;
  let syncError = '';
  let lastSynced = 0;
  let pushTimer = null;
  let revision = 0;
  let baseItems = loadBase();
  let view = localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';

  function loadSort() {
    try {
      const s = JSON.parse(localStorage.getItem(SORT_KEY));
      if (s && ['added', 'title', 'score', 'year'].includes(s.field)) {
        return { field: s.field, dir: s.dir === 'asc' ? 'asc' : 'desc' };
      }
    } catch (_) {}
    return { field: 'added', dir: 'desc' };
  }
  let sort = loadSort();
  let collapsed = {};
  try { collapsed = JSON.parse(localStorage.getItem(COLLAPSED_KEY)) || {}; } catch (_) {}

  /* ---------- persistence ---------- */

  function blank() {
    return { active: 'movie', items: { movie: [], tv: [], anime: [], game: [] } };
  }

  function clampScore(n) {
    return Math.max(0, Math.min(10, Number(n) || 0));
  }

  function recomputeScore(item) {
    const parts = [item.scores.nao, item.scores.roxy].map(Number).filter((n) => n > 0);
    const auto = parts.length
      ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 10) / 10
      : 0;
    item.score = Number(item.manualScore) > 0 ? Number(item.manualScore) : auto;
  }

  function cleanPosters(list, fallback) {
    const out = Array.isArray(list)
      ? list.filter((x) => x && x.url).map((x) => ({ label: String(x.label || 'POSTER'), url: String(x.url) }))
      : [];
    if (!out.length && fallback) out.push({ label: 'POSTER', url: String(fallback) });
    return out;
  }

  function cleanCredits(list) {
    return Array.isArray(list)
      ? list.filter((x) => x && x.name).map((x) => ({ name: String(x.name), role: String(x.role || '') }))
      : [];
  }

  function cleanItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim();
    if (!title) return null;
    const legacy = raw.manualScore === undefined && raw.scores === undefined;
    const item = {
      id: String(raw.id || ('manual:' + Date.now() + Math.random())),
      title,
      year: String(raw.year || ''),
      poster: String(raw.poster || ''),
      posters: cleanPosters(raw.posters, String(raw.poster || '')),
      postersLoaded: !!raw.postersLoaded,
      source: String(raw.source || 'MANUAL'),
      url: String(raw.url || ''),
      description: String(raw.description || ''),
      dealId: String(raw.dealId || ''),
      score: clampScore(raw.score),
      manualScore: clampScore(legacy ? raw.score : raw.manualScore),
      scores: {
        nao: clampScore(raw.scores && raw.scores.nao),
        roxy: clampScore(raw.scores && raw.scores.roxy)
      },
      comments: {
        nao: String(raw.comments && raw.comments.nao || ''),
        roxy: String(raw.comments && raw.comments.roxy || '')
      },
      player: ['roxy', 'nao', 'together'].includes(raw.player) ? raw.player : '',
      concurrent: !!raw.concurrent,
      cast: cleanCredits(raw.cast),
      staff: cleanCredits(raw.staff),
      status: STATUSES.includes(raw.status) ? raw.status : 'to-watch',
      addedAt: Number(raw.addedAt) || Date.now()
    };
    if (item.posters.some((p) => ['XL', 'L', 'M'].includes(p.label))) {
      const hq = String(item.poster).replace('/cover/small/', '/cover/large/').replace('/cover/medium/', '/cover/large/');
      item.poster = hq;
      item.posters = [{ label: item.source === 'ANILIST' ? 'ANILIST' : 'POSTER', url: hq }];
    }
    recomputeScore(item);
    return item;
  }

  function load() {
    const base = blank();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      if (TABS.some((t) => t.id === parsed.active)) base.active = parsed.active;
      TABS.forEach((t) => {
        if (Array.isArray(parsed.items && parsed.items[t.id])) {
          base.items[t.id] = parsed.items[t.id].map(cleanItem).filter(Boolean);
        }
      });
    } catch (_) {
      /* corrupt or unavailable storage: start fresh */
    }
    return base;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      flash('warning: local storage unavailable');
    }
  }

  function emptyItems() {
    return { movie: [], tv: [], anime: [], game: [] };
  }

  function snapshot(items) {
    return JSON.parse(JSON.stringify(items));
  }

  function loadBase() {
    try {
      const raw = localStorage.getItem(BASE_KEY);
      if (raw) return normalizeItems(JSON.parse(raw));
    } catch (_) {
      /* fall through */
    }
    return snapshot(state.items);
  }

  function saveBase() {
    try { localStorage.setItem(BASE_KEY, JSON.stringify(baseItems)); } catch (_) {}
  }

  /* ---------- shared file sync ---------- */

  function persist() {
    revision++;
    save();
    dirty = true;
    try { localStorage.setItem(PENDING_KEY, '1'); } catch (_) {}
    updateSyncUI();
    if (token) {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushShared, 900);
    }
  }

  function apiHeaders() {
    return {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'media-track'
    };
  }

  function b64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  function itemsPayload() {
    return JSON.stringify({ version: 3, items: state.items }, null, 2);
  }

  function normalizeItems(raw) {
    const out = { movie: [], tv: [], anime: [], game: [] };
    if (!raw || typeof raw !== 'object') return out;
    const src = raw.items && typeof raw.items === 'object' ? raw.items : raw;
    TABS.forEach((t) => {
      if (Array.isArray(src[t.id])) out[t.id] = src[t.id].map(cleanItem).filter(Boolean);
    });
    return out;
  }

  async function fetchShared() {
    let lastError = null;
    for (const base of [PAGES_URL, RAW_URL]) {
      try {
        const res = await fetch(base + '?cb=' + Date.now(), { cache: 'no-store' });
        if (!res.ok) { lastError = new Error('HTTP ' + res.status); continue; }
        return normalizeItems(await res.json());
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('shared file unavailable');
  }

  function decodeB64(str) {
    const bin = atob(String(str || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async function readSharedContent() {
    const res = await fetch(CONTENTS_URL + '?cb=' + Date.now(), { headers: apiHeaders() });
    if (res.status === 404) return { sha: null, remote: emptyItems() };
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    let remote = emptyItems();
    try { remote = normalizeItems(JSON.parse(decodeB64(json.content))); } catch (_) {}
    return { sha: json.sha, remote };
  }

  function writeSharedContent(items, sha) {
    const body = {
      message: 'Sync media list from web',
      content: b64(JSON.stringify({ version: 3, items }, null, 2)),
      branch: 'main'
    };
    if (sha) body.sha = sha;
    return fetch(CONTENTS_URL, { method: 'PUT', headers: apiHeaders(), body: JSON.stringify(body) });
  }

  // Three-way merge: keep the remote version, then replay our changes since
  // the last synced snapshot on top of it. Concurrent edits from other tabs
  // survive, and same-item edits resolve to the most recent writer.
  function mergeItems(local, remote, base) {
    const out = {};
    TABS.forEach((t) => {
      const l = local[t.id] || [];
      const r = remote[t.id] || [];
      const b = base[t.id] || [];
      const baseMap = new Map(b.map((x) => [x.id, x]));
      const localMap = new Map(l.map((x) => [x.id, x]));
      const merged = new Map(r.map((x) => [x.id, x]));

      baseMap.forEach((_, id) => { if (!localMap.has(id)) merged.delete(id); });
      localMap.forEach((item, id) => {
        const old = baseMap.get(id);
        if (!old || JSON.stringify(item) !== JSON.stringify(old)) merged.set(id, item);
      });

      const seen = new Set();
      const ordered = [];
      l.forEach((x) => {
        if (merged.has(x.id)) { ordered.push(merged.get(x.id)); seen.add(x.id); }
      });
      r.forEach((x) => {
        if (merged.has(x.id) && !seen.has(x.id)) { ordered.push(merged.get(x.id)); seen.add(x.id); }
      });
      out[t.id] = ordered;
    });
    return out;
  }

  async function fetchSharedForPoll() {
    if (token) {
      try { return (await readSharedContent()).remote; } catch (_) {}
    }
    return fetchShared();
  }

  function applyShared(items) {
    if (JSON.stringify(items) !== JSON.stringify(state.items)) {
      const next = blank();
      next.active = state.active;
      next.items = items;
      state = next;
      const n = currentItems().length;
      if (selected >= n) selected = Math.max(0, n - 1);
      save();
      render();
    }
    baseItems = snapshot(items);
    saveBase();
    lastSynced = Date.now();
    syncError = '';
    updateSyncUI();
  }

  async function pushShared() {
    if (!token || pushing) return;
    pushing = true;
    pushTimer = null;
    const startRev = revision;
    updateSyncUI();
    try {
      let merged = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { sha, remote } = await readSharedContent();
        merged = mergeItems(state.items, remote, baseItems);
        state.items = merged;
        save();
        render();

        const put = await writeSharedContent(merged, sha);
        if (put.ok) {
          baseItems = snapshot(merged);
          saveBase();
          if (revision === startRev) {
            dirty = false;
            try { localStorage.setItem(PENDING_KEY, '0'); } catch (_) {}
          }
          lastSynced = Date.now();
          syncError = '';
          return;
        }
        if (put.status !== 409) throw new Error('HTTP ' + put.status);
        // Someone else committed between our read and write: re-read, re-merge, retry.
      }
      throw new Error('conflict — retry with [ sync now ]');
    } catch (err) {
      syncError = err && err.message || 'sync failed';
    } finally {
      pushing = false;
      updateSyncUI();
      if (dirty && token) {
        clearTimeout(pushTimer);
        pushTimer = setTimeout(pushShared, 1500);
      }
    }
  }

  async function pollShared() {
    if (pushing || dirty || pushTimer) return;
    const startRev = revision;
    try {
      const remote = await fetchSharedForPoll();
      if (revision !== startRev || dirty || pushing) return;
      applyShared(remote);
    } catch (_) {
      /* offline or shared file unavailable — keep the cached copy */
    }
  }

  function updateSyncUI() {
    let text;
    if (!token) text = 'LOCAL ONLY';
    else if (pushing) text = 'SYNCING...';
    else if (dirty) text = 'UNSAVED';
    else if (syncError) text = 'SYNC ERROR';
    else text = 'SYNCED' + (lastSynced ? ' ' + new Date(lastSynced).toTimeString().slice(0, 5) : '');
    els.syncState.textContent = text;
    els.syncState.classList.toggle('error', !!syncError && !dirty && !pushing);
    els.syncHint.textContent = !token
      ? 'Add a token with write access to data.json to share edits.'
      : (syncError ? syncError + ' — retry with [ sync now ].' : 'Shared file: data.json on main.');
    els.token.placeholder = token ? 'token saved' : 'github token';
  }

  async function saveToken() {
    const t = els.token.value.trim();
    if (!t) {
      token = '';
      try { localStorage.removeItem(TOKEN_KEY); } catch (_) {}
      els.token.value = '';
      updateSyncUI();
      flash('sync token removed');
      return;
    }
    token = t;
    try { localStorage.setItem(TOKEN_KEY, t); } catch (_) {}
    els.token.value = '';
    syncError = '';
    if (!dirty) {
      const rev = revision;
      try {
        const remote = await fetchSharedForPoll();
        if (revision === rev && !dirty) applyShared(remote);
      } catch (_) {}
    }
    persist();
    flash('token saved — syncing');
  }

  /* ---------- helpers ---------- */

  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);

  const tabById = (id) => TABS.find((t) => t.id === id);
  const currentItems = () => state.items[state.active];

  function plainText(html) {
    if (!html) return '';
    const div = document.createElement('div');
    div.innerHTML = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
    return (div.textContent || '').replace(/\s*\n\s*/g, '\n').replace(/[ \t]+/g, ' ').trim();
  }

  function countStatus(items) {
    const counts = { 'to-watch': 0, 'in-progress': 0, finished: 0 };
    items.forEach((it) => { counts[it.status]++; });
    return counts;
  }

  function saveCollapsed() {
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed)); } catch (_) {}
  }

  function groupIdFor(item, tabId) {
    if (tabId === 'game' && item.concurrent) return 'concurrent';
    return item.status;
  }

  function groupEntries(entries, tabId) {
    const groups = [];
    if (tabId === 'game') {
      const live = entries.filter((e) => e.item.concurrent);
      if (live.length) groups.push({ id: 'concurrent', label: 'CONCURRENT', entries: live });
    }
    const rest = tabId === 'game' ? entries.filter((e) => !e.item.concurrent) : entries;
    [['to-watch', 'TO-WATCH'], ['in-progress', 'WATCHING'], ['finished', 'DONE']].forEach(([status, label]) => {
      const inGroup = rest.filter((e) => e.item.status === status);
      if (inGroup.length) groups.push({ id: status, label, entries: inGroup });
    });
    return groups;
  }

  function sortedEntries() {
    const entries = currentItems().map((item, i) => ({ item, i }));
    const value = (e) => {
      if (sort.field === 'title') return String(e.item.title).toLowerCase();
      if (sort.field === 'score') return Number(e.item.score) || 0;
      if (sort.field === 'year') return String(e.item.year || '');
      return Number(e.item.addedAt) || 0;
    };
    const numeric = sort.field === 'score' || sort.field === 'added';
    entries.sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      let cmp = numeric ? av - bv : (av < bv ? -1 : av > bv ? 1 : 0);
      if (sort.dir === 'desc') cmp = -cmp;
      return cmp || a.i - b.i;
    });
    return entries;
  }

  function changeScore(i, delta) {
    const item = currentItems()[i];
    if (!item) return;
    const current = Number(item.manualScore) || 0;
    const next = delta === 'clear' ? 0 : clampScore(current + delta);
    if (next === current) return;
    item.manualScore = next;
    recomputeScore(item);
    persist();
    render();
  }

  function cycleSort(reverse) {
    if (reverse) {
      sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
    } else {
      const fields = ['added', 'title', 'score', 'year'];
      sort.field = fields[(fields.indexOf(sort.field) + 1) % fields.length];
    }
    try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch (_) {}
    render();
  }

  function posterUrl(url) {
    if (!url) return '';
    return String(url).replace(/^http:\/\//, 'https://');
  }

  function flash(msg) {
    clearTimeout(flashTimer);
    els.statusLeft.textContent = msg;
    flashTimer = setTimeout(render, 1800);
  }

  /* ---------- rendering ---------- */

  function render() {
    clearTimeout(flashTimer);
    const items = currentItems();

    TABS.forEach((t) => {
      const btn = els.nav.querySelector(`[data-tab="${t.id}"]`);
      const active = t.id === state.active;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'true' : 'false');
      btn.querySelector('.count').textContent = pad(state.items[t.id].length);
    });

    const totals = { 'to-watch': 0, 'in-progress': 0, finished: 0 };
    let all = 0;
    TABS.forEach((t) => state.items[t.id].forEach((it) => {
      totals[it.status]++;
      all++;
    }));

    els.overview.innerHTML = `
      <div class="ov-row"><span class="ov-label">entries</span><span class="ov-value">${pad(all)}</span></div>
      <div class="ov-rule"></div>
      <div class="ov-row"><span class="ov-label">[ ] to-watch</span><span class="ov-value">${pad(totals['to-watch'])}</span></div>
      <div class="ov-row"><span class="ov-label">[~] progress</span><span class="ov-value">${pad(totals['in-progress'])}</span></div>
      <div class="ov-row"><span class="ov-label">[x] finished</span><span class="ov-value">${pad(totals.finished)}</span></div>
      <div class="ov-rule"></div>
      ${TABS.map((t) => `<div class="ov-row"><span class="ov-label">${t.label}</span><span class="ov-value">${pad(state.items[t.id].length)}</span></div>`).join('')}
    `;

    const tab = tabById(state.active);
    els.listTitle.textContent = tab.label;
    els.search.placeholder = 'search ' + tab.noun + '...';
    els.sourceLabel.textContent = tab.source;
    els.list.classList.toggle('grid', view === 'grid');
    els.listWrap.classList.toggle('grid-view', view === 'grid');
    els.viewToggle.textContent = view === 'grid' ? '[ list ]' : '[ grid ]';
    els.sortToggle.textContent = `[ sort: ${sort.field} ${sort.dir === 'asc' ? '↑' : '↓'} ]`;

    if (selected >= items.length) selected = Math.max(0, items.length - 1);

    if (!items.length) {
      els.list.innerHTML = '';
      els.empty.hidden = false;
    } else {
      els.empty.hidden = true;
      const renderItem = view === 'grid' ? cardHtml : rowHtml;
      const groups = groupEntries(sortedEntries(), state.active);
      els.list.innerHTML = groups.map((g) => {
        const key = state.active + ':' + g.id;
        const isCollapsed = !!collapsed[key];
        return `<button class="group-head" data-group="${g.id}" type="button" aria-expanded="${!isCollapsed}"><span class="caret">${isCollapsed ? '+' : '−'}</span><span>${g.label} (${g.entries.length})</span></button>`
          + (isCollapsed ? '' : g.entries.map((e) => renderItem(e.item, e.i)).join(''));
      }).join('');
    }

    const counts = countStatus(items);
    els.statusLeft.textContent = `${tab.label}  ${pad(items.length)} total  ┬╖  ${pad(counts['to-watch'])} ${LABELS['to-watch']}  ┬╖  ${pad(counts['in-progress'])} ${LABELS['in-progress']}  ┬╖  ${pad(counts.finished)} ${LABELS.finished}`;
  }

  function gameTag(item) {
    const bits = [];
    if (item.player) bits.push(item.player.toUpperCase());
    if (item.concurrent) bits.push('LIVE');
    return bits.join(' · ') || '—';
  }

  function scoreHtml(item) {
    const s = Number(item.score) || 0;
    const kind = Number(item.manualScore) > 0 ? 'manual' : 'average';
    return `<button class="score${s ? ' has-score' : ''}" data-act="score" type="button" title="${kind} score ${s}/10 — click to raise, shift-click to lower, 0 to clear" aria-label="Score ${s} out of 10">${s ? String(s) : '--'}</button>`;
  }

  function rowHtml(item, i) {
    const poster = posterUrl(item.poster);
    return `<div class="row status-${item.status}${i === selected ? ' selected' : ''}" data-index="${i}" role="listitem">
      <span class="poster">${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : '<span>&middot;</span>'}</span>
      <button class="mark status-${item.status}" data-act="status" type="button" title="Cycle status" aria-label="Status: ${item.status}">${MARKS[item.status]}</button>
      <span class="title" title="${esc(item.title)}">${esc(item.title)}</span>
      <span class="meta">${esc(item.year)}</span>
      ${scoreHtml(item)}
      ${state.active === 'game'
        ? `<button class="src src-btn" data-act="concurrent" type="button" title="Toggle concurrent section" aria-label="Toggle concurrent for ${esc(item.title)}">${esc(gameTag(item))}</button>`
        : `<span class="src">${esc(item.source)}</span>`}
      <button class="del" data-act="delete" type="button" title="Remove" aria-label="Remove ${esc(item.title)}">x</button>
    </div>`;
  }

  function cardHtml(item, i) {
    const poster = posterUrl(item.poster);
    const meta = [item.year, item.source].filter(Boolean).join(' ┬╖ ');
    return `<div class="card status-${item.status}${i === selected ? ' selected' : ''}" data-index="${i}" role="listitem">
      <span class="card-poster">${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : '<span>&middot;</span>'}</span>
      <span class="card-title" title="${esc(item.title)}">${esc(item.title)}</span>
      <span class="card-meta">${esc(meta)}</span>
      <span class="card-actions">
        <button class="mark status-${item.status}" data-act="status" type="button" title="Cycle status" aria-label="Status: ${item.status}">${MARKS[item.status]}</button>
        ${scoreHtml(item)}
        ${state.active === 'game'
          ? `<button class="src src-btn" data-act="concurrent" type="button" title="Toggle concurrent section" aria-label="Toggle concurrent for ${esc(item.title)}">${esc(gameTag(item))}</button>`
          : ''}
        <button class="del" data-act="delete" type="button" title="Remove" aria-label="Remove ${esc(item.title)}">x</button>
      </span>
    </div>`;
  }

  /* ---------- list actions ---------- */

  function moveSel(delta) {
    const entries = sortedEntries();
    if (!entries.length) return;
    let pos = entries.findIndex((e) => e.i === selected);
    if (pos < 0) pos = 0;
    const nextPos = Math.min(entries.length - 1, Math.max(0, pos + delta));
    const nextIndex = entries[nextPos].i;
    if (nextIndex === selected) return;
    const key = state.active + ':' + groupIdFor(entries[nextPos].item, state.active);
    if (collapsed[key]) { collapsed[key] = false; saveCollapsed(); render(); }
    const old = els.list.querySelector(`[data-index="${selected}"]`);
    if (old) old.classList.remove('selected');
    selected = nextIndex;
    const row = els.list.querySelector(`[data-index="${selected}"]`);
    if (row) {
      row.classList.add('selected');
      row.scrollIntoView({ block: 'nearest' });
    }
  }

  function setStatus(i, statusIndex) {
    const item = currentItems()[i];
    if (!item) return;
    item.status = STATUSES[statusIndex];
    persist();
    render();
  }

  function cycleStatus(i) {
    const item = currentItems()[i];
    if (!item) return;
    item.status = STATUSES[(STATUSES.indexOf(item.status) + 1) % STATUSES.length];
    persist();
    render();
  }

  function removeItem(i) {
    if (i == null) return;
    currentItems().splice(i, 1);
    persist();
    render();
  }

  function switchTab(delta) {
    const idx = TABS.findIndex((t) => t.id === state.active);
    state.active = TABS[(idx + delta + TABS.length) % TABS.length].id;
    selected = 0;
    seq++;
    if (abort) abort.abort();
    els.search.value = '';
    closeResults();
    save();
    render();
  }

  /* ---------- search ---------- */

  function renderResults(note, isError) {
    els.results.hidden = false;
    let html = '';
    if (note) html += `<div class="rnote${isError ? ' error' : ''}">${esc(note)}</div>`;
    if (!results.length && !note) html += '<div class="rnote">no matches</div>';

    results.forEach((r, i) => {
      const sel = i === resultIndex ? ' selected' : '';
      if (i === 0) {
        const poster = posterUrl(r.poster);
        const meta = [r.year, r.source].filter(Boolean).join(' ┬╖ ');
        html += `<div class="result featured${sel}" data-i="0">
          <span class="featured-poster">${poster ? `<img src="${esc(poster)}" alt="">` : '<span>&middot;</span>'}</span>
          <span class="featured-info">
            <span class="featured-title" title="${esc(r.title)}">${esc(r.title)}</span>
            <span class="featured-meta">${esc(meta)}</span>
            <span class="featured-desc">${esc(r.description || 'No description available.')}</span>
          </span>
          <span class="radd">+</span>
        </div>`;
        return;
      }
      html += `<div class="result${sel}" data-i="${i}">
        <span class="rnum">${pad(i + 1)}</span>
        <span class="rtitle" title="${esc(r.title)}">${esc(r.title)}</span>
        <span class="ryear">${esc(r.year)}</span>
        <span class="rsrc">${esc(r.source)}</span>
        <span class="radd">+</span>
      </div>`;
    });

    const q = els.search.value.trim();
    html += `<div class="result manual${resultIndex === results.length ? ' selected' : ''}" data-i="manual">
      <span class="rnum">+</span>
      <span class="rtitle">add "${esc(q)}" manually</span>
      <span class="ryear"></span>
      <span class="rsrc">MANUAL</span>
      <span class="radd">+</span>
    </div>`;
    els.results.innerHTML = html;
  }

  function moveResult(delta) {
    const total = results.length + 1; // +1 for the manual option
    resultIndex = (resultIndex + delta + total) % total;
    renderResults();
  }

  function closeResults() {
    els.results.hidden = true;
    els.results.innerHTML = '';
    results = [];
    resultIndex = 0;
  }

  async function enrichResult(item) {
    if (!item || item.description) return;
    if (item.source === 'CHEAPSHARK' && item.dealId) {
      try {
        const res = await fetch('https://www.cheapshark.com/api/1.0/deals?id=' + item.dealId);
        if (!res.ok) return;
        const g = (await res.json()).gameInfo || {};
        const bits = [
          g.publisher && g.publisher !== 'N/A' ? 'by ' + g.publisher : '',
          g.releaseDate ? 'released ' + new Date(g.releaseDate * 1000).getUTCFullYear() : '',
          g.steamRatingText && g.steamRatingText !== 'N/A' ? g.steamRatingText + ' (' + g.steamRatingPercent + '%)' : ''
        ].filter(Boolean);
        item.description = bits.join(' ┬╖ ');
      } catch (_) {
        /* description is optional */
      }
    }
  }

  async function runSearch(q) {
    if (abort) abort.abort();
    const controller = new AbortController();
    abort = controller;
    const mySeq = ++seq;
    try {
      const found = await tabById(state.active).search(q, controller.signal);
      if (mySeq !== seq) return;
      results = found;
      resultIndex = 0;
      renderResults();
      if (found.length) {
        enrichResult(found[0]).then(() => {
          if (mySeq === seq && results[0] === found[0]) renderResults();
        });
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (mySeq !== seq) return;
      results = [];
      resultIndex = 0;
      renderResults('search unavailable — add manually instead', true);
    }
  }

  function addResult(i) {
    const q = els.search.value.trim();
    if (!q) return;
    const found = i !== 'manual' ? results[i] : null;
    const item = found ? Object.assign({}, found) : {
      id: 'manual:' + Date.now() + Math.random(),
      title: q, year: '', poster: '', source: 'MANUAL', url: ''
    };
    item.poster = posterUrl(item.poster);
    item.status = 'to-watch';
    item.addedAt = Date.now();
    const saved = cleanItem(item);
    currentItems().unshift(saved);
    selected = 0;
    els.search.value = '';
    els.search.blur();
    seq++;
    if (abort) abort.abort();
    closeResults();
    persist();
    render();
    flash('added: ' + item.title);
  }

  /* ---------- public API search functions (keyless) ---------- */

  async function fetchJson(url, signal) {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function applyWikidataYears(found, signal) {
    const ids = found.map((f) => f.qid).filter(Boolean);
    if (ids.length && !(signal && signal.aborted)) {
      try {
        const wd = await fetchJson('https://www.wikidata.org/w/api.php?action=wbgetentities&ids='
          + encodeURIComponent(ids.join('|')) + '&props=claims&format=json&origin=*', signal);
        const years = {};
        Object.values(wd.entities || {}).forEach((e) => {
          const claim = e.claims && e.claims.P577 && e.claims.P577[0];
          const time = claim && claim.mainsnak && claim.mainsnak.datavalue
            && claim.mainsnak.datavalue.value && claim.mainsnak.datavalue.value.time;
          if (time) {
            const m = String(time).match(/^\+((?:19|20)\d{2})/);
            if (m) years[e.id] = m[1];
          }
        });
        found.forEach((f) => { if (years[f.qid]) f.year = years[f.qid]; });
      } catch (_) {
        /* fall back to title / intro year */
      }
    }
    found.forEach((f) => { delete f.qid; });
    return found;
  }

  async function searchMovies(q, signal) {
    const term = /\b(film|movie)\b/i.test(q) ? q : q + ' film';
    const url = 'https://en.wikipedia.org/w/api.php?action=query&generator=search'
      + '&gsrsearch=' + encodeURIComponent(term)
      + '&gsrnamespace=0&gsrlimit=10&prop=pageprops%7Cpageimages%7Ccategories%7Cextracts&piprop=thumbnail'
      + '&pithumbsize=300&pilicense=any&cllimit=max&exintro=1&explaintext=1&exsentences=2'
      + '&format=json&origin=*';
    const data = await fetchJson(url, signal);
    const skip = /\(soundtrack\)|\(novel\)|\(album\)|\(video game\)|\(series\)|filmography|^list of/i;
    const stop = new Set(['the', 'of', 'and', 'a', 'an', 'in', 'on', 'film', 'movie']);
    const tokens = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/).filter((t) => t.length > 1 && !stop.has(t));
    const needed = Math.max(1, Math.ceil(tokens.length * 0.6));
    const pages = Object.values(data.query && data.query.pages || {})
      .sort((a, b) => (a.index || 0) - (b.index || 0))
      .filter((p) => {
        if (skip.test(p.title)) return false;
        const isFilm = (p.categories || []).some((c) => / films$/i.test(c.title));
        if (!isFilm) return false;
        const title = p.title.toLowerCase();
        return tokens.filter((t) => title.includes(t)).length >= needed;
      });
    const found = pages.map((p) => {
      const y = p.title.match(/\(((?:19|20)\d{2})(?:\s+film)?\)/i);
      const description = plainText(p.extract);
      const fromText = description.match(/\b((?:19|20)\d{2})\b/);
      const title = p.title.replace(/\s*\((?:19|20)\d{2}(?:\s+film)?\)\s*/gi, ' ')
        .replace(/\s*\((?:film|movie)\)\s*$/i, '')
        .replace(/\s+/g, ' ').trim();
      return {
        id: 'wiki:' + p.pageid,
        title,
        year: y ? y[1] : (fromText ? fromText[1] : ''),
        poster: p.thumbnail && p.thumbnail.source || '',
        description,
        source: 'WIKI',
        url: 'https://en.wikipedia.org/?curid=' + p.pageid,
        qid: p.pageprops && p.pageprops.wikibase_item || ''
      };
    });

    return applyWikidataYears(found, signal);
  }

  async function searchTV(q, signal) {
    const data = await fetchJson('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q), signal);
    return (data || []).slice(0, 10).map((x) => {
      const s = x.show;
      return {
        id: 'tvmaze:' + s.id,
        title: s.name,
        year: (s.premiered || '').slice(0, 4),
        poster: s.image && s.image.medium || '',
        description: plainText(s.summary),
        source: 'TVMAZE',
        url: s.url || ''
      };
    });
  }

  async function searchAnime(q, signal) {
    try {
      return await searchAniList(q, signal);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      return searchJikan(q, signal);
    }
  }

  async function searchAniList(q, signal) {
    const query = 'query($q:String){Page(perPage:10){media(search:$q,type:ANIME){id title{english romaji} seasonYear coverImage{extraLarge large medium} description siteUrl}}}';
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query, variables: { q } }),
      signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const media = data.data && data.data.Page && data.data.Page.media || [];
    return media.map((a) => {
      const img = a.coverImage || {};
      const best = img.extraLarge || img.large || img.medium || '';
      return {
        id: 'anilist:' + a.id,
        title: a.title.english || a.title.romaji,
        year: a.seasonYear ? String(a.seasonYear) : '',
        poster: best,
        posters: best ? [{ label: 'ANILIST', url: best }] : [],
        description: plainText(a.description),
        source: 'ANILIST',
        url: a.siteUrl || ''
      };
    });
  }

  async function searchJikan(q, signal) {
    const data = await fetchJson('https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(q) + '&limit=10', signal);
    return (data.data || []).map((a) => ({
      id: 'jikan:' + a.mal_id,
      title: a.title_english || a.title,
      year: a.year ? String(a.year) : '',
      poster: a.images && a.images.jpg && a.images.jpg.image_url || '',
      description: plainText(a.synopsis),
      source: 'JIKAN',
      url: a.url || ''
    }));
  }

  async function searchGames(q, signal) {
    const term = /\b(game|games)\b/i.test(q) ? q : q + ' video game';
    const url = 'https://en.wikipedia.org/w/api.php?action=query&generator=search'
      + '&gsrsearch=' + encodeURIComponent(term)
      + '&gsrnamespace=0&gsrlimit=10&prop=pageprops%7Cpageimages%7Ccategories%7Cextracts&piprop=thumbnail'
      + '&pithumbsize=300&pilicense=any&cllimit=max&exintro=1&explaintext=1&exsentences=2'
      + '&format=json&origin=*';
    const data = await fetchJson(url, signal);
    const stop = new Set(['the', 'of', 'and', 'a', 'an', 'in', 'on', 'video', 'game', 'games']);
    const tokens = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/).filter((t) => t.length > 1 && !stop.has(t));
    const needed = Math.max(1, Math.ceil(tokens.length * 0.6));
    const pages = Object.values(data.query && data.query.pages || {})
      .sort((a, b) => (a.index || 0) - (b.index || 0))
      .filter((p) => {
        if (/\b(movie|film)\b|\(disambiguation\)|^list of/i.test(p.title)) return false;
        if (!(p.categories || []).some((c) => / video games$/i.test(c.title))) return false;
        const title = p.title.toLowerCase();
        return tokens.filter((t) => title.includes(t)).length >= needed;
      });
    const found = pages.map((p) => {
      const y = p.title.match(/\(((?:19|20)\d{2})(?:\s+video game)?\)/i);
      const description = plainText(p.extract);
      const fromText = description.match(/\b((?:19|20)\d{2})\b/);
      const title = p.title.replace(/\s*\((?:19|20)\d{2}(?:\s+video game)?\)\s*/gi, ' ')
        .replace(/\s*\((?:video game|game)\)\s*$/i, '')
        .replace(/\s+/g, ' ').trim();
      return {
        id: 'wiki:' + p.pageid,
        title,
        year: y ? y[1] : (fromText ? fromText[1] : ''),
        poster: p.thumbnail && p.thumbnail.source || '',
        description,
        source: 'WIKI',
        url: 'https://en.wikipedia.org/?curid=' + p.pageid,
        qid: p.pageprops && p.pageprops.wikibase_item || ''
      };
    });
    return applyWikidataYears(found, signal);
  }

  /* ---------- data controls ---------- */

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'media-track-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flash('exported ' + pad(Object.values(state.items).reduce((n, a) => n + a.length, 0)) + ' entries');
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object' || !parsed.items) throw new Error('bad file');
        if (!confirm('Replace the current library with this backup?')) return;
        const next = blank();
        if (TABS.some((t) => t.id === parsed.active)) next.active = parsed.active;
        TABS.forEach((t) => {
          if (Array.isArray(parsed.items[t.id])) {
            next.items[t.id] = parsed.items[t.id].map(cleanItem).filter(Boolean);
          }
        });
        state = next;
        selected = 0;
        persist();
        render();
        flash('import complete');
      } catch (_) {
        alert('That file is not a valid MEDIA/TRACK backup.');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- details infobox ---------- */

  let infoIndex = -1;

  function posterGroups(item) {
    const groups = {};
    item.posters.forEach((p, idx) => {
      const source = p.label.replace(/\s*\d+$/, '').toUpperCase();
      if (!groups[source]) groups[source] = [];
      groups[source].push({ ...p, idx });
    });
    return groups;
  }

  function creditsHtml(list, title) {
    if (!list || !list.length) return `<div><h3>${title}</h3><div class="credit dim">not available</div></div>`;
    return `<div><h3>${title}</h3>${list.slice(0, 12).map((c) => `<div class="credit">${esc(c.name)}${c.role ? ` <span class="role">&mdash; ${esc(c.role)}</span>` : ''}</div>`).join('')}</div>`;
  }

  function renderInfo() {
    const item = currentItems()[infoIndex];
    if (!item) return;
    const poster = posterUrl(item.poster);
    els.infoPoster.innerHTML = poster ? `<img src="${esc(poster)}" alt="">` : '<span>&middot;</span>';
    els.infoTitle.textContent = item.title;
    els.infoMeta.textContent = [item.year, item.source, item.status.replace('-', ' ')].filter(Boolean).join(' · ');
    els.infoDesc.textContent = item.description || 'No description available.';
    els.infoLink.innerHTML = item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">source &nearr;</a>` : '';

    const groups = posterGroups(item);
    const posterRow = `<div class="info-row"><span class="info-label">POSTER</span><span>
        <select class="poster-select" data-poster-select aria-label="Poster source">
          ${Object.keys(groups).map((source) => `<optgroup label="${esc(source)}">${groups[source].map((p) => `<option value="${p.idx}"${item.poster === p.url ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</optgroup>`).join('')}
        </select>
        <span class="poster-add"><input class="poster-url" data-custom-poster placeholder="paste image URL" aria-label="Alternative poster URL"><button class="player-btn" data-add-poster type="button">[ add ]</button></span>
      </span></div>`;
    const gameExtras = state.active === 'game'
      ? `<div class="info-row"><span class="info-label">PLAYER</span><span class="player-buttons">
          ${['roxy', 'nao', 'together'].map((p) => `<button class="player-btn${item.player === p ? ' active' : ''}" data-player="${p}" type="button">${p.toUpperCase()}</button>`).join('')}
        </span></div>
        <div class="info-row"><span class="info-label">SECTION</span><span class="player-buttons">
          <button class="player-btn${item.concurrent ? ' active' : ''}" data-toggle="concurrent" type="button">${item.concurrent ? '✓ CONCURRENT' : 'CONCURRENT'}</button>
        </span></div>`
      : '';
    els.infoExtra.innerHTML = posterRow + gameExtras;

    els.infoCredits.innerHTML = `<div class="info-credits-cols">${creditsHtml(item.cast, 'CAST')}${creditsHtml(item.staff, 'STAFF')}</div>`;
    const kind = Number(item.manualScore) > 0 ? 'manual' : 'average of Nao + Roxy';
    els.infoScores.innerHTML = `
      <div class="info-row"><span class="info-label">OVERALL</span><span class="overall">${item.score ? `${item.score} / 10` : '&mdash;'} <span class="role">(${kind})</span></span></div>
      <div class="info-row"><span class="info-label">MANUAL</span><input class="score-input" data-field="manualScore" type="number" min="0" max="10" step="0.5" value="${item.manualScore || ''}" placeholder="auto"></div>
      <div class="info-row"><span class="info-label">NAO</span><span><input class="score-input" data-field="scores.nao" type="number" min="0" max="10" step="0.5" value="${item.scores.nao || ''}" placeholder="&mdash;"><textarea class="comment-input" data-field="comments.nao" placeholder="Nao's notes">${esc(item.comments.nao)}</textarea></span></div>
      <div class="info-row"><span class="info-label">ROXY</span><span><input class="score-input" data-field="scores.roxy" type="number" min="0" max="10" step="0.5" value="${item.scores.roxy || ''}" placeholder="&mdash;"><textarea class="comment-input" data-field="comments.roxy" placeholder="Roxy's notes">${esc(item.comments.roxy)}</textarea></span></div>`;
  }

  async function enrichCredits(item) {
    if (!item.id.startsWith('tvmaze:') && !item.id.startsWith('anilist:')) return;
    if (item.id.startsWith('tvmaze:') && (item.cast.length || item.staff.length) && item.posters.length > 1) return;
    const lowPoster = !item.posters.length || /\/cover\/(small|medium)\//.test(item.poster);
    const needsMal = item.id.startsWith('anilist:') && !item.posters.some((p) => p.label === 'MAL');
    if (item.id.startsWith('anilist:') && !lowPoster && !needsMal && item.cast.length) return;
    if (item.id.startsWith('tvmaze:')) {
      const id = item.id.slice(7);
      try {
        const [castRes, crewRes] = await Promise.all([
          fetch('https://api.tvmaze.com/shows/' + id + '/cast'),
          fetch('https://api.tvmaze.com/shows/' + id + '/crew')
        ]);
        const cast = await castRes.json();
        const crew = await crewRes.json();
        item.cast = cast.map((c) => ({ name: c.person && c.person.name || '', role: c.character && c.character.name || '' }))
          .filter((x) => x.name).slice(0, 12);
        const byType = {};
        crew.forEach((c) => {
          const type = c.type || 'Crew';
          if (!byType[type]) byType[type] = new Set();
          if (c.person && c.person.name) byType[type].add(c.person.name);
        });
        item.staff = Object.keys(byType).flatMap((type) => [...byType[type]].map((name) => ({ name, role: type }))).slice(0, 12);

        try {
          const images = await (await fetch('https://api.tvmaze.com/shows/' + id + '/images')).json();
          const urls = (Array.isArray(images) ? images : [])
            .filter((im) => im.type === 'poster' && im.resolutions && im.resolutions.original)
            .map((im) => im.resolutions.original.url)
            .filter((u, i, arr) => arr.indexOf(u) === i)
            .slice(0, 5);
          urls.forEach((url, i) => {
            if (!item.posters.some((p) => p.url === url)) item.posters.push({ label: 'TVMAZE ' + (i + 1), url });
          });
        } catch (_) {}
      } catch (_) {}
    } else if (item.id.startsWith('anilist:')) {
      const id = Number(item.id.slice(8));
      const query = 'query($id:Int){Media(id:$id,type:ANIME){idMal coverImage{extraLarge large medium} characters(perPage:8){edges{role node{name{full}}}} staff(perPage:8){edges{role node{name{full}}}}}}';
      try {
        const res = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, variables: { id } })
        });
        const j = await res.json();
        const media = j.data && j.data.Media || {};
        const img = media.coverImage || {};
        const best = img.extraLarge || img.large || img.medium || '';
        if (best && (lowPoster || !item.poster)) {
          item.poster = best;
          item.posters = [{ label: 'ANILIST', url: best }].concat(item.posters.filter((p) => p.label !== 'ANILIST'));
        }
        if (!item.posters.some((p) => p.label === 'MAL') && media.idMal) {
          try {
            const mal = await (await fetch('https://api.jikan.moe/v4/anime/' + media.idMal)).json();
            const alt = mal.data && mal.data.images && mal.data.images.jpg && mal.data.images.jpg.image_url;
            if (alt && !item.posters.some((p) => p.url === alt)) item.posters.push({ label: 'MAL', url: alt });
          } catch (_) {}
        }
        if (!item.cast.length && !item.staff.length) {
          item.cast = ((media.characters && media.characters.edges) || []).map((e) => ({ name: e.node && e.node.name && e.node.name.full || '', role: e.role || '' })).filter((x) => x.name);
          item.staff = ((media.staff && media.staff.edges) || []).map((e) => ({ name: e.node && e.node.name && e.node.name.full || '', role: e.role || '' })).filter((x) => x.name);
        }
      } catch (_) {}
    }
    if (item.cast.length || item.staff.length || item.posters.length > 1) persist();
  }

  async function enrichPosters(item) {
    if (item.postersLoaded) return;
    const stop = new Set(['the', 'of', 'and', 'a', 'an', 'in', 'on', 'film', 'movie', 'video', 'game', 'games', 'series', 'tv', 'anime']);
    const tokens = String(item.title).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/).filter((t) => t.length > 1 && !stop.has(t));
    if (tokens.length) {
      const qualifier = state.active === 'movie' ? 'film'
        : state.active === 'game' ? 'video game'
          : state.active === 'tv' ? 'TV series' : 'anime';
      const url = 'https://en.wikipedia.org/w/api.php?action=query&generator=search'
        + '&gsrsearch=' + encodeURIComponent(item.title + ' ' + qualifier + ' poster')
        + '&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url&iiurlwidth=500&format=json&origin=*';
      try {
        const j = await fetchJson(url);
        const pages = Object.values(j.query && j.query.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
        let added = 0;
        pages.forEach((p) => {
          if (added >= 3 || !/\.(jpe?g|png|webp)$/i.test(p.title)) return;
          if (!/(poster|cover|film|movie|jpe?g|png)/i.test(p.title)) return;
          const info = p.imageinfo && p.imageinfo[0];
          const u = info && (info.thumburl || info.url);
          if (!u || u === item.poster || item.posters.some((x) => x.url === u)) return;
          item.posters.push({ label: 'WIKIMEDIA ' + (added + 1), url: u });
          added++;
        });
      } catch (_) {}
    }
    item.postersLoaded = true;
    persist();
  }

  function openInfo(i) {
    const item = currentItems()[i];
    if (!item) return;
    infoIndex = i;
    renderInfo();
    els.info.hidden = false;
    els.infoClose.focus();
    enrichCredits(item).then(() => {
      if (!els.info.hidden && currentItems()[infoIndex] === item) renderInfo();
    });
    enrichPosters(item).then(() => {
      if (!els.info.hidden && currentItems()[infoIndex] === item) renderInfo();
    });
  }

  function closeInfo() {
    els.info.hidden = true;
    infoIndex = -1;
  }

  /* ---------- events ---------- */

  els.nav.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    const next = btn.dataset.tab;
    if (next === state.active) return;
    const idx = TABS.findIndex((t) => t.id === next);
    switchTab(idx - TABS.findIndex((t) => t.id === state.active));
  });

  els.list.addEventListener('click', (e) => {
    const head = e.target.closest('.group-head');
    if (head) {
      const key = state.active + ':' + head.dataset.group;
      collapsed[key] = !collapsed[key];
      saveCollapsed();
      render();
      return;
    }
    const row = e.target.closest('.row, .card');
    if (!row) return;
    const i = Number(row.dataset.index);
    const act = e.target.closest('[data-act]');
    selected = i;
    if (act && act.dataset.act === 'status') cycleStatus(i);
    else if (act && act.dataset.act === 'delete') removeItem(i);
    else if (act && act.dataset.act === 'score') changeScore(i, e.shiftKey ? -1 : 1);
    else if (act && act.dataset.act === 'concurrent') {
      const item = currentItems()[i];
      if (item) { item.concurrent = !item.concurrent; persist(); }
      render();
    } else {
      render();
      openInfo(i);
    }
  });

  els.results.addEventListener('click', (e) => {
    const r = e.target.closest('.result');
    if (r) addResult(r.dataset.i === 'manual' ? 'manual' : Number(r.dataset.i));
  });

  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = els.search.value.trim();
    if (q.length < 2) {
      seq++;
      if (abort) abort.abort();
      closeResults();
      return;
    }
    results = [];
    resultIndex = 0;
    renderResults('searching...');
    searchTimer = setTimeout(() => runSearch(q), 450);
  });

  els.search.addEventListener('focus', () => {
    if (els.search.value.trim().length >= 2 && els.results.hidden) renderResults();
  });

  els.exportBtn.addEventListener('click', exportData);
  els.importBtn.addEventListener('click', () => els.importInput.click());
  els.importInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importData(file);
    e.target.value = '';
  });
  els.clearBtn.addEventListener('click', () => {
    if (!confirm('Delete every entry in all four lists? This cannot be undone.')) return;
    state = blank();
    selected = 0;
    els.search.value = '';
    closeResults();
    persist();
    render();
    flash('library cleared');
  });

  function toggleView() {
    view = view === 'grid' ? 'list' : 'grid';
    try { localStorage.setItem(VIEW_KEY, view); } catch (_) {}
    render();
  }

  els.viewToggle.addEventListener('click', toggleView);
  els.sortToggle.addEventListener('click', (e) => cycleSort(e.shiftKey));
  els.saveToken.addEventListener('click', saveToken);
  els.syncNow.addEventListener('click', () => {
    if (dirty && token) pushShared();
    else pollShared();
  });

  els.infoClose.addEventListener('click', closeInfo);
  els.info.addEventListener('click', (e) => {
    if (e.target === els.info) { closeInfo(); return; }
    const item = currentItems()[infoIndex];
    if (!item) return;
    if (e.target.closest('[data-add-poster]')) {
      const input = els.info.querySelector('[data-custom-poster]');
      const url = input && input.value.trim();
      if (url && /^https?:\/\//i.test(url)) {
        const n = item.posters.filter((p) => p.label.startsWith('CUSTOM')).length + 1;
        item.posters.push({ label: 'CUSTOM ' + n, url });
        item.poster = url;
        persist(); render(); renderInfo();
      }
      return;
    }
    const player = e.target.closest('[data-player]');
    if (player) {
      item.player = player.dataset.player;
      persist(); render(); renderInfo();
      return;
    }
    if (e.target.closest('[data-toggle="concurrent"]')) {
      item.concurrent = !item.concurrent;
      persist(); render(); renderInfo();
    }
  });
  els.info.addEventListener('change', (e) => {
    const item = currentItems()[infoIndex];
    if (!item) return;
    if (e.target.matches('[data-poster-select]')) {
      const choice = item.posters[Number(e.target.value)];
      if (choice) { item.poster = choice.url; persist(); render(); renderInfo(); }
      return;
    }
    const field = e.target.dataset.field;
    if (!field) return;
    const isNumber = e.target.type === 'number';
    const value = isNumber ? clampScore(e.target.value) : String(e.target.value);
    const parts = field.split('.');
    if (parts.length === 2) item[parts[0]][parts[1]] = value;
    else item[field] = value;
    recomputeScore(item);
    persist();
    render();
    renderInfo();
  });

  els.helpBtn.addEventListener('click', () => {
    els.help.hidden = false;
    els.closeHelp.focus();
  });
  els.closeHelp.addEventListener('click', () => {
    els.help.hidden = true;
    els.helpBtn.focus();
  });
  els.help.addEventListener('click', (e) => {
    if (e.target === els.help) els.help.hidden = true;
  });

  document.addEventListener('keydown', (e) => {
    if (!els.help.hidden) {
      if (e.key === 'Escape' || e.key === '?' || e.key === 'Enter') {
        els.help.hidden = true;
        els.helpBtn.focus();
        e.preventDefault();
      }
      return;
    }
    if (!els.info.hidden) {
      if (e.key === 'Escape') { closeInfo(); e.preventDefault(); }
      return;
    }

    const active = document.activeElement;
    const typing = active === els.search || active === els.token || (active && active.tagName === 'BUTTON');
    if (typing) {
      if (active === els.token && e.key === 'Enter') {
        saveToken();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        els.search.value = '';
        seq++;
        if (abort) abort.abort();
        closeResults();
        els.search.blur();
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        moveResult(1);
        e.preventDefault();
      } else if (e.key === 'ArrowUp') {
        moveResult(-1);
        e.preventDefault();
      } else if (e.key === 'Enter') {
        addResult(results.length ? resultIndex : 'manual');
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case 'Enter': if (currentItems().length) { openInfo(selected); e.preventDefault(); } break;
      case '/': els.search.focus(); e.preventDefault(); break;
      case 'j': case 'ArrowDown': moveSel(1); e.preventDefault(); break;
      case 'k': case 'ArrowUp': moveSel(-1); e.preventDefault(); break;
      case ' ': cycleStatus(selected); e.preventDefault(); break;
      case '1': setStatus(selected, 0); break;
      case '2': setStatus(selected, 1); break;
      case '3': setStatus(selected, 2); break;
      case 'd': case 'Delete': case 'Backspace': removeItem(selected); e.preventDefault(); break;
      case '[': switchTab(-1); e.preventDefault(); break;
      case ']': switchTab(1); e.preventDefault(); break;
      case 'g': toggleView(); e.preventDefault(); break;
      case 's': cycleSort(e.shiftKey); e.preventDefault(); break;
      case 'S': cycleSort(true); e.preventDefault(); break;
      case '+': case '=': changeScore(selected, 1); e.preventDefault(); break;
      case '-': changeScore(selected, -1); e.preventDefault(); break;
      case '0': changeScore(selected, 'clear'); e.preventDefault(); break;
      case '?': els.help.hidden = false; els.closeHelp.focus(); e.preventDefault(); break;
      default: break;
    }
  });

  function tick() {
    const d = new Date();
    els.clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  async function init() {
    tick();
    setInterval(tick, 30000);
    render();
    updateSyncUI();

    if (dirty && token) {
      pushShared();
    } else {
      const rev = revision;
      try {
        const remote = await fetchSharedForPoll();
        if (revision === rev && !dirty) applyShared(remote);
      } catch (_) {
        /* shared file unavailable — use the cached copy */
      }
      if (dirty && token) pushShared();
    }

    setInterval(pollShared, 15000);
    window.addEventListener('focus', pollShared);
  }

  init();
})();
