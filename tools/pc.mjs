#!/usr/bin/env node
// Command-line client for the Pokecollection admin API. Needs Node 18+, no packages.
// It is what an LLM agent (or you) uses to change the collection from a terminal.
//
// Connection: POKECOLLECTION_URL and POKECOLLECTION_PASSWORD, or a
// .pokecollection.json file next to the repository root: {"url": "...", "password": "..."}

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `Usage: node tools/pc.mjs <command>

Reading
  list [text]                 cards in the collection, optionally filtered
  sets [text]                 TCGdex sets: id, printed code, size, name
  lookup <set> <number>       one card on TCGdex, nothing is saved
  set-cards <setId> [text]    every card of a set with its number, to find a card by name
  showcase [id ...]           the cards on the showcase page; with ids, replaces the list in that order
  boards [file.json]          the frames on the showcase page, as JSON; with a file, replaces them
                              [{"name", "style": single|trio|diamond|ball|shield|poster, "color": gold|silver|crimson|emerald|violet|azure|rose|night,
                                "pattern": stars|sparkles|bolts|flames|drops|leaves|hearts|moons|rings, "cards": [ids]}]
  wanted                      the wanted list
  sales                       the private sales history

Adding cards
  check <file.json>           validate a list of cards, nothing is saved
  import <file.json>          add the cards (rows that fail are skipped)
  add <set> <number> [variant] [qty]

Changing cards
  set <id> key=value ...      keys: qty, reserved, price (number or "auto"), keep (true/false), variant, note,
                              condition (mt nm ex gd lp pl po), lang (it en fr de es pt ja ko zh)
  remove <id>

Requests
  reserve <id[:qty]> ...      hide cards from visitors while a buyer decides
  release <id[:qty]> ...
  sell <id[:qty][@unitPrice]> ... [--total N] [--buyer NAME] [--note TEXT] [--traded]
  undo-sale <saleId>          delete a sale and put its cards back

Wanted list
  want <set> <number> [note]
  unwant <tcgId>

Marketplaces
  export <cardtrader|cardmarket> [file.csv]
                              the cards for sale right now as a CSV file to upload there

Other
  visits [--lan]              visitors per day (--lan counts your own network too)
  sync-prices                 refresh market prices from TCGdex now
  frames <video> [fps]        extract still frames into inbox/frames/<name>/ (needs ffmpeg)

A card list is a JSON array of {"set", "number", "name", "variant", "qty", "price", "note"}.
Only set and number are required. "-" as the file name reads standard input.
Add --json to any command for the raw answer.`;

function config() {
  let file = {};
  const path = resolve(root, '.pokecollection.json');
  if (existsSync(path)) file = JSON.parse(readFileSync(path, 'utf8'));
  const url = (process.env.POKECOLLECTION_URL || file.url || 'http://localhost:8081').replace(/\/+$/, '');
  const password = process.env.POKECOLLECTION_PASSWORD || file.password || '';
  if (!password) fail('No admin password. Set POKECOLLECTION_PASSWORD or create .pokecollection.json.');
  return { url, password };
}

function fail(msg) { console.error(msg); process.exit(1); }

async function api(method, path, body) {
  const { url, password } = config();
  let res;
  try {
    res = await fetch(`${url}/api/admin/${path}`, {
      method,
      headers: { Authorization: `Bearer ${password}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { fail(`Cannot reach ${url}: ${e.cause?.code || e.message}`); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) fail(`${res.status}: ${json.error || res.statusText}`);
  return json;
}

const eur = (v) => (v == null ? '-' : v.toFixed(2));
const readList = (file) => {
  const text = readFileSync(file === '-' ? 0 : file, 'utf8');
  const a = text.indexOf('['), b = text.lastIndexOf(']');
  if (a < 0 || b < a) fail('The file must contain a JSON array.');
  return JSON.parse(text.slice(a, b + 1));
};
const lineItems = (args) => args.map((a) => {
  const m = a.match(/^(.+?)(?::(\d+))?(?:@([\d.,]+))?$/);
  const item = { id: m[1], qty: m[2] ? Number(m[2]) : 1 };
  if (m[3]) item.price = Number(m[3].replace(',', '.'));
  return item;
});

function printImport(out) {
  for (const r of out.results) {
    if (!r.ok) { console.log(`SKIP  row ${r.index + 1}: ${r.error}`); continue; }
    const c = r.card;
    console.log(`ok    +${r.added} (now ${r.newQty})  ${c.id}  ${c.name} · ${c.setName} ${c.number} · ${c.variant} · market ${eur(c.market)}`);
    for (const w of r.warnings || []) console.log(`      warning: ${w}`);
  }
  console.log(`${out.dryRun ? 'Check only, nothing saved. ' : ''}${out.ok} ok, ${out.failed} skipped.`);
}

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const bool = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const asJSON = bool('--json');
const [cmd, ...args] = argv;
const show = (out, pretty) => (asJSON ? console.log(JSON.stringify(out, null, 2)) : pretty(out));

switch (cmd) {
  case 'list': {
    const { data, minPrice } = await api('GET', 'state');
    const q = (args[0] || '').toLowerCase();
    const cards = data.cards.filter((c) => !q || `${c.name} ${c.setName} ${c.id}`.toLowerCase().includes(q));
    show(cards, () => {
      for (const c of cards) {
        const price = c.price ?? (c.market == null ? null : Math.max(c.market, minPrice));
        console.log(`${c.id.padEnd(26)} x${c.qty}${c.reserved ? ` (${c.reserved} reserved)` : ''}  ${eur(price)}${c.price != null ? '*' : ' '}  ${c.name} · ${c.setName} ${c.number}${c.keep ? ' · keep' : ''}`);
      }
      console.log(`${cards.length} entries. * = manual price.`);
    });
    break;
  }
  case 'sets': {
    const sets = await api('GET', `sets?full=1&q=${encodeURIComponent(args[0] || '')}`);
    show(sets, () => sets.forEach((s) => console.log(`${s.id.padEnd(12)} ${(s.abbr || '').padEnd(6)} ${String(s.official).padStart(4)}  ${s.name}`)));
    break;
  }
  case 'set-cards': {
    if (!args[0]) fail('Usage: set-cards <setId> [text]');
    const q = (args[1] || '').toLowerCase();
    const cards = (await api('GET', `sets/${encodeURIComponent(args[0])}`)).filter((c) => !q || c.name.toLowerCase().includes(q));
    show(cards, () => cards.forEach((c) => console.log(`${c.number.padEnd(6)} ${c.name}`)));
    break;
  }
  case 'lookup': {
    if (args.length < 2) fail('Usage: lookup <set> <number>');
    const r = await api('GET', `lookup?set=${encodeURIComponent(args[0])}&number=${encodeURIComponent(args[1])}`);
    show(r, () => console.log(`${r.card.tcgId}  ${r.card.name} · ${r.card.setName} ${r.card.number}/${r.card.setTotal} · printed as ${r.variants.join(', ')} · market ${eur(r.card.market)}`));
    break;
  }
  case 'check':
  case 'import': {
    if (!args[0]) fail(`Usage: ${cmd} <file.json>`);
    const out = await api('POST', 'import', { items: readList(args[0]), dryRun: cmd === 'check' });
    show(out, printImport);
    if (out.failed) process.exitCode = 2;
    break;
  }
  case 'add': {
    if (args.length < 2) fail('Usage: add <set> <number> [variant] [qty]');
    const out = await api('POST', 'import', { items: [{ set: args[0], number: args[1], variant: args[2] || '', qty: Number(args[3]) || 1 }] });
    show(out, printImport);
    if (out.failed) process.exitCode = 2;
    break;
  }
  case 'set': {
    const [id, ...pairs] = args;
    if (!id || !pairs.length) fail('Usage: set <id> key=value ...');
    const patch = {};
    for (const p of pairs) {
      const i = p.indexOf('=');
      if (i < 0) fail(`Expected key=value, got ${p}`);
      const k = p.slice(0, i), v = p.slice(i + 1);
      if (k === 'qty' || k === 'reserved') patch[k] = Number(v);
      else if (k === 'price') patch[k] = v === 'auto' || v === '' ? null : Number(v.replace(',', '.'));
      else if (k === 'keep') patch[k] = v === 'true';
      else if (k === 'variant' || k === 'note' || k === 'condition' || k === 'lang') patch[k] = v;
      else fail(`Unknown key ${k}`);
    }
    const c = await api('PATCH', `cards/${encodeURIComponent(id)}`, patch);
    show(c, () => console.log(`${c.id}: x${c.qty}, ${c.reserved || 0} reserved, price ${c.price == null ? 'market ' + eur(c.market) : eur(c.price)}${c.keep ? ', keep' : ''}`));
    break;
  }
  case 'remove':
    if (!args[0]) fail('Usage: remove <id>');
    show(await api('DELETE', `cards/${encodeURIComponent(args[0])}`), () => console.log('Removed.'));
    break;
  case 'reserve':
  case 'release':
    if (!args.length) fail(`Usage: ${cmd} <id[:qty]> ...`);
    show(await api('POST', cmd, { items: lineItems(args) }), () => console.log(cmd === 'reserve' ? 'Reserved.' : 'Released.'));
    break;
  case 'sell': {
    const total = flag('--total'), buyer = flag('--buyer'), note = flag('--note'), traded = bool('--traded');
    const ids = argv.slice(1);
    if (!ids.length) fail('Usage: sell <id[:qty][@unitPrice]> ... [--total N] [--buyer NAME] [--note TEXT] [--traded]');
    const body = { items: lineItems(ids), buyer: buyer || '', note: note || '', kind: traded ? 'traded' : 'sold' };
    if (total != null) body.total = Number(String(total).replace(',', '.'));
    const sale = await api('POST', 'sell', body);
    show(sale, () => console.log(`Sale ${sale.id} recorded: ${sale.items.reduce((s, i) => s + i.qty, 0)} cards for ${eur(sale.total)} EUR.`));
    break;
  }
  case 'undo-sale':
    if (!args[0]) fail('Usage: undo-sale <saleId>');
    show(await api('DELETE', `sales/${encodeURIComponent(args[0])}?restore=1`), () => console.log('Sale removed, cards are back in the collection.'));
    break;
  case 'sales': {
    const { data } = await api('GET', 'state');
    show(data.sales, () => {
      for (const s of data.sales) console.log(`${s.id}  ${s.date.slice(0, 10)}  ${eur(s.total).padStart(8)}  ${s.kind}${s.buyer ? ' · ' + s.buyer : ''} · ${s.items.map((i) => `${i.qty}x ${i.card.name}`).join(', ')}`);
      console.log(`${data.sales.length} sales, ${eur(data.sales.filter((s) => s.kind !== 'traded').reduce((a, s) => a + s.total, 0))} EUR earned.`);
    });
    break;
  }
  case 'showcase': {
    if (args.length) { show(await api('PUT', 'showcase', { ids: args[0] === 'clear' ? [] : args }), (r) => console.log(`${r.ids.length} cards in the showcase.`)); break; }
    const { data } = await api('GET', 'state');
    const ids = data.showcase || [];
    show(ids, () => { if (!ids.length) console.log('No cards picked: the page shows the 18 most valuable cards.'); ids.forEach((id, i) => { const c = data.cards.find((x) => x.id === id); console.log(`${String(i + 1).padStart(3)}  ${id.padEnd(22)} ${c ? c.name : '?'}`); }); });
    break;
  }
  case 'boards': {
    if (args[0]) { const r = await api('PUT', 'frames', { frames: JSON.parse(readFileSync(args[0], 'utf8')) }); show(r, () => console.log(`${r.frames.length} frames saved.`)); break; }
    const { data } = await api('GET', 'state');
    console.log(JSON.stringify(data.frames || [], null, 2));
    break;
  }
  case 'wanted': {
    const { data } = await api('GET', 'state');
    show(data.wanted, () => data.wanted.forEach((w) => console.log(`${w.id.padEnd(16)} ${w.name} · ${w.setName} ${w.number}${w.note ? ' · ' + w.note : ''}`)));
    break;
  }
  case 'want': {
    if (args.length < 2) fail('Usage: want <set> <number> [note]');
    const w = await api('POST', 'wanted', { set: args[0], number: args[1], note: args.slice(2).join(' ') });
    show(w, () => console.log(`Wanted: ${w.name} · ${w.setName} ${w.number}`));
    break;
  }
  case 'unwant':
    if (!args[0]) fail('Usage: unwant <tcgId>');
    show(await api('DELETE', `wanted/${encodeURIComponent(args[0])}`), () => console.log('Removed from the wanted list.'));
    break;
  case 'export': {
    if (!['cardtrader', 'cardmarket'].includes(args[0])) fail('Usage: export <cardtrader|cardmarket> [file.csv]');
    const { url, password } = config();
    const res = await fetch(`${url}/api/admin/export?market=${args[0]}`, { headers: { Authorization: `Bearer ${password}` } }).catch((e) => fail(`Cannot reach ${url}: ${e.cause?.code || e.message}`));
    const text = await res.text();
    if (!res.ok) fail(`${res.status}: ${text.trim()}`);
    if (args[1]) { writeFileSync(args[1], text); console.log(`${text.trim().split('\n').length - 1} cards written to ${args[1]}`); } else process.stdout.write(text);
    break;
  }
  case 'visits': {
    const r = await api('GET', 'visits');
    show(r, () => {
      const days = new Map();
      for (const v of r.visits) {
        if (v.lan && !args.includes('--lan')) continue;
        const d = days.get(v.t.slice(0, 10)) || { who: new Set(), vinted: new Set(), views: 0, copies: 0 };
        d.who.add(v.who); if ((v.src || v.ref || '').includes('vinted')) d.vinted.add(v.who);
        if (v.kind === 'view') d.views++; if (v.kind === 'copy') d.copies++;
        days.set(v.t.slice(0, 10), d);
      }
      if (!days.size) console.log('No visits yet.');
      for (const [day, d] of [...days].sort().slice(-30)) console.log(`${day}  ${String(d.who.size).padStart(3)} visitors  ${String(d.views).padStart(4)} views  ${d.vinted.size} from Vinted  ${d.copies} requests copied`);
    });
    break;
  }
  case 'sync-prices': {
    const r = await api('POST', 'sync-prices');
    show(r, () => console.log(`${r.updated} prices changed.`));
    break;
  }
  case 'frames': {
    if (!args[0]) fail('Usage: frames <video> [fps]');
    const video = resolve(args[0]);
    if (!existsSync(video)) fail(`No such file: ${video}`);
    const fps = Number(args[1]) || 1;
    const out = resolve(root, 'inbox', 'frames', basename(video, extname(video)));
    mkdirSync(out, { recursive: true });
    // Scale to 1600 px on the long side: enough to read the collector number, small enough to read many frames.
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', video,
      '-vf', `fps=${fps},scale='if(gt(iw,ih),1600,-2)':'if(gt(iw,ih),-2,1600)'`, '-q:v', '3', resolve(out, 'frame-%04d.jpg')], { stdio: 'inherit' });
    if (r.error) fail('ffmpeg is not installed or not on PATH.');
    if (r.status !== 0) process.exit(r.status);
    console.log(`Frames written to ${out}`);
    break;
  }
  default:
    console.log(HELP);
    if (cmd && cmd !== 'help' && cmd !== '--help') process.exitCode = 1;
}
