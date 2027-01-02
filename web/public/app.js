/* Public, read-only view of the collection. No build step, no dependencies. */
(() => {
  'use strict';

  const I18N = {
    it: {
      title: 'Le carte di {0}', titleAnon: 'Collezione Pokémon',
      summary: '{0} · {1} set', updated: 'aggiornata il {0}',
      card1: '1 carta', cardN: '{0} carte',
      tabCards: 'Carte', tabWanted: 'Cerco', showcase: 'Vetrina', hostIt: 'Vuoi una pagina così per le tue carte? Pokécollection è self-hostabile:', hostLink: 'installalo da GitHub',
      search: 'Cerca per nome o numero', allSets: 'Tutti i set',
      fAll: 'Tutte', fReset: 'Azzera', f_pokemon: 'Pokémon', f_trainer: 'Allenatore', f_energy: 'Energia',
      f_item: 'Strumenti', f_tool: 'Oggetti Pokémon', f_supporter: 'Aiuti', f_stadium: 'Stadi', f_basic: 'Base', f_special: 'Speciali',
      f_grass: 'Erba', f_fire: 'Fuoco', f_water: 'Acqua', f_lightning: 'Lampo', f_psychic: 'Psico', f_fighting: 'Lotta', f_darkness: 'Oscurità', f_metal: 'Metallo', f_dragon: 'Drago', f_colorless: 'Incolore', f_fairy: 'Folletto',
      f_holo: 'Holo', f_reverse: 'Reverse', f_ex: 'ex',
      sortSet: 'Ordina per set', sortNew: 'Aggiunte di recente', sortUp: 'Prezzo crescente', sortDown: 'Prezzo decrescente', sortName: 'Nome',
      normal: 'Normale', holo: 'Holo', reverse: 'Reverse',
      reserved: 'Riservata', keep: 'Non in vendita', ask: 'Prezzo da concordare',
      add: 'Aggiungi alla richiesta', remove: 'Togli', less: 'Una in meno', more: 'Una in più', close: 'Chiudi',
      noneTitle: 'Nessuna carta trovata', noneHint: 'Prova con un altro nome o un altro set.',
      emptyTitle: 'Ancora nessuna carta', emptyHint: 'La collezione è vuota.',
      wantedLead: 'Carte che sto cercando. Se ne hai una, scrivimi su Vinted.',
      wantedEmpty: 'Al momento non cerco nessuna carta.',
      seeRequest: 'Vedi richiesta', request: 'La tua richiesta', total: 'Totale',
      how: 'Copia il messaggio e incollalo nella chat su Vinted. Creo io l\'ordine con queste carte.',
      copy: 'Copia messaggio', copied: 'Messaggio copiato', openVinted: 'Apri Vinted', vinted: 'Profilo Vinted',
      preview: 'Anteprima del messaggio', clear: 'Svuota la richiesta',
      set: 'Set', number: 'Numero', rarity: 'Rarità', version: 'Versione', available: 'Disponibili', noteLabel: 'Note',
      msgHello: 'Ciao! Vorrei queste carte della tua collezione:', msgTotal: 'Totale: {0} ({1})', msgBye: 'Mi prepari l\'ordine? Grazie!', msgAsk: 'prezzo da concordare',
      progress: '{0} di {1}', showMissing: 'Mostra mancanti', hideMissing: 'Nascondi mancanti', missing: 'Manca', complete: 'Completo',
      gone: 'Alcune carte della richiesta non sono più disponibili e sono state tolte.',
      loadError: 'Impossibile caricare la collezione. Riprova tra poco.',
    },
    en: {
      title: '{0}\'s cards', titleAnon: 'Pokémon collection',
      summary: '{0} · {1} sets', updated: 'updated {0}',
      card1: '1 card', cardN: '{0} cards',
      tabCards: 'Cards', tabWanted: 'Wanted', showcase: 'Showcase', hostIt: 'Want a page like this for your cards? Pokécollection is self-hostable:', hostLink: 'get it on GitHub',
      search: 'Search by name or number', allSets: 'All sets',
      fAll: 'All', fReset: 'Reset', f_pokemon: 'Pokémon', f_trainer: 'Trainer', f_energy: 'Energy',
      f_item: 'Items', f_tool: 'Pokémon Tools', f_supporter: 'Supporters', f_stadium: 'Stadiums', f_basic: 'Basic', f_special: 'Special',
      f_grass: 'Grass', f_fire: 'Fire', f_water: 'Water', f_lightning: 'Lightning', f_psychic: 'Psychic', f_fighting: 'Fighting', f_darkness: 'Darkness', f_metal: 'Metal', f_dragon: 'Dragon', f_colorless: 'Colorless', f_fairy: 'Fairy',
      f_holo: 'Holo', f_reverse: 'Reverse', f_ex: 'ex',
      sortSet: 'Sort by set', sortNew: 'Recently added', sortUp: 'Price, low to high', sortDown: 'Price, high to low', sortName: 'Name',
      normal: 'Normal', holo: 'Holo', reverse: 'Reverse',
      reserved: 'Reserved', keep: 'Not for sale', ask: 'Price on request',
      add: 'Add to request', remove: 'Remove', less: 'One less', more: 'One more', close: 'Close',
      noneTitle: 'No cards found', noneHint: 'Try another name or another set.',
      emptyTitle: 'No cards yet', emptyHint: 'This collection is empty.',
      wantedLead: 'Cards I am looking for. If you have one, message me on Vinted.',
      wantedEmpty: 'I am not looking for any card right now.',
      seeRequest: 'View request', request: 'Your request', total: 'Total',
      how: 'Copy the message and paste it into the Vinted chat. I will create the order with these cards.',
      copy: 'Copy message', copied: 'Message copied', openVinted: 'Open Vinted', vinted: 'Vinted profile',
      preview: 'Message preview', clear: 'Clear the request',
      set: 'Set', number: 'Number', rarity: 'Rarity', version: 'Version', available: 'Available', noteLabel: 'Notes',
      msgHello: 'Hi! I would like these cards from your collection:', msgTotal: 'Total: {0} ({1})', msgBye: 'Could you set up the order? Thanks!', msgAsk: 'price on request',
      progress: '{0} of {1}', showMissing: 'Show missing', hideMissing: 'Hide missing', missing: 'Missing', complete: 'Complete',
      gone: 'Some cards in the request are no longer available and were removed.',
      loadError: 'Could not load the collection. Try again shortly.',
    },
  };

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  let L = I18N.it, lang = 'it', fmt = null;
  const t = (k, ...a) => (L[k] ?? I18N.en[k] ?? k).replace(/\{(\d)\}/g, (_, i) => a[i]);
  const money = (v) => fmt.format(v);
  const nCards = (n) => (n === 1 ? t('card1') : t('cardN', n));

  let D = { cards: [], wanted: [] };
  const byId = new Map();
  const cart = new Map(); // card id -> quantity
  const ui = { tab: 'cards', q: '', set: '', sort: 'set', missing: new Set(), cat: '', kind: '', types: new Set(), tags: new Set() };
  const setLists = new Map(); // set id -> every card of the set, loaded when its missing cards are asked for
  const CART_KEY = 'pokecollection.request';

  /* ── request state ───────────────────────── */
  const canAsk = (c) => !c.keep && c.qty > 0;
  const encodeCart = () => [...cart].map(([id, n]) => encodeURIComponent(id) + (n > 1 ? ':' + n : '')).join(',');
  function decodeCart(s) {
    const out = [];
    for (const part of String(s || '').split(',')) {
      if (!part) continue;
      const [id, n] = part.split(':');
      try { out.push([decodeURIComponent(id), Math.max(1, parseInt(n, 10) || 1)]); } catch (e) { /* skip a broken entry */ }
    }
    return out;
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, encodeCart()); } catch (e) { /* private mode */ }
    history.replaceState(null, '', cart.size ? '#r=' + encodeCart() : location.pathname + location.search);
  }
  function loadCart() {
    const m = location.hash.match(/^#r=(.*)$/);
    let saved = '';
    try { saved = localStorage.getItem(CART_KEY) || ''; } catch (e) { /* private mode */ }
    let dropped = false;
    for (const [id, n] of decodeCart(m ? m[1] : saved)) {
      const c = byId.get(id);
      if (c && canAsk(c)) cart.set(id, Math.min(n, c.qty));
      else dropped = true;
    }
    saveCart();
    return { fromLink: !!m, dropped };
  }
  function setQty(id, n) {
    const c = byId.get(id);
    if (!c || !canAsk(c)) return;
    n = Math.min(n, c.qty);
    if (n <= 0) cart.delete(id); else cart.set(id, n);
    saveCart();
    refresh();
  }
  const cartLines = () => [...cart].map(([id, n]) => ({ c: byId.get(id), n })).filter((l) => l.c);
  function cartTotals() {
    let count = 0, sum = 0, unpriced = false;
    for (const { c, n } of cartLines()) {
      count += n;
      if (c.price == null) unpriced = true; else sum += c.price * n;
    }
    return { count, sum, unpriced };
  }

  /* ── text helpers ────────────────────────── */
  const num = (c) => c.number + (c.setTotal ? '/' + c.setTotal : '');
  const img = (c, size) => (c.image ? `${c.image}/${size}.webp` : '');
  const vtag = (c) => (c.variant === 'normal' ? '' : `<span class="vtag ${esc(c.variant)}">${esc(t(c.variant))}</span>`);
  function message() {
    const lines = cartLines().map(({ c, n }) => {
      const price = c.price == null ? t('msgAsk') : money(c.price * n);
      return `• ${n > 1 ? n + '× ' : ''}${c.name} (${c.setName} ${num(c)}${c.variant === 'normal' ? '' : ', ' + t(c.variant)}) ${price}`;
    });
    const { count, sum } = cartTotals();
    return [t('msgHello'), '', ...lines, '', t('msgTotal', money(sum), nCards(count)), '', t('msgBye')].join('\n');
  }

  /* ── rendering ───────────────────────────── */
  function picture(c) {
    const src = img(c, 'low');
    const ph = `<span class="ph"><b>${esc(c.name)}</b>${esc(num(c))}</span>`;
    return src ? `${ph}<img loading="lazy" src="${esc(src)}" alt="${esc(c.name)}">` : ph;
  }
  function tile(c, i) {
    const inCart = cart.get(c.id) || 0;
    const ok = canAsk(c);
    const flag = c.keep ? t('keep') : c.qty === 0 && c.reserved ? t('reserved') : '';
    const control = !ok ? '' : inCart
      ? `<span class="stepper"><button data-act="dec" aria-label="${esc(t('less'))}">−</button><b>${inCart}</b><button data-act="inc" aria-label="${esc(t('more'))}"${inCart >= c.qty ? ' disabled' : ''}>+</button></span>`
      : `<button class="add" data-act="inc" aria-label="${esc(t('add'))}" title="${esc(t('add'))}">+</button>`;
    const price = c.keep ? '' : c.price == null ? `<span class="price ask">${esc(t('ask'))}</span>` : `<span class="price">${esc(money(c.price))}</span>`;
    return `<article class="tile${inCart ? ' picked' : ''}${ok ? '' : ' off'}${c.variant === 'normal' ? '' : ' foil'}" data-id="${esc(c.id)}" style="--i:${Math.min(i || 0, 24)}">
      <button class="pic" data-act="open" aria-label="${esc(c.name)}">${picture(c)}${c.qty > 1 ? `<span class="count">×${c.qty}</span>` : ''}${flag ? `<span class="flag">${esc(flag)}</span>` : ''}</button>
      <div class="meta"><b>${esc(c.name)}</b><span>${esc(ui.sort === 'set' && !ui.q ? '#' + num(c) : c.setName + ' ' + num(c))}${vtag(c)}</span></div>
      <div class="foot">${price || '<span></span>'}${control}</div>
    </article>`;
  }
  const numKey = (c) => { const m = String(c.number).match(/\d+/); return [/^\d/.test(c.number) ? 0 : 1, m ? parseInt(m[0], 10) : 0, c.number]; };
  const cmpNum = (a, b) => { const x = numKey(a), y = numKey(b); return x[0] - y[0] || x[1] - y[1] || String(x[2]).localeCompare(y[2]) || a.variant.localeCompare(b.variant); };
  const byPrice = (dir) => (a, b) => (a.price == null) - (b.price == null) || dir * ((a.price || 0) - (b.price || 0)) || a.name.localeCompare(b.name);

  /* Filters: category first, then what fits it (energy types for Pokémon, kinds for trainers and energies). */
  const CATS = ['pokemon', 'trainer', 'energy'], TYPES = ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal', 'dragon', 'colorless', 'fairy'];
  const KINDS = { trainer: ['item', 'tool', 'supporter', 'stadium'], energy: ['basic', 'special'] };
  const isEx = (c) => /[- ]ex$/i.test(c.name);
  const TAGS = { holo: (c) => c.variant === 'holo', reverse: (c) => c.variant === 'reverse', ex: isEx };
  const filtered = () => ui.cat || ui.kind || ui.types.size || ui.tags.size;
  function matches(c, skip) {
    if (skip !== 'cat' && ui.cat && c.category !== ui.cat) return false;
    if (skip !== 'kind' && ui.kind && c.kind !== ui.kind) return false;
    if (skip !== 'types' && ui.types.size && !(c.types || []).some((x) => ui.types.has(x))) return false;
    if (skip !== 'tags') for (const g of ui.tags) if (!TAGS[g](c)) return false;
    return true;
  }
  function visibleCards() {
    const q = fold(ui.q).trim();
    return D.cards.filter((c) => (!ui.set || c.set === ui.set) && matches(c) && (!q || fold(c.name).includes(q) || fold(c.number) === q.replace(/^#/, '') || fold(c.setName).includes(q)));
  }
  function renderFilters() {
    const box = $('#filters'), pool = D.cards.filter((c) => !ui.set || c.set === ui.set);
    if (!D.cards.some((c) => c.category)) { box.hidden = true; return; } // nothing classified yet
    box.hidden = false;
    const chip = (group, value, label, n, extra = '') => `<button class="chip${extra}" data-f="${group}" data-v="${value}" aria-pressed="${group === 'types' ? ui.types.has(value) : group === 'tags' ? ui.tags.has(value) : ui[group] === value}">${group === 'types' ? `<i class="ty ty-${value}"></i>` : ''}${esc(label)}${n == null ? '' : `<small>${n}</small>`}</button>`;
    const count = (skip, fn) => pool.filter((c) => matches(c, skip) && fn(c)).length;
    let rows = `<div class="chips">${chip('cat', '', t('fAll'), pool.length)}${CATS.filter((k) => pool.some((c) => c.category === k)).map((k) => chip('cat', k, t('f_' + k), pool.filter((c) => c.category === k && [...ui.tags].every((g) => TAGS[g](c))).length)).join('')}
      <span class="sep"></span>${Object.keys(TAGS).filter((g) => pool.some(TAGS[g])).map((g) => chip('tags', g, t('f_' + g))).join('')}
      ${filtered() ? `<button class="chip clear" data-f="reset">${esc(t('fReset'))}</button>` : ''}</div>`;
    if (ui.cat === 'pokemon' || !ui.cat) {
      const have = TYPES.filter((k) => pool.some((c) => (c.types || []).includes(k)));
      if (have.length > 1) rows += `<div class="chips">${have.map((k) => chip('types', k, t('f_' + k), null, ' type')).join('')}</div>`;
    }
    if (KINDS[ui.cat]) {
      const have = KINDS[ui.cat].filter((k) => pool.some((c) => c.category === ui.cat && c.kind === k));
      if (have.length > 1) rows += `<div class="chips">${have.map((k) => chip('kind', k, t('f_' + k), count('kind', (c) => c.kind === k))).join('')}</div>`;
    }
    box.innerHTML = rows;
  }
  function setFilter(b) {
    const f = b.dataset.f, v = b.dataset.v;
    if (f === 'reset') { ui.cat = ui.kind = ''; ui.types.clear(); ui.tags.clear(); }
    else if (f === 'cat') { ui.cat = v; ui.kind = ''; if (v && v !== 'pokemon') ui.types.clear(); }
    else if (f === 'kind') ui.kind = ui.kind === v ? '' : v;
    else if (f === 'types') { ui.types.has(v) ? ui.types.delete(v) : ui.types.add(v); if (ui.types.size && ui.cat !== 'pokemon') { ui.cat = 'pokemon'; ui.kind = ''; } }
    else if (f === 'tags') ui.tags.has(v) ? ui.tags.delete(v) : ui.tags.add(v);
    refresh(true);
  }
  function renderCards() {
    const list = visibleCards();
    if (!D.cards.length) return `<div class="empty"><b>${esc(t('emptyTitle'))}</b>${esc(t('emptyHint'))}</div>`;
    if (!list.length) return `<div class="empty"><b>${esc(t('noneTitle'))}</b>${esc(t('noneHint'))}</div>`;
    if (ui.sort !== 'set') {
      const sorters = { up: byPrice(1), down: byPrice(-1), name: (a, b) => a.name.localeCompare(b.name) || cmpNum(a, b), new: (a, b) => b.order - a.order };
      return `<div class="grid" style="margin-top:16px">${list.sort(sorters[ui.sort]).map(tile).join('')}</div>`;
    }
    const q = fold(ui.q).trim();
    const groups = new Map();
    for (const c of list) (groups.get(c.set) || groups.set(c.set, []).get(c.set)).push(c);
    const ordered = [...groups.values()].sort((a, b) => String(b[0].setDate || '').localeCompare(String(a[0].setDate || '')) || a[0].setName.localeCompare(b[0].setName));
    const logo = (c) => (c.image ? `<img src="${esc(c.image.replace(/\/[^/]+$/, '/logo.png'))}" alt="">` : '');
    return ordered.map((g) => {
      const c = g[0], p = progress(c.set), open = ui.missing.has(c.set) && setLists.has(c.set);
      const ghosts = open ? missingCards(c.set).filter((m) => !q || fold(m.name).includes(q) || fold(m.number) === q.replace(/^#/, '')) : [];
      const tiles = g.map((x) => [x, tile]).concat(ghosts.map((m) => [m, ghost])).sort((x, y) => cmpNum(x[0], y[0]));
      const bar = !p ? '' : `<div class="prog${p.have >= p.total ? ' full' : ''}" role="img" aria-label="${esc(t('progress', p.have, p.total))}">
          <div class="track"><i style="width:${Math.min(100, (p.have / p.total) * 100).toFixed(1)}%"></i></div>
          <span><b>${p.have}</b> / ${p.total}</span>
          ${p.have >= p.total ? `<em>${esc(t('complete'))}</em>` : `<button class="link" data-act="missing" data-set="${esc(c.set)}" aria-pressed="${open}">${esc(t(open ? 'hideMissing' : 'showMissing'))}</button>`}
        </div>`;
      return `<section class="setblock"><div class="sethead">${logo(c)}<div class="setname"><h2>${esc(c.setName)}</h2><span>${esc(nCards(g.reduce((s, x) => s + Math.max(x.qty, 1), 0)))}</span></div>${bar}</div>
      <div class="grid">${tiles.map(([x, fn], i) => fn(x, i)).join('')}</div></section>`;
    }).join('');
  }
  // Progress counts the numbered cards of the main set: the 182 in "125/182".
  const mainNo = (n, total) => (/^\d+$/.test(n) && +n >= 1 && +n <= total ? +n : 0);
  function progress(set) {
    const mine = D.cards.filter((c) => c.set === set);
    const total = mine[0] && mine[0].setTotal;
    if (!total) return null;
    return { total, have: new Set(mine.map((c) => mainNo(c.number, total)).filter(Boolean)).size };
  }
  function missingCards(set) {
    const mine = D.cards.filter((c) => c.set === set), total = mine[0].setTotal;
    const have = new Set(mine.map((c) => mainNo(c.number, total)));
    return setLists.get(set).filter((m) => mainNo(m.number, total) && !have.has(mainNo(m.number, total)))
      .map((m) => ({ ...m, variant: '', setTotal: total }));
  }
  function ghost(m, i) {
    return `<article class="tile ghost" style="--i:${Math.min(i || 0, 24)}">
      <div class="pic" title="${esc(t('missing'))}">${picture(m)}</div>
      <div class="meta"><b>${esc(m.name)}</b><span>#${esc(num(m))}</span></div>
    </article>`;
  }
  async function toggleMissing(set) {
    if (ui.missing.delete(set)) return refresh();
    ui.missing.add(set);
    if (!setLists.has(set)) {
      try {
        const r = await fetch('api/sets/' + encodeURIComponent(set));
        if (!r.ok) throw new Error(r.status);
        setLists.set(set, (await r.json()).cards);
      } catch (e) {
        ui.missing.delete(set);
        return toast(t('loadError'), true);
      }
    }
    refresh();
  }
  function renderWanted() {
    if (!D.wanted.length) return `<div class="empty">${esc(t('wantedEmpty'))}</div>`;
    return `<p class="lead">${esc(t('wantedLead'))}</p><div class="grid">${D.wanted.map((w) => `<article class="tile">
      <div class="pic">${picture(w)}</div>
      <div class="meta"><b>${esc(w.name)}</b><span>${esc(w.setName + ' ' + num(w))}</span>${w.note ? `<span>${esc(w.note)}</span>` : ''}</div>
    </article>`).join('')}</div>`;
  }
  function renderTabs() {
    const tabs = [['cards', t('tabCards'), D.cards.reduce((s, c) => s + Math.max(c.qty, c.reserved ? 1 : 0, c.keep ? 1 : 0), 0)], ['wanted', t('tabWanted'), D.wanted.length]];
    $('#tabs').innerHTML = tabs.map(([id, label, n]) => `<button class="tab" role="tab" data-tab="${id}" aria-selected="${ui.tab === id}">${esc(label)}<small>${n}</small></button>`).join('');
  }
  function renderCartbar() {
    const { count, sum, unpriced } = cartTotals();
    const bar = $('#cartbar');
    bar.hidden = !count || !$('#drawer').hidden;
    if (count) bar.innerHTML = `<span>${esc(nCards(count))} · ${esc(money(sum))}${unpriced ? ' +' : ''}</span><i>${esc(t('seeRequest'))}</i>`;
  }
  function renderDrawer() {
    const d = $('#drawer');
    if (d.hidden) return;
    const lines = cartLines();
    if (!lines.length) return closeDrawer();
    const { count, sum, unpriced } = cartTotals();
    const open = d.querySelector('details')?.open;
    d.innerHTML = `<header><h2>${esc(t('request'))}</h2><button class="x" data-act="close" aria-label="${esc(t('close'))}">×</button></header>
      <div class="lines">${lines.map(({ c, n }) => `<div class="line" data-id="${esc(c.id)}">
        ${img(c, 'low') ? `<img src="${esc(img(c, 'low'))}" alt="">` : '<span class="thumb"></span>'}
        <div class="txt"><b>${esc(c.name)}</b><span>${esc(c.setName + ' ' + num(c))}${vtag(c)}</span></div>
        <div class="side"><span class="price">${c.price == null ? esc(t('ask')) : esc(money(c.price * n))}</span>
          <span class="stepper"><button data-act="dec" aria-label="${esc(t('less'))}">−</button><b>${n}</b><button data-act="inc" aria-label="${esc(t('more'))}"${n >= c.qty ? ' disabled' : ''}>+</button></span></div>
      </div>`).join('')}</div>
      <footer>
        <div class="total"><span>${esc(t('total'))} <small>${esc(nCards(count))}</small></span><span>${esc(money(sum))}${unpriced ? ' +' : ''}</span></div>
        <p class="how">${esc(t('how'))}</p>
        <div class="${D.vinted ? 'row2' : ''}"><button class="btn wide" data-act="copy">${esc(t('copy'))}</button>${D.vinted ? `<a class="btn ghost" href="${esc(D.vinted)}" target="_blank" rel="noopener">${esc(t('openVinted'))}</a>` : ''}</div>
        <details${open ? ' open' : ''}><summary>${esc(t('preview'))}</summary><pre>${esc(message())}</pre></details>
        <button class="linkbtn" data-act="clear">${esc(t('clear'))}</button>
      </footer>`;
  }
  // animate is true when the list itself changes, false for request updates.
  function refresh(animate) {
    $('#main').classList.toggle('fresh', !!animate);
    renderTabs();
    $('#bar').hidden = ui.tab !== 'cards' || !D.cards.length;
    if (!$('#bar').hidden) renderFilters();
    $('#main').innerHTML = ui.tab === 'cards' ? renderCards() : renderWanted();
    renderCartbar();
    renderDrawer();
  }

  /* ── drawer, detail, toast ───────────────── */
  function openDrawer() { $('#drawer').hidden = false; $('#scrim').hidden = false; document.body.style.overflow = 'hidden'; renderDrawer(); renderCartbar(); }
  function closeDrawer() { $('#drawer').hidden = true; $('#scrim').hidden = true; document.body.style.overflow = ''; renderCartbar(); }
  function openDetail(id) {
    const c = byId.get(id);
    if (!c) return;
    const dlg = $('#detail');
    const inCart = cart.get(id) || 0;
    const status = c.keep ? t('keep') : c.qty === 0 ? t('reserved') : String(c.qty);
    dlg.dataset.id = id;
    dlg.innerHTML = `<div class="detail-in">
      <button class="x" data-act="close" aria-label="${esc(t('close'))}">×</button>
      <div class="big pic${c.variant === 'normal' ? '' : ' foil'}">${img(c, 'high') ? `<img src="${esc(img(c, 'high'))}" alt="${esc(c.name)}">` : ''}</div>
      <div>
        <h2>${esc(c.name)}</h2>
        <dl class="facts">
          <dt>${esc(t('set'))}</dt><dd>${esc(c.setName)}</dd>
          <dt>${esc(t('number'))}</dt><dd>${esc(num(c))}</dd>
          ${c.rarity ? `<dt>${esc(t('rarity'))}</dt><dd>${esc(c.rarity)}</dd>` : ''}
          <dt>${esc(t('version'))}</dt><dd>${esc(t(c.variant))}</dd>
          <dt>${esc(t('available'))}</dt><dd>${esc(status)}</dd>
          ${c.note ? `<dt>${esc(t('noteLabel'))}</dt><dd>${esc(c.note)}</dd>` : ''}
        </dl>
        ${c.keep ? '' : `<div class="bigprice">${c.price == null ? esc(t('ask')) : esc(money(c.price))}</div>`}
        ${canAsk(c) ? `<div class="acts">${inCart
          ? `<span class="stepper"><button data-act="dec" aria-label="${esc(t('less'))}">−</button><b>${inCart}</b><button data-act="inc" aria-label="${esc(t('more'))}"${inCart >= c.qty ? ' disabled' : ''}>+</button></span><button class="btn ghost" data-act="request">${esc(t('seeRequest'))}</button>`
          : `<button class="btn" data-act="inc">${esc(t('add'))}</button>`}</div>` : ''}
      </div></div>`;
    if (!dlg.open) dlg.showModal();
  }
  let toastTimer;
  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg; el.className = 'toast' + (bad ? ' bad' : ''); el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }
  // track tells the server about a visit. No cookie: the server counts visitors with a hash that changes every day.
  function track(kind, n) {
    try {
      const q = new URLSearchParams(location.search);
      const src = q.get('da') || q.get('from') || q.get('ref') || q.get('utm_source') || '';
      fetch('api/visit', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, page: location.pathname, ref: document.referrer, src, n }) }).catch(() => {});
    } catch (e) { /* stats must never break the page */ }
  }
  async function copyMessage() {
    track('copy', [...cart.values()].reduce((a, b) => a + b, 0));
    const text = message();
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast(t('copied'));
  }

  /* ── hero and motion ─────────────────────── */
  // The three most valuable cards on offer, fanned out in the hero.
  function renderFan() {
    const best = D.cards.filter((c) => c.image).sort((a, b) => canAsk(b) - canAsk(a) || (b.price || 0) - (a.price || 0)).slice(0, 3);
    const order = best.length === 3 ? [best[1], best[0], best[2]] : best;
    $('#fan').innerHTML = order.map((c, i) => `<button class="fancard f${best.length === 1 ? 1 : i}" data-id="${esc(c.id)}" aria-label="${esc(c.name)}"><span class="fc"><img src="${esc(img(c, 'low'))}" alt=""></span></button>`).join('');
    $('#fan').hidden = !best.length;
  }
  function motion() {
    const hero = $('#hero');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // The hero eases towards the pointer and the scroll position instead of jumping to them.
    const cur = { x: 0, y: 0, s: 0 }, to = { x: 0, y: 0, s: 0 };
    let raf = 0;
    const step = () => {
      let moving = false;
      for (const k in cur) {
        const d = to[k] - cur[k];
        if (Math.abs(d) > (k === 's' ? 0.3 : 0.002)) { cur[k] += d * (k === 's' ? 0.18 : 0.07); moving = true; } else cur[k] = to[k];
      }
      hero.style.setProperty('--mx', cur.x.toFixed(4));
      hero.style.setProperty('--my', cur.y.toFixed(4));
      hero.style.setProperty('--sy', cur.s.toFixed(1));
      raf = moving ? requestAnimationFrame(step) : 0;
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(step); };
    hero.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const r = hero.getBoundingClientRect();
      to.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      to.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      go();
    });
    hero.addEventListener('pointerleave', () => { to.x = 0; to.y = 0; go(); });
    addEventListener('scroll', () => { to.s = Math.min(scrollY, hero.offsetHeight); go(); }, { passive: true });
    // Cards tilt towards the pointer and catch the light.
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest && e.target.closest('.pic, .fancard');
      if (!el || e.pointerType === 'touch' || el.closest('.ghost')) return;
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.classList.add('tilting');
      el.style.setProperty('--rx', ((0.5 - y) * 16).toFixed(2) + 'deg');
      el.style.setProperty('--ry', ((x - 0.5) * 16).toFixed(2) + 'deg');
      el.style.setProperty('--px', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--py', (y * 100).toFixed(1) + '%');
    });
    document.addEventListener('pointerout', (e) => {
      const el = e.target.closest && e.target.closest('.pic, .fancard');
      if (!el || el.contains(e.relatedTarget)) return;
      el.classList.remove('tilting');
      el.style.removeProperty('--rx'); el.style.removeProperty('--ry');
    });
  }

  /* ── events ──────────────────────────────── */
  function act(e, scope) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = (b.closest('[data-id]') || scope).dataset.id;
    const n = cart.get(id) || 0;
    switch (b.dataset.act) {
      case 'open': openDetail(id); break;
      case 'missing': toggleMissing(b.dataset.set); return;
      case 'inc': setQty(id, n + 1); break;
      case 'dec': setQty(id, n - 1); break;
      case 'copy': copyMessage(); break;
      case 'clear': cart.clear(); saveCart(); refresh(); break;
      case 'close': scope.id === 'detail' ? scope.close() : closeDrawer(); break;
      case 'request': scope.close(); openDrawer(); break;
    }
    if (scope.id === 'detail' && scope.open && (b.dataset.act === 'inc' || b.dataset.act === 'dec')) openDetail(id);
  }
  function bind() {
    $('#main').addEventListener('click', (e) => act(e, $('#main')));
    $('#drawer').addEventListener('click', (e) => { if (e.target.closest('a.btn[target]')) track('vinted'); act(e, $('#drawer')); });
    $('#detail').addEventListener('click', (e) => { if (e.target === $('#detail')) $('#detail').close(); else act(e, $('#detail')); });
    $('#fan').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) openDetail(b.dataset.id); });
    motion();
    $('#scrim').addEventListener('click', closeDrawer);
    $('#cartbar').addEventListener('click', openDrawer);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#drawer').hidden) closeDrawer(); });
    $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { ui.tab = b.dataset.tab; refresh(true); } });
    $('#q').addEventListener('input', (e) => { ui.q = e.target.value; refresh(true); });
    $('#set').addEventListener('change', (e) => { ui.set = e.target.value; refresh(true); });
    $('#filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) setFilter(b); });
    $('#sort').addEventListener('change', (e) => { ui.sort = e.target.value; refresh(true); });
    // A missing image falls back to the name placeholder underneath it.
    document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
    new IntersectionObserver(([en]) => $('#bar').classList.toggle('stuck', en.intersectionRatio < 1), { threshold: 1, rootMargin: '-1px 0px 0px 0px' }).observe($('#bar'));
  }

  /* ── start ───────────────────────────────── */
  function setup() {
    lang = I18N[D.lang] ? D.lang : 'en';
    L = I18N[lang];
    fmt = new Intl.NumberFormat(lang, { style: 'currency', currency: 'EUR' });
    document.documentElement.lang = lang;
    D.cards.forEach((c, i) => { c.order = i; byId.set(c.id, c); });

    const title = D.owner ? t('title', D.owner) : t('titleAnon');
    document.title = title;
    $('#title').innerHTML = D.owner ? esc(t('title', '\u0001')).replace('\u0001', `<em>${esc(D.owner)}</em>`) : esc(title);
    $('#eyebrow').textContent = D.owner ? t('titleAnon') : '';
    renderFan();
    const copies = D.cards.reduce((s, c) => s + Math.max(c.qty, 1), 0);
    const sets = new Map(D.cards.map((c) => [c.set, c]));
    const when = D.updatedAt ? ' · ' + t('updated', new Date(D.updatedAt).toLocaleDateString(lang, { day: 'numeric', month: 'long' })) : '';
    $('#summary').textContent = D.cards.length ? t('summary', nCards(copies), sets.size) + when : '';
    if (D.vinted) { const a = $('#vinted'); a.href = D.vinted; a.textContent = t('vinted'); a.hidden = false; }
    if (D.cards.some((c) => c.image)) { $('#showcase').textContent = t('showcase'); $('#showcase').hidden = false; }
    if (D.note) { $('#note').textContent = D.note; $('#note').hidden = false; }

    $('#hostIt').textContent = t('hostIt'); $('#hostLink').textContent = t('hostLink');
    $('#q').placeholder = t('search');
    $('#q').setAttribute('aria-label', t('search'));
    const setList = [...sets.values()].sort((a, b) => a.setName.localeCompare(b.setName));
    $('#set').innerHTML = `<option value="">${esc(t('allSets'))}</option>` + setList.map((c) => `<option value="${esc(c.set)}">${esc(c.setName)}</option>`).join('');
    $('#sort').innerHTML = [['set', 'sortSet'], ['new', 'sortNew'], ['up', 'sortUp'], ['down', 'sortDown'], ['name', 'sortName']].map(([v, k]) => `<option value="${v}">${esc(t(k))}</option>`).join('');
  }
  async function start() {
    bind();
    track('view');
    try {
      const r = await fetch('api/collection', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      D = await r.json();
    } catch (e) {
      fmt = new Intl.NumberFormat('it', { style: 'currency', currency: 'EUR' });
      $('#bar').hidden = true;
      $('#main').innerHTML = `<div class="empty">${esc(t('loadError'))}</div>`;
      return;
    }
    setup();
    const { fromLink, dropped } = loadCart();
    refresh(true);
    if (fromLink && cart.size) openDrawer();
    if (dropped) toast(t('gone'));
  }
  start();
})();
