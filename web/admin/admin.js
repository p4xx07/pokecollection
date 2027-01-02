/* Admin page. Talks to /api/admin on the admin port. No build step, no dependencies. */
(() => {
  'use strict';

  const PROMPT = `List every Pokémon TCG card visible in the attached photos or video.

Answer with a JSON array only, one object per distinct card:
[{"set": "PAR", "number": "125/182", "name": "Steelix", "variant": "reverse", "qty": 1}]

- set: the set code printed in the bottom corner of the card (for example PAR, SVI, MEW). If you cannot read it, write the set name.
- number: the collector number exactly as printed, for example 125/182 or TG05/TG30.
- name: the card name exactly as printed, in the card's language.
- variant: "normal", "holo" (only the artwork is shiny) or "reverse" (the whole card except the artwork is shiny). Leave it out if you cannot tell.
- qty: how many copies of that exact card and variant you see.

Count the same physical card once, even if it shows up in several frames.
Do not guess. If you cannot read a card's number, still list it, with "number": "?".`;

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const VARIANTS = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse' };
  const VARIANT_WORDS = { normale: 'normal', normal: 'normal', holo: 'holo', reverse: 'reverse' };

  let S = null;                 // server state
  let fmt = new Intl.NumberFormat('it', { style: 'currency', currency: 'EUR' });
  const ui = { tab: 'cards', q: '' };
  const req = new Map();        // working request: card id -> quantity
  let checked = null;           // last import check: { items, results }
  let selling = false;

  const money = (v) => fmt.format(v || 0);
  const card = (id) => S.data.cards.find((c) => c.id === id);
  const listPrice = (c) => (c.price != null ? c.price : c.market != null ? Math.round(Math.max(c.market, S.minPrice || 0) * 100) / 100 : null);
  const num = (c) => c.number + (c.setTotal ? '/' + c.setTotal : '');
  const thumb = (c) => (c && c.image ? `<img loading="lazy" src="${esc(c.image)}/low.webp" alt="">` : '<span class="thumb"></span>');
  const parsePrice = (s) => { const v = parseFloat(String(s).replace(',', '.').replace(/[^0-9.]/g, '')); return Number.isFinite(v) ? v : null; };

  /* ── server ──────────────────────────────── */
  async function api(method, path, body) {
    const r = await fetch('api/admin/' + path, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== 'login') { showLogin(); throw new Error('Please sign in again'); }
    if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
    return j;
  }
  async function reload() {
    S = await api('GET', 'state');
    fmt = new Intl.NumberFormat(S.lang || 'it', { style: 'currency', currency: 'EUR' });
    for (const [id, n] of req) { const c = card(id); if (!c) req.delete(id); else if (n > c.qty) req.set(id, c.qty); }
    update();
  }
  // run wraps an action: it reports failures and refreshes the page state.
  async function run(fn, done) {
    try { const out = await fn(); await reload(); if (done) toast(typeof done === 'function' ? done(out) : done); return out; }
    catch (e) { toast(e.message, true); await reload().catch(() => {}); }
  }
  let toastTimer;
  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg; el.className = 'toast' + (bad ? ' bad' : ''); el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 5000 : 2400);
  }
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast(msg);
  }

  /* ── login ───────────────────────────────── */
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#pw').focus(); }
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#loginErr').hidden = true;
    try {
      await api('POST', 'login', { password: $('#pw').value });
      $('#pw').value = '';
      $('#login').hidden = true;
      await start();
    } catch (err) { $('#loginErr').textContent = err.message === 'wrong password' ? 'Wrong password.' : err.message; $('#loginErr').hidden = false; }
  });
  $('#logout').addEventListener('click', async () => { await api('POST', 'logout').catch(() => {}); showLogin(); });

  /* ── shell ───────────────────────────────── */
  const TABS = { cards: 'Cards', request: 'Request', import: 'Import', markets: 'Marketplaces', showcase: 'Showcase', wanted: 'Wanted', sales: 'Sales', visits: 'Visits' };
  function renderTabs() {
    const counts = { cards: S.data.cards.length, request: req.size || '', wanted: S.data.wanted.length, sales: S.data.sales.length, import: '', markets: '', visits: '', showcase: shown().length || '' };
    $('#tabs').innerHTML = Object.entries(TABS).map(([id, label]) =>
      `<button class="tab" role="tab" data-tab="${id}" aria-selected="${ui.tab === id}">${label}${counts[id] !== '' ? `<small>${counts[id]}</small>` : ''}</button>`).join('');
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== ui.tab) { ui.tab = b.dataset.tab; mount(); } });
  function mount() { $('#main').innerHTML = VIEWS[ui.tab].html(); update(); }
  function update() {
    if (!S) return;
    renderTabs();
    const copies = S.data.cards.reduce((s, c) => s + c.qty, 0);
    const value = S.data.cards.reduce((s, c) => s + (c.keep ? 0 : (listPrice(c) || 0) * c.qty), 0);
    const held = S.data.cards.reduce((s, c) => s + (c.reserved || 0), 0);
    $('#summary').textContent = `${copies} cards · ${money(value)} for sale${held ? ` · ${held} reserved` : ''}`;
    VIEWS[ui.tab].update();
  }

  /* ── cards ───────────────────────────────── */
  const setField = (name = 'set') => `<label class="grow">Set<input class="field" name="${name}" list="setlist" placeholder="Name, printed code or id" autocomplete="off" required></label>`;
  const setValue = (v) => { const m = String(v).match(/\(([^()]+)\)\s*$/); return (m ? m[1] : v).trim(); };
  const stepper = (field, value, min, max) => `<span class="stepper" data-f="${field}"><button data-step="-1" aria-label="Less"${value <= min ? ' disabled' : ''}>−</button><b>${value}</b><button data-step="1" aria-label="More"${value >= max ? ' disabled' : ''}>+</button></span>`;

  const cardsView = {
    html: () => `<section class="panel">
        <h2>Add a card</h2>
        <form id="addForm" class="form">
          ${setField()}
          <label>Number<input class="field w-s" name="number" placeholder="125" autocomplete="off" required></label>
          <label>Version<select class="field w-m" name="variant"><option value="">Auto</option>${Object.entries(VARIANTS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
          <label>Quantity<input class="field w-s" name="qty" type="number" min="1" value="1"></label>
          <button class="btn">Add</button>
        </form>
        <div id="addPreview"></div>
      </section>
      <div class="toolbar">
        <input id="q" class="field grow" type="search" placeholder="Search your cards" aria-label="Search your cards" value="${esc(ui.q)}">
        <small id="syncInfo"></small>
        <button id="sync" class="btn ghost small">Sync prices now</button>
      </div>
      <div id="list"></div>`,
    update() {
      const at = S.data.pricesSyncedAt ? new Date(S.data.pricesSyncedAt).toLocaleString() : 'never';
      $('#syncInfo').textContent = `Prices synced ${at}` + (S.syncHours ? `, every ${S.syncHours} h` : '');
      const q = fold(ui.q);
      const list = S.data.cards.filter((c) => !q || fold(c.name).includes(q) || fold(c.setName).includes(q) || fold(c.number) === q || fold(c.set) === q)
        .sort((a, b) => a.setName.localeCompare(b.setName) || a.number.localeCompare(b.number, undefined, { numeric: true }) || a.variant.localeCompare(b.variant));
      if (!S.data.cards.length) { $('#list').innerHTML = '<div class="empty"><b>No cards yet</b>Add one above, or use the Import tab.</div>'; return; }
      if (!list.length) { $('#list').innerHTML = '<div class="empty">No card matches that search.</div>'; return; }
      $('#list').innerHTML = `<div class="rows"><div class="row head"><span></span><span>Card</span><span>Version</span><span>Owned</span><span>Reserved</span><span>Price €</span><span></span><span></span></div>${list.map((c) => {
        const lp = listPrice(c);
        return `<div class="row" data-id="${esc(c.id)}">
          ${thumb(c)}
          <div class="txt"><b>${esc(c.name)}</b><span>${esc(c.setName)} ${esc(num(c))}</span></div>
          <div class="cell"><small>Version</small><select class="field" data-f="variant" aria-label="Version">${Object.entries(VARIANTS).map(([v, l]) => `<option value="${v}"${v === c.variant ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="cell"><small>Owned</small>${stepper('qty', c.qty, 1, 999)}</div>
          <div class="cell"><small>Reserved</small>${stepper('reserved', c.reserved || 0, 0, c.qty)}</div>
          <div class="cell"><small>Price €</small><input class="field" data-f="price" inputmode="decimal" aria-label="Price in euro" title="Leave empty to follow the market price" placeholder="${lp == null || c.price != null ? (c.market != null ? c.market.toFixed(2) : 'none') : lp.toFixed(2)}" value="${c.price != null ? c.price.toFixed(2) : ''}"></div>
          <label class="check" title="Show the card but do not sell it"><input type="checkbox" data-f="keep"${c.keep ? ' checked' : ''}> Keep</label>
          <div class="acts2"><button class="icon star" data-act="star" aria-pressed="${shown().includes(c.id)}" aria-label="Showcase ${esc(c.name)}" title="Show in the showcase">★</button><button class="btn ghost small" data-act="req">${req.has(c.id) ? 'In request' : 'To request'}</button><button class="icon del" data-act="del" aria-label="Delete ${esc(c.name)}" title="Delete">×</button></div>
        </div>`;
      }).join('')}</div>`;
    },
  };

  let previewTimer;
  async function previewAdd(form) {
    const set = setValue(form.set.value), number = form.number.value.trim();
    const box = $('#addPreview');
    if (!box) return;
    if (!set || !number) { box.innerHTML = ''; return; }
    try {
      const r = await api('GET', `lookup?set=${encodeURIComponent(set)}&number=${encodeURIComponent(number)}&variant=${encodeURIComponent(form.variant.value)}`);
      if (setValue(form.set.value) !== set || form.number.value.trim() !== number) return; // the user kept typing
      const c = r.card, have = S.data.cards.filter((x) => x.tcgId === c.tcgId).reduce((s, x) => s + x.qty, 0);
      box.innerHTML = `<div class="preview">${thumb(c)}<div><b>${esc(c.name)}</b>
        <span>${esc(c.setName)} ${esc(num(c))} · ${esc(VARIANTS[c.variant])}${r.variants && r.variants.length > 1 ? ` (also printed as ${r.variants.filter((v) => v !== c.variant).map((v) => VARIANTS[v]).join(', ')})` : ''}</span>
        <span>${c.market != null ? 'Market price ' + esc(money(c.market)) : 'No market price'}${have ? ` · you own ${have}` : ''}</span>
        ${(r.warnings || []).map((w) => `<span>${esc(w)}</span>`).join('')}</div></div>`;
    } catch (e) { box.innerHTML = `<div class="preview bad">${esc(e.message)}</div>`; }
  }

  /* ── request ─────────────────────────────── */
  // parseRequest reads a buyer's message: the request link if it is there,
  // otherwise the card lines of the generated message.
  function parseRequest(text) {
    const found = [], missing = [];
    const link = text.match(/#r=([^\s]+)/);
    if (link) {
      for (const part of link[1].split(',')) {
        const [rawId, n] = part.split(':');
        let id = rawId;
        try { id = decodeURIComponent(rawId); } catch (e) { /* keep raw */ }
        if (card(id)) found.push([id, Math.max(1, parseInt(n, 10) || 1)]); else if (id) missing.push(id);
      }
      return { found, missing };
    }
    for (const line of text.split('\n')) {
      const m = line.match(/^\W*(?:(\d+)\s*[×x]\s*)?(.+?)\s*\((.+?)\s+([^\s\/,)]+)(?:\/[^\s,)]+)?(?:,\s*([^)]+))?\)/);
      if (!m) continue;
      const variant = m[5] ? VARIANT_WORDS[fold(m[5])] : 'normal'; // a line without a version is the normal print
      const c = S.data.cards.find((x) => fold(x.setName) === fold(m[3]) && fold(x.number) === fold(m[4]) && (!variant || x.variant === variant));
      if (c) found.push([c.id, parseInt(m[1], 10) || 1]);
      else if (/^\s*[•·*-]/.test(line)) missing.push(`${m[2]} (${m[3]} ${m[4]})`); // other lines, like the total, are not cards
    }
    return { found, missing };
  }
  const reqLines = () => [...req].map(([id, n]) => ({ c: card(id), n })).filter((l) => l.c);
  const reqTotal = () => reqLines().reduce((s, { c, n }) => s + (listPrice(c) || 0) * n, 0);

  const requestView = {
    html: () => `<section class="panel">
        <h2>Buyer's request</h2>
        <p>Paste the message or the link the buyer sent you on Vinted. You can also build the list with “To request” in the Cards tab.</p>
        <textarea id="reqText" class="field" rows="4" aria-label="Buyer's message"></textarea>
        <div class="toolbar" style="margin:10px 0 0"><button id="reqLoad" class="btn">Load cards</button><small id="reqMsg"></small></div>
      </section>
      <div id="reqBody"></div>`,
    update() {
      const lines = reqLines();
      if (!lines.length) { selling = false; $('#reqBody').innerHTML = '<div class="empty">No cards in the request yet.</div>'; return; }
      const count = lines.reduce((s, l) => s + l.n, 0);
      $('#reqBody').innerHTML = `<div class="rows">${lines.map(({ c, n }) => `<div class="result" data-id="${esc(c.id)}">
          ${thumb(c)}
          <div class="txt"><b>${esc(c.name)}</b><span>${esc(c.setName)} ${esc(num(c))} · ${esc(VARIANTS[c.variant])} · own ${c.qty}${c.reserved ? `, ${c.reserved} reserved` : ''} · ${listPrice(c) == null ? 'no price' : esc(money(listPrice(c)))} each</span></div>
          <div class="acts2">${stepper('n', n, 1, c.qty)}<button class="icon del" data-act="drop" aria-label="Remove" title="Remove from request">×</button></div>
        </div>`).join('')}</div>
        <div class="sumline"><span><b>${esc(money(reqTotal()))}</b> list price</span><span class="dim">${count} card${count === 1 ? '' : 's'}</span></div>
        ${selling ? `<section class="panel"><h2>Record the sale</h2><p>The cards leave the collection and the sale goes into your private history.</p>
          <form id="sellForm" class="form">
            <label>Paid €<input class="field w-m" name="total" inputmode="decimal" value="${reqTotal().toFixed(2)}" required></label>
            <label>Type<select class="field w-m" name="kind"><option value="sold">Sold</option><option value="traded">Traded</option></select></label>
            <label class="grow">Buyer<input class="field" name="buyer" placeholder="Vinted username" autocomplete="off"></label>
            <label class="grow">Note<input class="field" name="note" autocomplete="off"></label>
            <button class="btn">Record sale</button><button type="button" class="btn ghost" data-act="cancelSell">Cancel</button>
          </form></section>`
        : `<div class="toolbar"><button class="btn" data-act="startSell">Mark as sold…</button><button class="btn ghost" data-act="reserve">Reserve</button><button class="btn ghost" data-act="release">Release</button><span class="spacer"></span><button class="linkbtn" data-act="clearReq">Clear</button></div>`}`;
    },
  };

  /* ── import ──────────────────────────────── */
  function parseItems(text) {
    const a = text.indexOf('['), b = text.lastIndexOf(']');
    if (a < 0 || b < a) throw new Error('No JSON list found. The text must contain [ ... ].');
    let items;
    try { items = JSON.parse(text.slice(a, b + 1)); } catch (e) { throw new Error('That JSON does not parse: ' + e.message); }
    if (!Array.isArray(items) || !items.length) throw new Error('The list is empty.');
    return items;
  }
  const importView = {
    html: () => `<section class="panel">
        <h2>Import from photos or video</h2>
        <ol class="steps">
          <li>Give this prompt, together with your photos or video, to an assistant that can read them.</li>
          <li>Paste its answer below and press Check. Nothing is saved yet.</li>
          <li>Review the list, then add the cards.</li>
        </ol>
        <div class="prompt"><pre>${esc(PROMPT)}</pre></div>
        <div class="toolbar" style="margin:10px 0 16px"><button id="copyPrompt" class="btn ghost small">Copy prompt</button></div>
        <textarea id="impText" class="field" rows="7" aria-label="JSON list of cards" placeholder='[{"set": "PAR", "number": "125/182", "name": "Steelix", "variant": "reverse", "qty": 1}]'></textarea>
        <div class="toolbar" style="margin:10px 0 0"><button id="impCheck" class="btn">Check</button><small id="impMsg"></small></div>
      </section>
      <div id="impBody"></div>`,
    update() {
      const box = $('#impBody');
      if (!checked) { box.innerHTML = ''; return; }
      const ok = checked.results.filter((r) => r.ok);
      const copies = ok.reduce((s, r) => s + r.added, 0);
      box.innerHTML = `<div class="toolbar"><b>${ok.length} of ${checked.results.length} rows recognised</b><span class="spacer"></span>
          <button class="btn" data-act="doImport"${ok.length ? '' : ' disabled'}>Add ${copies} card${copies === 1 ? '' : 's'}</button></div>
        <div class="rows">${checked.results.map((r) => {
          const src = checked.items[r.index] || {};
          if (!r.ok) return `<div class="result"><span class="thumb"></span><div class="txt"><b>${esc(src.name || '?')}</b><span>${esc(src.set || '?')} ${esc(src.number ?? '?')}</span><span class="e">${esc(r.error)}</span></div><span class="pill bad">Skipped</span></div>`;
          const c = r.card;
          return `<div class="result">${thumb(c)}<div class="txt"><b>${esc(c.name)}</b><span>${esc(c.setName)} ${esc(num(c))} · ${esc(VARIANTS[c.variant])} · ${c.market != null ? esc(money(c.market)) : 'no market price'}</span>
            ${(r.warnings || []).map((w) => `<span class="w">${esc(w)}</span>`).join('')}</div>
            <span class="pill ${r.warnings ? 'warn' : 'ok'}">+${r.added}${r.newQty > r.added ? ` → ${r.newQty}` : ''}</span></div>`;
        }).join('')}</div>`;
    },
  };

  /* ── wanted ──────────────────────────────── */
  const wantedView = {
    html: () => `<section class="panel">
        <h2>Add a wanted card</h2>
        <form id="wantForm" class="form">
          ${setField()}
          <label>Number<input class="field w-s" name="number" autocomplete="off" required></label>
          <label class="grow">Note<input class="field" name="note" placeholder="Shown to visitors, optional" autocomplete="off"></label>
          <button class="btn">Add</button>
        </form>
      </section>
      <div id="wantList"></div>`,
    update() {
      const w = S.data.wanted;
      $('#wantList').innerHTML = w.length ? `<div class="rows">${w.map((x) => `<div class="result" data-id="${esc(x.id)}">${thumb(x)}
        <div class="txt"><b>${esc(x.name)}</b><span>${esc(x.setName)} ${esc(num(x))}${x.note ? ' · ' + esc(x.note) : ''}</span></div>
        <button class="icon del" data-act="unwant" aria-label="Remove ${esc(x.name)}" title="Remove">×</button></div>`).join('')}</div>`
        : '<div class="empty">Your wanted list is empty.</div>';
    },
  };

  /* ── showcase ────────────────────────────── */
  // The showcase page (/vetrina) shows these cards in a binder, nine to a page, in this order.
  const shown = () => (S.data.showcase || []).filter((id) => card(id));
  const saveShown = (ids, msg) => run(() => api('PUT', 'showcase', { ids }), msg);
  const cardLabel = (c) => `${c.name} · ${c.setName} ${c.number} · ${VARIANTS[c.variant] || c.variant} (${c.id})`;
  const SHAPES = { single: 'Single card', trio: 'Trio', diamond: 'Diamond (4)', ball: 'Ball (3)', shield: 'Shield (5)', poster: 'Poster (4)' };
  const SHAPE_SLOTS = { single: 1, trio: 3, diamond: 4, ball: 3, shield: 5, poster: 4 };
  const COLORS = { gold: 'Gold', silver: 'Silver', crimson: 'Crimson', emerald: 'Emerald', violet: 'Violet', azure: 'Azure', rose: 'Rose', night: 'Night' };
  const PATTERNS = { '': 'Auto', stars: 'Stars', sparkles: 'Sparkles', bolts: 'Bolts', flames: 'Flames', drops: 'Drops', leaves: 'Leaves', hearts: 'Hearts', moons: 'Moons', rings: 'Rings' };
  const opts = (map, sel) => Object.entries(map).map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
  // editFrames applies a change to a copy of the frames and saves the whole list.
  const editFrames = (fn, msg) => { const frames = JSON.parse(JSON.stringify(S.data.frames || [])); if (fn(frames) !== false) run(() => api('PUT', 'frames', { frames }), msg); };
  const showcaseView = {
    html: () => `<section class="panel">
        <h2>Showcase</h2>
        <p class="hint">Cards for the binder page at <code>/vetrina</code> on your public site. Nine cards fill a page. Drag a card to move it.</p>
        <form id="showForm" class="form">
          <label class="grow">Card<input class="field" name="card" list="cardlist" placeholder="Type a name" autocomplete="off" required></label>
          <button class="btn">Add to showcase</button>
        </form>
        <datalist id="cardlist"></datalist>
      </section>
      <div id="showBody"></div>
      <section class="panel" style="margin-top:28px">
        <h2>Frames</h2>
        <p class="hint">Shaped frames for a few cards each. They appear under <b>Cornici</b> on the showcase page, which you can link as <code>/vetrina#cornici</code>.</p>
        <form id="frameForm" class="form">
          <label class="grow">Title<input class="field" name="name" placeholder="Optional, shown under the frame" autocomplete="off" maxlength="60"></label>
          <label>Shape<select class="field w-m" name="style">${opts(SHAPES)}</select></label>
          <label>Colour<select class="field w-m" name="color">${opts(COLORS)}</select></label>
          <label>Pattern<select class="field w-m" name="pattern">${opts(PATTERNS)}</select></label>
          <button class="btn">New frame</button>
        </form>
        <datalist id="allcards"></datalist>
      </section>
      <div id="frameBody"></div>`,
    update() {
      $('#allcards').innerHTML = S.data.cards.map((c) => `<option value="${esc(cardLabel(c))}">`).join('');
      const fr = S.data.frames || [];
      $('#frameBody').innerHTML = fr.map((f, i) => `<div class="fr" data-fid="${esc(f.id)}">
          <div class="form">
            <label class="grow">Title<input class="field" data-ff="name" value="${esc(f.name || '')}" maxlength="60" autocomplete="off"></label>
            <label>Shape<select class="field w-m" data-ff="style">${opts(SHAPES, f.style)}</select></label>
            <label>Colour<select class="field w-m" data-ff="color">${opts(COLORS, f.color)}</select></label>
            <label>Pattern<select class="field w-m" data-ff="pattern">${opts(PATTERNS, f.pattern || '')}</select></label>
            <div class="fracts"><button class="icon" data-act="frMove" data-d="-1" title="Earlier" aria-label="Move frame earlier"${i === 0 ? ' disabled' : ''}>‹</button><button class="icon" data-act="frMove" data-d="1" title="Later" aria-label="Move frame later"${i === fr.length - 1 ? ' disabled' : ''}>›</button><button class="icon del" data-act="frDel" title="Delete frame" aria-label="Delete frame">×</button></div>
          </div>
          <div class="frslots">${f.cards.map((id, k) => {
            const c = id && card(id);
            return c ? `<div class="frslot" data-k="${k}">${thumb(c)}<b>${esc(c.name)}</b><button class="linkbtn" data-act="frClear">Remove</button></div>`
              : `<div class="frslot" data-k="${k}"><span class="thumb"></span><input class="field" data-fslot list="allcards" placeholder="Card ${k + 1}" aria-label="Card for slot ${k + 1}" autocomplete="off"></div>`;
          }).join('')}</div>
        </div>`).join('');
      const ids = shown(), inside = new Set(ids);
      $('#cardlist').innerHTML = S.data.cards.filter((c) => !inside.has(c.id)).map((c) => `<option value="${esc(cardLabel(c))}">`).join('');
      if (!ids.length) { $('#showBody').innerHTML = '<div class="empty"><b>No cards picked</b>Until you add some, the page shows your 18 most valuable cards.</div>'; return; }
      const pages = [];
      for (let i = 0; i < ids.length; i += 9) pages.push(ids.slice(i, i + 9));
      $('#showBody').innerHTML = pages.map((p, n) => `<h3 class="shhead">Page ${n + 1}</h3><div class="shgrid">${p.map((id, k) => {
        const c = card(id), i = n * 9 + k;
        return `<div class="sh" draggable="true" data-id="${esc(id)}">${thumb(c)}<b>${esc(c.name)}</b>
          <div class="shacts"><button class="icon" data-act="shMove" data-d="-1" aria-label="Move ${esc(c.name)} earlier" title="Earlier"${i === 0 ? ' disabled' : ''}>‹</button><button class="icon" data-act="shMove" data-d="1" aria-label="Move ${esc(c.name)} later" title="Later"${i === ids.length - 1 ? ' disabled' : ''}>›</button><button class="icon del" data-act="shDrop" aria-label="Remove ${esc(c.name)} from the showcase" title="Remove">×</button></div></div>`;
      }).join('')}</div>`).join('');
    },
  };

  /* ── sales ───────────────────────────────── */
  const salesView = {
    html: () => '<div id="salesBody"></div>',
    update() {
      const sales = [...S.data.sales].reverse();
      if (!sales.length) { $('#salesBody').innerHTML = '<div class="empty"><b>No sales yet</b>Sales you record in the Request tab show up here. Visitors never see this.</div>'; return; }
      const earned = sales.filter((s) => s.kind !== 'traded').reduce((s, x) => s + x.total, 0);
      const cards = sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0);
      $('#salesBody').innerHTML = `<div class="sumline"><span><b>${esc(money(earned))}</b> earned</span><span class="dim">${sales.length} sale${sales.length === 1 ? '' : 's'} · ${cards} card${cards === 1 ? '' : 's'}</span></div>
        <div class="rows">${sales.map((s) => `<div class="sale" data-id="${esc(s.id)}">
          <div><b>${esc(money(s.total))}</b>${s.kind === 'traded' ? ' <span class="pill warn">Traded</span>' : ''}${s.buyer ? ' · ' + esc(s.buyer) : ''}</div>
          <div class="when">${esc(new Date(s.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))}</div>
          <div class="items">${s.items.map((i) => `${i.qty > 1 ? i.qty + '× ' : ''}${esc(i.card.name)} (${esc(i.card.setName)} ${esc(i.card.number)}, ${esc(VARIANTS[i.card.variant] || i.card.variant)})`).join(' · ')}${s.note ? `<br>${esc(s.note)}` : ''}</div>
          <div class="btns"><button class="linkbtn" data-act="undoSale">Undo and put the cards back</button><button class="linkbtn" data-act="dropSale">Delete entry</button></div>
        </div>`).join('')}</div>`;
    },
  };

  /* ── marketplaces ────────────────────────── */
  const CONDS = { mt: 'Mint', nm: 'Near Mint', ex: 'Excellent', gd: 'Good', lp: 'Light Played', pl: 'Played', po: 'Poor' };
  const LANGS = { it: 'Italian', en: 'English', fr: 'French', de: 'German', es: 'Spanish', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', zh: 'Chinese' };
  const free = (c) => c.qty - (c.reserved || 0);
  const marketsView = {
    html: () => `<section class="panel">
        <h2>Sell on CardTrader or Cardmarket</h2>
        <p class="hint" id="mkInfo"></p>
        <div class="form">
          <a class="btn" href="api/admin/export?market=cardtrader" download>CardTrader CSV</a>
          <a class="btn ghost" href="api/admin/export?market=cardmarket" download>Cardmarket CSV</a>
        </div>
      </section>
      <div id="mkList"></div>`,
    update() {
      const open = S.data.cards.filter((c) => !c.keep && free(c) > 0);
      const list = open.filter((c) => listPrice(c) != null)
        .sort((a, b) => a.setName.localeCompare(b.setName) || a.number.localeCompare(b.number, undefined, { numeric: true }) || a.variant.localeCompare(b.variant));
      const copies = list.reduce((n, c) => n + free(c), 0), total = list.reduce((n, c) => n + listPrice(c) * free(c), 0), unpriced = open.length - list.length;
      $('#mkInfo').textContent = `The file lists what is for sale right now: ${copies} ${copies === 1 ? 'copy' : 'copies'} of ${list.length} ${list.length === 1 ? 'card' : 'cards'}, ${money(total)}. Cards marked Keep and reserved copies are left out.`
        + (unpriced ? ` ${unpriced} without a price ${unpriced === 1 ? 'is' : 'are'} left out too.` : '') + ' Check condition and language below before you download.';
      if (!list.length) { $('#mkList').innerHTML = '<div class="empty"><b>Nothing to list</b>Cards show up here when they are for sale and have a price.</div>'; return; }
      const dl = LANGS[S.lang] ? S.lang : 'en';
      $('#mkList').innerHTML = `<div class="rows"><div class="row mrow head"><span></span><span>Card</span><span>Copies</span><span>Price</span><span>Condition</span><span>Language</span><span></span></div>${list.map((c) => `<div class="row mrow" data-id="${esc(c.id)}">
          ${thumb(c)}
          <div class="txt"><b>${esc(c.name)}</b><span>${esc(c.setName)} ${esc(num(c))} · ${esc(VARIANTS[c.variant])}</span></div>
          <div class="cell"><small>Copies</small>${free(c)}</div>
          <div class="cell"><small>Price</small>${esc(money(listPrice(c)))}</div>
          <div class="cell"><small>Condition</small><select class="field" data-f="condition" aria-label="Condition">${opts(CONDS, c.condition || 'nm')}</select></div>
          <div class="cell"><small>Language</small><select class="field" data-f="lang" aria-label="Language">${opts(LANGS, c.lang || dl)}</select></div>
          <a class="btn ghost small" target="_blank" rel="noopener noreferrer" href="https://www.cardmarket.com/it/Pokemon/Products/Search?searchString=${encodeURIComponent(c.name)}">Cardmarket</a>
        </div>`).join('')}</div>`;
    },
  };

  /* ── visits ──────────────────────────────── */
  let V = null, vAt = 0, vLan = false;
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const SRC = { vinted: 'Vinted', '': 'Direct link or app' };
  const srcName = (s) => SRC[s] ?? s;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const visitsView = {
    html: () => `<section class="panel">
        <h2>Visits</h2>
        <p class="hint">A visitor is one device on one day. No cookie and no address is stored. Put <code>?da=vinted</code> at the end of the link in your Vinted profile to tell those visitors apart: the Vinted app does not say where a visitor comes from.</p>
        <div class="tiles" id="viTiles"></div>
        <div class="bars" id="viBars"></div>
        <label class="check"><input type="checkbox" id="viLan"> Count visits from my own network too</label>
      </section>
      <div class="vcols"><section class="panel"><h2>Where they come from</h2><div id="viSrc"></div></section><section class="panel"><h2>Pages</h2><div id="viPages"></div></section></div>
      <div id="viList"></div>`,
    update() {
      if (Date.now() - vAt > 30000) {
        vAt = Date.now();
        api('GET', 'visits').then((r) => { V = r.visits; if (ui.tab === 'visits') visitsView.update(); }).catch((e) => toast(e.message, true));
      }
      const box = $('#viLan'); box.checked = vLan; box.onchange = () => { vLan = box.checked; visitsView.update(); };
      if (!V) { $('#viTiles').textContent = 'Loading…'; return; }
      const all = V.filter((v) => vLan || !v.lan);
      // one entry per visitor and day
      const people = new Map();
      for (const v of all) {
        const t = new Date(v.t);
        let p = people.get(v.who);
        if (!p) people.set(v.who, p = { first: t, last: t, day: dayKey(t), src: '', dev: v.dev, lan: v.lan, pages: [], views: 0, copied: 0, vinted: false });
        if (t > p.last) p.last = t;
        if (!p.src) p.src = v.src || v.ref || '';
        if (v.kind === 'view') { p.views++; if (v.page && p.pages[p.pages.length - 1] !== v.page) p.pages.push(v.page); }
        if (v.kind === 'copy') p.copied = Math.max(p.copied, v.n || 1);
        if (v.kind === 'vinted') p.vinted = true;
      }
      const list = [...people.values()];
      const since = (days) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - days + 1); return list.filter((p) => p.last >= d); };
      const tile = (label, ps, extra) => `<div class="tile"><small>${label}</small><b>${ps.length}</b><span>${extra ?? plural(ps.reduce((n, p) => n + p.views, 0), 'page view', 'page views')}</span></div>`;
      const month = since(30), fromVinted = month.filter((p) => p.src.includes('vinted')), copied = month.filter((p) => p.copied);
      $('#viTiles').innerHTML = tile('Today', since(1)) + tile('Last 7 days', since(7)) + tile('Last 30 days', month)
        + tile('From Vinted', fromVinted, 'visitors in 30 days') + tile('Copied a request', copied, 'visitors in 30 days');
      const days = [...Array(30)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 29 + i); return d; });
      const perDay = days.map((d) => list.filter((p) => p.day === dayKey(d)).length), top = Math.max(1, ...perDay);
      $('#viBars').innerHTML = days.map((d, i) => `<div class="bar" title="${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${plural(perDay[i], 'visitor', 'visitors')}"><i style="height:${Math.round(perDay[i] / top * 100)}%"></i><small>${i % 5 === 4 || i === 0 ? d.getDate() + '/' + (d.getMonth() + 1) : ''}</small></div>`).join('');
      const tally = (keys) => { const m = new Map(); for (const k of keys) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8); };
      const table = (rows, total) => rows.length ? rows.map(([k, n]) => `<div class="vrow"><span>${esc(k)}</span><i style="width:${Math.round(n / total * 100)}%"></i><b>${n}</b></div>`).join('') : '<p class="hint">Nothing in the last 30 days.</p>';
      $('#viSrc').innerHTML = table(tally(month.map((p) => srcName(p.src))), month.length);
      const views = all.filter((v) => v.kind === 'view' && v.page && new Date(v.t) >= new Date(Date.now() - 30 * 864e5));
      $('#viPages').innerHTML = table(tally(views.map((v) => v.page)), views.length);
      const recent = list.sort((a, b) => b.last - a.last).slice(0, 60);
      $('#viList').innerHTML = recent.length ? `<div class="rows">${recent.map((p) => `<div class="row virow">
          <div class="txt"><b>${esc(p.first.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</b><span>${esc(srcName(p.src))} · ${esc(p.dev || '')}${p.lan ? ' · your network' : ''}</span></div>
          <div class="txt"><span>${esc(p.pages.join(' → ') || '—')}</span><span>${plural(p.views, 'page view', 'page views')}${p.copied ? ` · copied a request for ${plural(p.copied, 'card', 'cards')}` : ''}${p.vinted ? ' · opened Vinted' : ''}</span></div>
        </div>`).join('')}</div>` : `<div class="empty"><b>No visits yet</b>${V.length ? 'Only visits from your own network so far. Tick the box above to see them.' : 'They show up here as soon as someone opens the site.'}</div>`;
    },
  };

  const VIEWS = { cards: cardsView, markets: marketsView, request: requestView, import: importView, showcase: showcaseView, wanted: wantedView, sales: salesView, visits: visitsView };

  /* ── events ──────────────────────────────── */
  const main = $('#main');
  main.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'addForm') {
      const item = { set: setValue(f.set.value), number: f.number.value.trim(), variant: f.variant.value, qty: Math.max(1, parseInt(f.qty.value, 10) || 1) };
      run(async () => {
        const r = await api('POST', 'import', { items: [item] });
        if (!r.results[0].ok) throw new Error(r.results[0].error);
        f.number.value = ''; f.qty.value = 1; $('#addPreview').innerHTML = ''; f.number.focus();
        return r.results[0];
      }, (r) => `Added ${r.card.name}. You now own ${r.newQty}.`);
    } else if (f.id === 'wantForm') {
      run(async () => { const w = await api('POST', 'wanted', { set: setValue(f.set.value), number: f.number.value.trim(), note: f.note.value }); f.number.value = ''; f.note.value = ''; return w; }, (w) => `${w.name} is on your wanted list.`);
    } else if (f.id === 'frameForm') {
      const fr = { name: f.name.value, style: f.style.value, color: f.color.value, pattern: f.pattern.value, cards: [] };
      f.name.value = '';
      editFrames((frames) => { frames.push(fr); }, 'Frame added. Pick its cards below.');
    } else if (f.id === 'showForm') {
      const m = f.card.value.match(/\(([^()]+)\)\s*$/);
      const c = m && card(m[1]);
      if (!c) return toast('Pick a card from the list.', true);
      f.card.value = '';
      saveShown([...shown().filter((id) => id !== c.id), c.id], `${c.name} is in the showcase.`);
    } else if (f.id === 'sellForm') {
      const total = parsePrice(f.total.value);
      if (total == null) return toast('Enter the amount paid.', true);
      const items = reqLines().map(({ c, n }) => ({ id: c.id, qty: n }));
      run(async () => { await api('POST', 'sell', { items, total, kind: f.kind.value, buyer: f.buyer.value, note: f.note.value }); req.clear(); selling = false; const t = $('#reqText'); if (t) t.value = ''; }, 'Sale recorded.');
    }
  });

  main.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    const row = e.target.closest('[data-id]');
    const id = row && row.dataset.id;
    if (step) {
      const field = step.parentElement.dataset.f, d = parseInt(step.dataset.step, 10);
      if (field === 'n') { req.set(id, Math.max(1, (req.get(id) || 1) + d)); update(); return; }
      const c = card(id);
      run(() => api('PATCH', 'cards/' + encodeURIComponent(id), { [field]: (c[field] || 0) + d }));
      return;
    }
    const b = e.target.closest('[data-act]');
    if (b) switch (b.dataset.act) {
      case 'req': if (req.has(id)) req.delete(id); else req.set(id, 1); update(); break;
      case 'del': { const c = card(id); if (confirm(`Delete ${c.name} (${c.setName} ${c.number}) from the collection?`)) run(() => api('DELETE', 'cards/' + encodeURIComponent(id)), 'Card deleted.'); break; }
      case 'drop': req.delete(id); update(); break;
      case 'clearReq': req.clear(); update(); break;
      case 'startSell': selling = true; update(); break;
      case 'cancelSell': selling = false; update(); break;
      case 'reserve': case 'release': {
        const items = reqLines().map(({ c, n }) => ({ id: c.id, qty: n }));
        run(() => api('POST', b.dataset.act, { items }), b.dataset.act === 'reserve' ? 'Cards reserved. Visitors can no longer request them.' : 'Cards released.');
        break;
      }
      case 'doImport': {
        b.disabled = true;
        run(async () => { const r = await api('POST', 'import', { items: checked.items }); checked = null; $('#impText').value = ''; $('#impMsg').textContent = ''; return r; }, (r) => `Added ${r.ok} card entries.`);
        break;
      }
      case 'star': { const ids = shown(); saveShown(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id], ids.includes(id) ? 'Removed from the showcase.' : 'Added to the showcase.'); break; }
      case 'frDel': { const fid = b.closest('.fr').dataset.fid; if (confirm('Delete this frame? The cards stay in your collection.')) editFrames((frames) => { frames.splice(frames.findIndex((x) => x.id === fid), 1); }, 'Frame deleted.'); break; }
      case 'frMove': { const fid = b.closest('.fr').dataset.fid; editFrames((frames) => { const i = frames.findIndex((x) => x.id === fid), j = i + parseInt(b.dataset.d, 10); if (j < 0 || j >= frames.length) return false; [frames[i], frames[j]] = [frames[j], frames[i]]; }); break; }
      case 'frClear': { const fid = b.closest('.fr').dataset.fid, k = +b.closest('.frslot').dataset.k; editFrames((frames) => { frames.find((x) => x.id === fid).cards[k] = ''; }); break; }
      case 'shDrop': saveShown(shown().filter((x) => x !== id), 'Removed from the showcase.'); break;
      case 'shMove': {
        const ids = shown(), i = ids.indexOf(id), j = i + parseInt(b.dataset.d, 10);
        if (i < 0 || j < 0 || j >= ids.length) break;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        saveShown(ids);
        break;
      }
      case 'unwant': run(() => api('DELETE', 'wanted/' + encodeURIComponent(id)), 'Removed.'); break;
      case 'undoSale': if (confirm('Undo this sale and put its cards back in the collection?')) run(() => api('DELETE', 'sales/' + encodeURIComponent(id) + '?restore=1'), 'Sale undone.'); break;
      case 'dropSale': if (confirm('Delete this history entry? The cards stay sold.')) run(() => api('DELETE', 'sales/' + encodeURIComponent(id)), 'Entry deleted.'); break;
    }
    if (e.target.id === 'sync') {
      e.target.disabled = true; e.target.textContent = 'Syncing…';
      run(() => api('POST', 'sync-prices'), (r) => `${r.updated} price${r.updated === 1 ? '' : 's'} changed.`).finally(() => { const s = $('#sync'); if (s) { s.disabled = false; s.textContent = 'Sync prices now'; } });
    } else if (e.target.id === 'copyPrompt') copy(PROMPT, 'Prompt copied.');
    else if (e.target.id === 'reqLoad') {
      const { found, missing } = parseRequest($('#reqText').value);
      for (const [cid, n] of found) req.set(cid, Math.min(n, card(cid).qty));
      $('#reqMsg').textContent = !found.length && !missing.length ? 'No cards found in that text.'
        : `${found.length} card${found.length === 1 ? '' : 's'} loaded` + (missing.length ? `, not in the collection: ${missing.join(', ')}` : '.');
      update();
    } else if (e.target.id === 'impCheck') {
      const btn = e.target, msg = $('#impMsg');
      let items;
      try { items = parseItems($('#impText').value); } catch (err) { msg.textContent = err.message; return; }
      btn.disabled = true; msg.textContent = `Checking ${items.length} rows…`;
      api('POST', 'import', { items, dryRun: true })
        .then((r) => { checked = { items, results: r.results }; msg.textContent = ''; update(); })
        .catch((err) => { msg.textContent = err.message; })
        .finally(() => { btn.disabled = false; });
    }
  });

  // Drag a showcase card onto another to move it there.
  let dragged = null;
  main.addEventListener('dragstart', (e) => { const el = e.target.closest && e.target.closest('.sh'); if (el) { dragged = el.dataset.id; e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); } });
  main.addEventListener('dragend', () => { dragged = null; main.querySelectorAll('.sh.dragging, .sh.over').forEach((el) => el.classList.remove('dragging', 'over')); });
  main.addEventListener('dragover', (e) => {
    const el = e.target.closest('.sh');
    if (!dragged || !el) return;
    e.preventDefault();
    main.querySelectorAll('.sh.over').forEach((x) => x !== el && x.classList.remove('over'));
    el.classList.toggle('over', el.dataset.id !== dragged);
  });
  main.addEventListener('drop', (e) => {
    const el = e.target.closest('.sh');
    if (!dragged || !el || el.dataset.id === dragged) return;
    e.preventDefault();
    const ids = shown(), from = ids.indexOf(dragged);
    ids.splice(from, 1);
    ids.splice(ids.indexOf(el.dataset.id) + (from <= ids.indexOf(el.dataset.id) ? 1 : 0), 0, dragged);
    saveShown(ids);
  });

  main.addEventListener('change', (e) => {
    const box = e.target.closest('.fr');
    if (box) {
      const el = e.target, fid = box.dataset.fid;
      if (el.dataset.ff) editFrames((frames) => {
        const f = frames.find((x) => x.id === fid);
        f[el.dataset.ff] = el.value;
        if (el.dataset.ff === 'style') { f.cards.length = SHAPE_SLOTS[f.style]; f.cards = Array.from(f.cards, (x) => x || ''); }
      });
      else if ('fslot' in el.dataset && el.value.trim()) {
        const m = el.value.match(/\(([^()]+)\)\s*$/), c = m && card(m[1]);
        if (!c) { toast('Pick a card from the list.', true); return; }
        const k = +el.closest('.frslot').dataset.k;
        editFrames((frames) => { frames.find((x) => x.id === fid).cards[k] = c.id; });
      }
      return;
    }
    const el = e.target, row = el.closest('.row[data-id]');
    if (!row || !el.dataset.f) return;
    const path = 'cards/' + encodeURIComponent(row.dataset.id);
    if (el.dataset.f === 'variant') run(() => api('PATCH', path, { variant: el.value }));
    else if (el.dataset.f === 'keep') run(() => api('PATCH', path, { keep: el.checked }));
    else if (el.dataset.f === 'condition' || el.dataset.f === 'lang') run(() => api('PATCH', path, { [el.dataset.f]: el.value }), 'Saved.');
    else if (el.dataset.f === 'price') {
      const v = el.value.trim() === '' ? null : parsePrice(el.value);
      if (el.value.trim() !== '' && v == null) { toast('That is not a price.', true); return; }
      run(() => api('PATCH', path, { price: v }), v == null ? 'Price follows the market again.' : 'Price saved.');
    }
  });

  main.addEventListener('input', (e) => {
    if (e.target.id === 'q') { ui.q = e.target.value; cardsView.update(); return; }
    const f = e.target.closest('#addForm');
    if (f) { clearTimeout(previewTimer); previewTimer = setTimeout(() => previewAdd(f), 350); }
  });
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'thumb' })); }, true);

  /* ── start ───────────────────────────────── */
  async function start() {
    try { S = await api('GET', 'state'); } catch (e) { return; }
    fmt = new Intl.NumberFormat(S.lang || 'it', { style: 'currency', currency: 'EUR' });
    $('#app').hidden = false;
    mount();
    api('GET', 'sets').then((sets) => {
      $('#setlist').innerHTML = sets.sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<option value="${esc(s.name)} (${esc(s.id)})">`).join('');
    }).catch(() => {});
  }
  start();
})();
