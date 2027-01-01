/* Showcase page: the owner's chosen cards in a binder. No build step, no dependencies. */
(() => {
  'use strict';

  const I18N = {
    it: { title: 'La vetrina di {0}', titleAnon: 'La vetrina', eyebrow: 'Collezione Pokémon', back: 'Tutte le carte', prev: 'Pagina precedente', next: 'Pagina successiva', pages: 'Pagine {0} di {1}', page: 'Pagina {0} di {1}', close: 'Chiudi', holo: 'Holo', reverse: 'Reverse', empty: 'Ancora nessuna carta in vetrina.', loadError: 'Impossibile caricare la vetrina. Riprova tra poco.' },
    en: { title: '{0}\'s showcase', titleAnon: 'Showcase', eyebrow: 'Pokémon collection', back: 'All cards', prev: 'Previous page', next: 'Next page', pages: 'Pages {0} of {1}', page: 'Page {0} of {1}', close: 'Close', holo: 'Holo', reverse: 'Reverse', empty: 'No cards in the showcase yet.', loadError: 'Could not load the showcase. Try again shortly.' },
  };
  const PER = 9; // pockets on a page
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = matchMedia('(max-width: 820px)');

  let L = I18N.it;
  const t = (k, ...a) => (L[k] ?? k).replace(/\{(\d)\}/g, (_, i) => a[i]);
  let cards = [], byId = new Map();
  let at = 0;        // index of the first page on screen
  let busy = false;

  const step = () => (narrow.matches ? 1 : 2);
  const pageCount = () => { const n = Math.max(1, Math.ceil(cards.length / PER)); return narrow.matches ? n : n + (n % 2); };

  function pageHTML(i) {
    let h = '';
    for (let k = 0; k < PER; k++) {
      const c = i >= 0 ? cards[i * PER + k] : null;
      h += c ? `<div class="pocket"><button class="card${c.variant === 'normal' ? '' : ' foil'}" data-id="${esc(c.id)}" aria-label="${esc(c.name)}" style="--i:${k}">
          <img src="${esc(c.image)}/low.webp" srcset="${esc(c.image)}/low.webp 245w, ${esc(c.image)}/high.webp 600w" sizes="(max-width: 820px) 28vw, 170px" alt="" draggable="false"></button></div>`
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
    book.addEventListener('click', (e) => { const b = e.target.closest('.card'); if (b && !busy) open(b.dataset.id); });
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
      book.addEventListener('pointermove', (e) => {
        const el = e.target.closest('.card');
        if (!el || e.pointerType === 'touch' || busy) return;
        el.classList.add('tilting');
        tilt(el, e, 18);
      });
      book.addEventListener('pointerout', (e) => {
        const el = e.target.closest('.card');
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

  async function start() {
    bind();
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
    $('#prev').setAttribute('aria-label', t('prev'));
    $('#next').setAttribute('aria-label', t('next'));
    $('#zoomClose').setAttribute('aria-label', t('close'));

    byId = new Map(D.cards.map((c) => [c.id, c]));
    cards = (D.showcase || []).map((id) => byId.get(id)).filter((c) => c && c.image);
    // Nothing picked yet: show the most valuable cards.
    if (!cards.length) cards = D.cards.filter((c) => c.image).sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 2 * PER);
    show();
    if (!cards.length) $('#where').textContent = t('empty');
  }
  start();
})();
