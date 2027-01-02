/* Showcase page: the owner's chosen cards in a binder. No build step, no dependencies. */
(() => {
  'use strict';

  const I18N = {
    it: { hostIt: 'Vuoi una pagina così per le tue carte? Pokécollection è self-hostabile:', hostLink: 'installalo da GitHub', binder: 'Raccoglitore', frames: 'Cornici', title: 'La vetrina di {0}', titleAnon: 'La vetrina', eyebrow: 'Collezione Pokémon', back: 'Tutte le carte', prev: 'Pagina precedente', next: 'Pagina successiva', pages: 'Pagine {0} di {1}', page: 'Pagina {0} di {1}', close: 'Chiudi', holo: 'Holo', reverse: 'Reverse', empty: 'Ancora nessuna carta in vetrina.', loadError: 'Impossibile caricare la vetrina. Riprova tra poco.' },
    en: { hostIt: 'Want a page like this for your cards? Pokécollection is self-hostable:', hostLink: 'get it on GitHub', binder: 'Binder', frames: 'Frames', title: '{0}\'s showcase', titleAnon: 'Showcase', eyebrow: 'Pokémon collection', back: 'All cards', prev: 'Previous page', next: 'Next page', pages: 'Pages {0} of {1}', page: 'Page {0} of {1}', close: 'Close', holo: 'Holo', reverse: 'Reverse', empty: 'No cards in the showcase yet.', loadError: 'Could not load the showcase. Try again shortly.' },
  };
  const PER = 9; // pockets on a page
  // Where each card sits in a frame shape: centre x and y, width (all in % of the board), rotation.
  const SLOTS = {
    single: [[50, 50, 66, 0]],
    trio: [[22, 53, 24, -5], [50, 48, 27, 0], [78, 53, 24, 5]],
    diamond: [[50, 26, 19, 0], [27, 50, 19, 0], [73, 50, 19, 0], [50, 74, 19, 0]],
    ball: [[30, 52, 25, -10], [50, 48, 27, 0], [70, 52, 25, 10]],
    poster: [[18.5, 28.5, 20, 0], [39.5, 28.5, 20, 0], [18.5, 71.5, 20, 0], [39.5, 71.5, 20, 0]], // four cards edge to edge, title beside them
    shield: [[24, 25, 21, 0], [50, 25, 21, 0], [76, 25, 21, 0], [37, 60, 21, 0], [63, 60, 21, 0]],
  };
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = matchMedia('(max-width: 820px)');

  let L = I18N.it;
  const t = (k, ...a) => (L[k] ?? k).replace(/\{(\d)\}/g, (_, i) => a[i]);
  let cards = [], byId = new Map(), frames = [];
  let at = 0;        // index of the first page on screen
  let busy = false;

  const step = () => (narrow.matches ? 1 : 2);
  const pageCount = () => { const n = Math.max(1, Math.ceil(cards.length / PER)); return narrow.matches ? n : n + (n % 2); };

  const cardHTML = (c, k) => `<button class="card${c.variant === 'normal' ? '' : ' foil'}" data-id="${esc(c.id)}" aria-label="${esc(c.name)}" style="--i:${k}">
          <img src="${esc(c.image)}/low.webp" srcset="${esc(c.image)}/low.webp 245w, ${esc(c.image)}/high.webp 600w" sizes="(max-width: 820px) 28vw, 170px" alt="" draggable="false"></button>`;
  // Motifs for the mounts and medallions, drawn in a 24 × 24 box.
  const MOTIF = {
    stars: 'M12 2l2.9 6.6 7.1.7-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7z',
    sparkles: 'M12 2c.8 5.5 4.5 9.2 10 10-5.5.8-9.2 4.500-10 10-.8-5.500-4.500-9.200-10-10 5.500-.8 9.200-4.500 10-10z',
    bolts: 'M13.5 2 5 13.500h5L8.500 22 19 9.500h-5.500z',
    flames: 'M12 2c1 3.500 5.500 6 5.500 11.500a5.500 5.500 0 0 1-11 0c0-2.200 1-3.600 2.200-5 .2 1.600.9 2.500 2 2.900C10.200 8.500 10.800 5 12 2z',
    drops: 'M12 2.500c3 4.200 6.500 7.600 6.500 11.500a6.500 6.500 0 0 1-13 0c0-3.900 3.500-7.300 6.500-11.500z',
    leaves: 'M4 20C4 10 10 4 20 4c0 10-6 16-16 16z',
    hearts: 'M12 21s-8.500-5.200-8.500-11.200A4.600 4.600 0 0 1 12 7a4.600 4.600 0 0 1 8.500 2.800C20.500 15.800 12 21 12 21z',
    moons: 'M20.500 14.500A9 9 0 1 1 9.500 3.500a7.200 7.200 0 0 0 11 11z',
    rings: 'M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19zm0 5.500a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  };
  const AUTO = { gold: 'stars', silver: 'sparkles', crimson: 'flames', emerald: 'leaves', violet: 'moons', azure: 'drops', rose: 'hearts', night: 'stars' };
  const svgUrl = (inner, box) => `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${inner}</svg>`).replace(/'/g, '%27')}')`;
  const CORNER = svgUrl('<g fill="none" stroke="#000" stroke-linecap="round"><path d="M3 44V17C3 9 9 3 17 3h27" stroke-width="2.400"/><path d="M10 44V21c0-6 5-11 11-11h23" stroke-width="1.100"/><path d="M17 30c0-7 6-13 13-13" stroke-width="1.100"/></g><circle cx="12.500" cy="12.500" r="2.600"/><circle cx="30" cy="30" r="1.600"/>', 48);
  function wallHTML() {
    return frames.map((f, n) => {
      const d = MOTIF[f.pattern] || MOTIF[AUTO[f.color]] || MOTIF.stars;
      const tile = svgUrl(`<path d="${d}" transform="translate(4 5) scale(.66)"/><path d="${d}" transform="translate(29 27) rotate(16 6 6) scale(.44)"/><circle cx="37" cy="9" r="1.400"/><circle cx="11" cy="37" r="1.100"/><circle cx="24" cy="22" r=".8"/>`, 48);
      const poster = f.style === 'poster';
      const corners = ['single', 'trio', 'poster'].includes(f.style) ? (poster ? ['tr', 'br'] : ['tl', 'tr', 'bl', 'br']).map((c) => `<i class="corner ${c}"></i>`).join('') : '';
      return `<figure class="frame f-${esc(f.style)} c-${esc(f.color)}" style="--n:${n};--pat:${tile};--emb:${svgUrl(`<path d="${d}"/>`, 24)};--corner:${CORNER}">
        <div class="board"><div class="rim"></div><div class="lip"></div><div class="mat"><i class="pat"></i>${poster ? '<i class="wm"></i>' : ''}</div>${corners}${SLOTS[f.style].map(([x, y, w, r], k) => {
          const c = byId.get(f.cards[k]);
          return `<div class="slot${c ? '' : ' open'}" style="--x:${x}%;--y:${y}%;--sw:${w}%;--r:${r}deg">${c && c.image ? cardHTML(c, k) : ''}</div>`;
        }).join('')}${poster && f.name ? `<p class="ptitle">${esc(f.name)}</p>` : ''}<i class="medal"></i><i class="spark s1"></i><i class="spark s2"></i><i class="spark s3"></i></div>
        <figcaption>${poster ? '' : esc(f.name || '')}</figcaption>
      </figure>`;
    }).join('');
  }
  function mode(m, push) {
    const on = m === 'frames' && frames.length > 0;
    document.body.classList.toggle('frames', on);
    $('#wall').hidden = !on;
    if (on && !$('#wall').innerHTML) $('#wall').innerHTML = wallHTML();
    document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'frames') === on)));
    if (push) history.replaceState(null, '', on ? '#cornici' : location.pathname + location.search);
  }

  function pageHTML(i) {
    let h = '';
    for (let k = 0; k < PER; k++) {
      const c = i >= 0 ? cards[i * PER + k] : null;
      h += c ? `<div class="pocket">${cardHTML(c, k)}</div>`
        : '<div class="pocket"></div>';
    }
    return h;
  }
  function show() {
    const n = pageCount(), s = step();
    at = Math.min(at - (at % s), n - s);
    $('#pl').innerHTML = pageHTML(at);
    $('#pr').innerHTML = pageHTML(s === 2 ? at + 1 : at);
    status();
  }
  function status() {
    const n = pageCount(), s = step();
    const many = n > s;
    $('#prev').hidden = $('#next').hidden = !many;
    $('#prev').disabled = at === 0;
    $('#next').disabled = at + s >= n;
    $('#where').textContent = !many ? '' : s === 2 ? t('pages', `${at + 1}–${at + 2}`, n) : t('page', at + 1, n);
  }

  // turn flips one leaf over: its front is the page leaving, its rear the page arriving.
  function turn(dir) {
    const s = step(), n = pageCount(), to = at + dir * s;
    if (busy || to < 0 || to >= n) return;
    if (still) { at = to; show(); return; }
    busy = true;
    const leaf = $('#leaf'), pl = $('#pl'), pr = $('#pr');
    $('#book').classList.add('turned');
    let done;
    if (s === 2 && dir > 0) {
      $('#lf').className = 'page face front right'; $('#lf').innerHTML = pageHTML(at + 1);
      $('#lb').className = 'page face rear left'; $('#lb').innerHTML = pageHTML(at + 2);
      pr.innerHTML = pageHTML(at + 3);
      leaf.className = 'leaf next';
      done = () => { pl.innerHTML = pageHTML(to); };
    } else if (s === 2) {
      $('#lf').className = 'page face front left'; $('#lf').innerHTML = pageHTML(at);
      $('#lb').className = 'page face rear right'; $('#lb').innerHTML = pageHTML(at - 1);
      pl.innerHTML = pageHTML(at - 2);
      leaf.className = 'leaf prev';
      done = () => { pr.innerHTML = pageHTML(to + 1); };
    } else {
      // One page on screen: the leaf swings away to the left, or back in from there.
      $('#lf').className = 'page face front right'; $('#lf').innerHTML = pageHTML(dir > 0 ? at : to);
      $('#lb').className = 'page face rear right'; $('#lb').innerHTML = pageHTML(-1);
      if (dir > 0) pr.innerHTML = pageHTML(to);
      leaf.className = dir > 0 ? 'leaf next' : 'leaf next back';
      done = () => { pr.innerHTML = pageHTML(to); };
    }
    leaf.hidden = false;
    leaf.addEventListener('animationend', function end(e) {
      if (e.target !== leaf) return;
      leaf.removeEventListener('animationend', end);
      done(); at = to; leaf.hidden = true; busy = false; status();
    });
  }

  /* ── one card, up close ──────────────────── */
  function open(id) {
    const c = byId.get(id);
    if (!c) return;
    const big = $('#big');
    big.className = 'big idle' + (c.variant === 'normal' ? '' : ' foil');
    big.style.cssText = '';
    big.innerHTML = `<img src="${esc(c.image)}/low.webp" alt=""><img src="${esc(c.image)}/high.webp" alt="${esc(c.name)}">`;
    const tag = c.variant === 'normal' ? '' : ` · <i>${esc(t(c.variant))}</i>`;
    $('#cap').innerHTML = `<b>${esc(c.name)}</b>${esc(c.setName)} · ${esc(c.number)}${c.setTotal ? '/' + c.setTotal : ''}${tag}`;
    $('#zoom').hidden = false;
    $('#zoomClose').focus();
  }
  function close() { $('#zoom').hidden = true; }

  function bind() {
    $('#prev').addEventListener('click', () => turn(-1));
    $('#next').addEventListener('click', () => turn(1));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      else if ($('#zoom').hidden && e.key === 'ArrowRight') turn(1);
      else if ($('#zoom').hidden && e.key === 'ArrowLeft') turn(-1);
    });
    narrow.addEventListener('change', show);

    const book = $('#book');
    document.addEventListener('click', (e) => { const b = e.target.closest('.card'); if (b && !busy) open(b.dataset.id); });
    $('#modes').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) mode(b.dataset.mode, true); });
    // Swipe to turn the page.
    let x0 = null;
    book.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
    book.addEventListener('pointerup', (e) => { if (x0 != null && Math.abs(e.clientX - x0) > 60) turn(e.clientX < x0 ? 1 : -1); x0 = null; });
    book.addEventListener('pointercancel', () => { x0 = null; });

    // Cards tilt towards the pointer and catch the light.
    const tilt = (el, e, deg) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      el.style.setProperty('--rx', ((0.5 - y) * deg).toFixed(2) + 'deg');
      el.style.setProperty('--ry', ((x - 0.5) * deg).toFixed(2) + 'deg');
      el.style.setProperty('--px', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--py', (y * 100).toFixed(1) + '%');
    };
    if (!still) {
      document.addEventListener('pointermove', (e) => {
        const el = e.target.closest && e.target.closest('.card');
        if (!el || e.pointerType === 'touch' || busy) return;
        el.classList.add('tilting');
        tilt(el, e, 18);
      });
      document.addEventListener('pointerout', (e) => {
        const el = e.target.closest && e.target.closest('.card');
        if (!el || el.contains(e.relatedTarget)) return;
        el.classList.remove('tilting');
        el.style.removeProperty('--rx'); el.style.removeProperty('--ry');
      });
      $('#zoom').addEventListener('pointermove', (e) => {
        const big = $('#big');
        big.classList.remove('idle');
        // Measure against the card's resting box, so the tilt does not feed back into itself.
        const w = big.offsetWidth, h = big.offsetHeight, cx = innerWidth / 2, r0 = big.getBoundingClientRect(), cy = r0.top + r0.height / 2;
        const x = Math.min(1, Math.max(0, (e.clientX - (cx - w / 2)) / w)), y = Math.min(1, Math.max(0, (e.clientY - (cy - h / 2)) / h));
        big.style.setProperty('--rx', ((0.5 - y) * 26).toFixed(2) + 'deg');
        big.style.setProperty('--ry', ((x - 0.5) * 26).toFixed(2) + 'deg');
        big.style.setProperty('--px', (x * 100).toFixed(1) + '%');
        big.style.setProperty('--py', (y * 100).toFixed(1) + '%');
      });
    }
    $('#zoom').addEventListener('click', (e) => { if (!e.target.closest('.big')) close(); });
    document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.big')) e.target.remove(); }, true);
  }

  // track tells the server about a visit. No cookie: the server counts visitors with a hash that changes every day.
  function track(kind) {
    try {
      const q = new URLSearchParams(location.search);
      const src = q.get('da') || q.get('from') || q.get('ref') || q.get('utm_source') || '';
      fetch('api/visit', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, page: location.pathname, ref: document.referrer, src }) }).catch(() => {});
    } catch (e) { /* stats must never break the page */ }
  }
  async function start() {
    bind();
    track('view');
    let D;
    try {
      const r = await fetch('api/collection', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      D = await r.json();
    } catch (e) {
      $('#where').textContent = t('loadError');
      return;
    }
    L = I18N[D.lang] || I18N.en;
    document.documentElement.lang = I18N[D.lang] ? D.lang : 'en';
    const title = D.owner ? t('title', D.owner) : t('titleAnon');
    document.title = title;
    $('#title').textContent = title;
    $('#eyebrow').textContent = t('eyebrow');
    $('#back').textContent = t('back');
    $('#hostIt').textContent = t('hostIt'); $('#hostLink').textContent = t('hostLink');
    $('#prev').setAttribute('aria-label', t('prev'));
    $('#next').setAttribute('aria-label', t('next'));
    $('#zoomClose').setAttribute('aria-label', t('close'));

    byId = new Map(D.cards.map((c) => [c.id, c]));
    cards = (D.showcase || []).map((id) => byId.get(id)).filter((c) => c && c.image);
    // Nothing picked yet: show the most valuable cards.
    if (!cards.length) cards = D.cards.filter((c) => c.image).sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 2 * PER);
    frames = (D.frames || []).filter((f) => SLOTS[f.style] && f.cards.some((id) => byId.has(id)));
    if (frames.length) {
      document.querySelectorAll('#modes button').forEach((b) => { b.textContent = t(b.dataset.mode); });
      $('#modes').hidden = false;
    }
    show();
    mode(/^#(cornici|frames)$/.test(location.hash) ? 'frames' : 'binder');
    if (!cards.length) $('#where').textContent = t('empty');
  }
  start();
})();
