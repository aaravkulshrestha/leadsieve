'use strict';
// LeadSieve engine: finds companies, reads their sites, has two different AIs check them, scores and drafts outreach.
// Only reachable by n8n inside Docker (no port is opened on the host). Everything product-specific comes from config/icp.json.
const http = require('node:http'), dns = require('node:dns/promises'), { DatabaseSync } = require('node:sqlite');
const L = require('./lib'), R = require('./rules'), O = require('./outreach'), I = require('./icp'); const E = process.env; const UA = 'LeadSieveBot/1.0';
let ICP = I.load(); // reloaded at the start of every run, so edits to icp.json need no restart
const db = new DatabaseSync(E.DB_PATH || '/data/leads.db');
db.exec(`PRAGMA journal_mode=DELETE;
CREATE TABLE IF NOT EXISTS co(domain TEXT PRIMARY KEY,name TEXT,website TEXT,country TEXT,city TEXT,source TEXT,bucket TEXT,reg_id TEXT,sic TEXT,status TEXT,reason TEXT,rank REAL DEFAULT 0,text TEXT,pages TEXT,emails TEXT,facts TEXT,score INT,fit TEXT,why TEXT,proof TEXT,second TEXT,team TEXT,email TEXT,etype TEXT,mx TEXT,found TEXT,judged TEXT,exported INT DEFAULT 0,inbox_row INT);
CREATE TABLE IF NOT EXISTS seen(k TEXT PRIMARY KEY,at TEXT);CREATE TABLE IF NOT EXISTS usage(day TEXT,kind TEXT,n INT,PRIMARY KEY(day,kind));`);
for (const c of ['found_url TEXT', 'found_q TEXT', 'ver INT DEFAULT 1', 'person TEXT', 'prole TEXT', 'psource TEXT', 'plink TEXT', 'pdone INT DEFAULT 0', 'addr TEXT', 'li_size TEXT', 'deck TEXT', 'subj TEXT', 'mail TEXT', 'sig TEXT', 'flag TEXT', 'li_note TEXT']) try { db.exec('ALTER TABLE co ADD COLUMN ' + c); } catch {}
const now = () => new Date().toISOString(); const day = () => new Date().toISOString().slice(0, 10); // UTC, like the API limits
const istDate = () => new Date().toLocaleString('sv-SE', { timeZone: E.TZ || 'UTC' }).slice(0, 16); // local time for the Sheet (TZ in .env)
const used = (k) => db.prepare('SELECT n FROM usage WHERE day=? AND kind=?').get(day(), k)?.n || 0;
const use = (k, n = 1) => db.prepare('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(day,kind) DO UPDATE SET n=n+excluded.n').run(day(), k, n);
const seen = (k) => !!db.prepare('SELECT 1 FROM seen WHERE k=?').get(k); const mark = (k) => db.prepare('INSERT OR REPLACE INTO seen VALUES(?,?)').run(k, now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scrub = (s) => { let t = String(s); for (const k of ['OPENROUTER_API_KEY', 'GROQ_API_KEY', 'COMPANIES_HOUSE_API_KEY', 'SCRAPINGDOG_API_KEY', 'GEMINI_API_KEY', 'SAMBANOVA_API_KEY', 'CLOUDFLARE_API_TOKEN', 'ZAI_API_KEY']) if (E[k]) t = t.split(E[k]).join('***'); return t.slice(0, 200); };
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
let S = {}, DNC = new Set(), KNOWN = new Set(), job = null;
const num = (k, d) => { const v = Number(S[k]); return S[k] !== undefined && S[k] !== '' && Number.isFinite(v) ? v : d; };
const err = (m) => { job.errors++; if (job.notes.length < 12) job.notes.push(scrub(m)); };

// ---------- search: Scrapingdog first, SearXNG as backup ----------
async function viaSD(q, country) {
  if (!E.SCRAPINGDOG_API_KEY || job.sdOff || used('sd') + 5 > num('daily_credit_cap', 10000)) return [];
  try {
    const r = await fetch(`https://api.scrapingdog.com/google?${new URLSearchParams({ api_key: E.SCRAPINGDOG_API_KEY, query: q, results: '10', ...(I.searchCode(ICP, country) ? { country: I.searchCode(ICP, country) } : {}) })}`, { signal: AbortSignal.timeout(45000) });
    if (r.ok) {
      use('sd', 5); job.credits += 5; const j = await r.json(); const dir = (/^site:([a-z0-9.-]+)/i.exec(q) || [])[1];
      return (j.organic_results || []).map((x) => { const url = L.sdUrl(x.link, x.displayed_link); const bare = url.replace(/^https?:\/\/[^/]+\/?/, '') === ''; return { title: x.title || '', snippet: x.snippet || '', url, profile: dir ? L.isProfile(url) || (bare && L.host(url).endsWith(dir) && q.startsWith('site:' + dir + '/')) : false }; }).filter((x) => x.url);
    }
    if ([401, 402, 403].includes(r.status)) { job.sdOff = true; err(`Scrapingdog off (${r.status}), using free search`); }
  } catch (e) { err('Scrapingdog: ' + e.message); }
  return [];
}
async function viaFree(q) {
  if (job.freeOff >= 6) return [];
  try { await sleep(2500); const r = await fetch(`${E.SEARXNG_URL}/search?${new URLSearchParams({ q, format: 'json' })}`, { signal: AbortSignal.timeout(40000) }); const j = await r.json(); const o = (j.results || []).slice(0, 30).map((x) => ({ title: x.title || '', url: L.realUrl(x.url || ''), profile: L.isProfile(x.url || '') })).filter((x) => x.url); job.free++; job.freeOff = o.length ? 0 : job.freeOff + 1; return o; } catch (e) { job.freeOff++; err('Free search: ' + e.message); return []; }
}
// Directories: free search first (more profiles). Website lookup: Scrapingdog first.
async function search(q, country) {
  const a = await viaSD(q, country); return a.length >= 3 ? a : [...a, ...await viaFree(q)];
}
function add(c) {
  const domain = L.rootDomain(c.website); if (!domain || L.isJunk(c.website)) return false;
  if (DNC.has(domain) || KNOWN.has(domain)) return false;
  const old = db.prepare('SELECT status,judged FROM co WHERE domain=?').get(domain);
  if (old) { job.dupes++; if (c.bucket !== 'inbox') return false; const stale = !old.judged || Date.now() - Date.parse(old.judged) > num('memory_days', 90) * 864e5; if (!stale) return false; db.prepare('DELETE FROM co WHERE domain=?').run(domain); }
  db.prepare('INSERT INTO co(domain,name,website,country,city,source,bucket,reg_id,sic,status,found,inbox_row,found_url,found_q,li_size) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(domain, c.name || domain, 'https://' + L.host(c.website) + '/', c.country || '', c.city || '', c.source, c.bucket, c.reg_id || '', c.sic || '', 'new', now(), c.inbox_row ?? null, c.found_url || '', c.found_q || '', c.li_size || '');
  job.found++; return true;
}
async function siteFor(name, city, country) {
  const res = await search(`${name} ${city || country} official website`, country);
  for (const r of res.slice(0, 6)) if (!L.isJunk(r.url) && L.nameMatches(name, L.rootDomain(r.url), r.title)) return r.url;
  return '';
}
// ---------- find ----------
const list = (a) => (a || []).map((x) => String(x || '').trim()).filter(Boolean);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Locations come from icp.json (target.locations). Settings can narrow them: countries = "UK, India".
function places() { const only = list(String(S.countries || '').split(',')).map((x) => x.toLowerCase()); return ICP.target.locations.filter((l) => !only.length || only.includes(l.country.toLowerCase())).flatMap((l) => (l.cities.length ? l.cities : [l.country]).map((x) => [x, l.country])); }
const lists = (cfg) => ({ business: list(cfg.business).length ? list(cfg.business) : ICP.target.business_types, directories: list(cfg.directories).length ? list(cfg.directories) : ICP.target.directories || [], phrases: list(cfg.phrases).length ? list(cfg.phrases) : ICP.intent.phrases, sic: list(cfg.sic).length ? list(cfg.sic) : ICP.target.uk_sic_codes || [] });
async function findSearch(cfg) {
  const all = []; for (const b of lists(cfg).business) for (const [c, k] of places()) all.push([`${b} ${c}`, b, c, k]);
  const todo = balance(shuffle(all.filter((x) => !seen('q:' + x[0]))), 3).slice(0, num('search_queries_per_day', 12));
  for (const [q, , city, country] of todo) { for (const r of await search(q, country)) if (!L.isJunk(r.url) && !L.isListicle(r.title, r.url)) add({ name: L.nameFromTitle(r.title), website: r.url, country, city, source: 'Search', bucket: 'search', found_url: r.url, found_q: q }); mark('q:' + q); }
}
// Round-robin across countries, so one country never uses up the whole daily budget.
const balance = (a, i) => { const g = new Map(); for (const r of a) (g.get(r[i]) || g.set(r[i], []).get(r[i])).push(r); const q = [...g.values()], o = []; while (q.some((x) => x.length)) for (const x of q) if (x.length) o.push(x.shift()); return o; };
async function findIntent(cfg) {
  // Intent search: business type + country + a phrase that only a likely buyer would write on its site (icp.json intent.phrases).
  const ph = lists(cfg).phrases, all = []; if (!ph.length) return;
  const countries = [...new Set(places().map((x) => x[1]))];
  for (const b of lists(cfg).business) for (const p of ph) for (const k of countries) all.push([`${b} ${k} ${p}`, b, k, k]);
  const todo = balance(shuffle(all.filter((x) => !seen('q:' + x[0]))), 3).slice(0, num('intent_queries_per_day', 60));
  for (const [q, , , country] of todo) { for (const r of await viaSD(q, country)) if (!L.isJunk(r.url)) add({ name: '', website: r.url, country, source: 'Intent search', bucket: 'intent', found_url: r.url, found_q: q }); mark('q:' + q); }
}
// Deeper directory search: LinkedIn company pages (with employee counts), Peerlist and Product Hunt.
const LI_SIZE = /\b(\d{1,3}(?:,\d{3})?\s?-\s?\d{1,3}(?:,\d{3})?|\d{1,3},?\d{3}\+|\d+\+?)\s+employees\b/i;
async function findDeep(cfg) {
  const all = [], biz = lists(cfg).business, pl = places();
  for (const b of biz) for (const [c, k] of pl) {
    all.push([`site:linkedin.com/company "${b}" "${c}" employees`, 'linkedin.com', c, k]);
    all.push([`site:peerlist.io "${b}" "${c}" founder`, 'peerlist.io', c, k]);
    all.push([`site:producthunt.com "${b}" "${c}"`, 'producthunt.com', c, k]);
  }
  const fresh = balance(shuffle(all.filter((x) => !seen('q:' + x[0]))), 3), per = {}, max = num('deep_queries_per_day', 30), todo = [];
  for (const x of fresh) { if (todo.length >= max) break; if ((per[x[1]] || 0) < Math.ceil(max / 3)) { todo.push(x); per[x[1]] = (per[x[1]] || 0) + 1; } }
  for (const [q, site, city, country] of todo) {
    const st = (job.deep[site] ||= { searches: 0, results: 0, names: 0, websites: 0 }); st.searches++;
    for (const r of await viaSD(q, country, true)) {
      if (!L.host(r.url).endsWith(site.replace('www.', ''))) continue; st.results++;
      let name = '';
      if (site === 'peerlist.io') name = ((/\b(?:co-?founder|founder|ceo|director)\s*(?:at|@|of|,|-)\s*([A-Z][\w&.' -]{1,40}?)(?:\s*[|·,-]|$)/i.exec(r.title + ' ' + r.snippet) || [])[1] || '').trim();
      else if (site === 'linkedin.com') { if (!/linkedin\.com\/company\//.test(r.url)) continue; name = L.nameFromTitle(r.title); }
      else { if (!/producthunt\.com\/(products|@)/.test(r.url)) continue; name = L.nameFromTitle(r.title); }
      if (!name || name.length < 3) continue; const k = 'n:' + name.toLowerCase(); if (seen(k)) continue; mark(k); st.names++; job.names++;
      const site2 = await siteFor(name, city, country); if (!site2) { job.noSite++; continue; }
      if (add({ name, website: site2, country, city, source: site, bucket: 'directories', found_url: r.url, found_q: q, li_size: site === 'linkedin.com' ? ((LI_SIZE.exec(r.snippet) || [])[1] || '') : '' })) st.websites++;
    }
    mark('q:' + q);
  }
}
async function findDirectories(cfg) {
  const all = []; for (const d of lists(cfg).directories) for (const b of lists(cfg).business) for (const [c, k] of places()) { if (/\.co\.uk/.test(d) && k !== 'UK') continue; all.push([`${d} ${b} ${c}`, d, c, k]); }
  const fresh = balance(shuffle(all.filter((x) => !seen('q:' + x[0]))), 3), per = new Map(), todo = [], max = num('directory_queries_per_day', 12);
  for (let round = 0; todo.length < max && round < 50; round++) for (const x of fresh) { if (todo.length >= max) break; if (!todo.includes(x) && (per.get(x[1]) || 0) === round) { todo.push(x); per.set(x[1], round + 1); } }
  for (const [q, d, city, country] of todo) {
    const label = d.replace('site:', '').split('/')[0]; let n = 0;
    for (const r of await search(q, country)) {
      if (!r.profile) continue; const name = L.nameFromTitle(r.title); if (!name) continue;
      const k = 'n:' + name.toLowerCase(); if (seen(k)) continue; mark(k); if (++n > num('names_per_directory_query', 6)) break;
      job.names++; const site = await siteFor(name, city, country); if (!site) { job.noSite++; continue; }
      add({ name, website: site, country, city, source: label, bucket: 'directories', found_url: r.url, found_q: q });
    }
    mark('q:' + q);
  }
}
async function findCompaniesHouse(cfg) {
  const uk = places().filter((x) => x[1] === 'UK').map((x) => x[0]); if (!E.COMPANIES_HOUSE_API_KEY || !uk.length) return; // optional UK registry source
  const sics = shuffle(lists(cfg).sic.map((s) => String(s).match(/\d{5}/)?.[0]).filter(Boolean)), cities = shuffle(uk); if (!sics.length) return; let left = num('registry_companies_per_day', 12);
  for (let i = 0; i < Math.min(3, sics.length) && left > 0; i++) {
    const p = new URLSearchParams({ sic_codes: sics[i], company_status: 'active', company_type: 'ltd', location: cities[i % cities.length], incorporated_to: new Date(Date.now() - 3 * 31536e6).toISOString().slice(0, 10), size: '60' });
    try {
      const r = await fetch('https://api.company-information.service.gov.uk/advanced-search/companies?' + p, { headers: { Authorization: 'Basic ' + Buffer.from(E.COMPANIES_HOUSE_API_KEY + ':').toString('base64') }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) { if (r.status !== 404) err('Companies House ' + r.status); continue; }
      let n = 0; for (const c of shuffle((await r.json()).items || [])) {
        if (left <= 0 || n >= 4) break; const k = 'ch:' + c.company_number; if (seen(k)) continue; mark(k); n++; left--; job.names++;
        const name = c.company_name.replace(/\b(LIMITED|LTD|PLC|LLP)\b\.?/gi, '').trim(); const site = await siteFor(name, cities[i % cities.length], 'UK');
        if (!site) { job.noSite++; continue; } add({ name, website: site, country: 'UK', city: cities[i % cities.length], source: 'Companies House', bucket: 'registries', found_url: 'https://find-and-update.company-information.service.gov.uk/company/' + c.company_number, reg_id: c.company_number, sic: (c.sic_codes || []).join(',') });
      }
    } catch (e) { err('Companies House: ' + e.message); }
  }
}
async function takeInbox(rows) {
  for (const r of rows || []) {
    let site = String(r.website || '').trim(); const country = (ICP.target.locations.find((l) => l.country.toLowerCase() === String(r.country || '').trim().toLowerCase()) || ICP.target.locations[0]).country;
    if (!site && r.company) site = await siteFor(r.company, '', country);
    const domain = L.rootDomain(site); let result;
    if (!domain || L.isJunk(site)) result = ['Skipped', site ? 'Not a company website' : 'No website found']; else if (DNC.has(domain)) result = ['Skipped', 'On the Do not contact list'];
    else if (add({ name: r.company, website: site, country, source: r.source || 'Inbox', bucket: 'inbox', found_url: 'Added by hand', inbox_row: r.row })) result = ['Done', 'Added to the queue'];
    else result = ['Done', 'Already checked before'];
    job.inbox.push({ row: r.row, status: result[0], result: result[1] });
  }
}
// ---------- read websites ----------
async function get(url, depth = 0) {
  const u = new URL(url); if (!/^https?:$/.test(u.protocol) || (u.port && !['80', '443'].includes(u.port))) throw Error('blocked address');
  const ips = await dns.lookup(u.hostname, { all: true }); if (!ips.length || ips.some((x) => L.privateIp(x.address))) throw Error('private address');
  const r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.8', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(15000) });
  if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { await r.body?.cancel(); if (depth >= 4) throw Error('too many redirects'); return get(new URL(r.headers.get('location'), url).href, depth + 1); }
  const chunks = []; let size = 0; if (r.body) for await (const c of r.body) { size += c.length; if (size > 2e6) break; chunks.push(c); }
  return { status: r.status, url, type: r.headers.get('content-type') || '', body: Buffer.concat(chunks).toString('utf8') };
}
async function readSite(c) {
  const rej = (why) => { job.rejectedRead++; db.prepare("UPDATE co SET status='rejected',reason=? WHERE domain=?").run(why, c.domain); };
  try {
    let home = await get(c.website), robots = '';
    if (L.rootDomain(home.url) !== c.domain) { const d2 = L.rootDomain(home.url); if (L.isJunk(home.url) || DNC.has(d2) || KNOWN.has(d2) || db.prepare('SELECT 1 FROM co WHERE domain=?').get(d2)) return rej('redirects to ' + d2); db.prepare('UPDATE co SET domain=?,website=? WHERE domain=?').run(d2, new URL('/', home.url).href, c.domain); c.domain = d2; }
    try { const rb = await get(new URL('/robots.txt', home.url).href); if (rb.status === 200 && !/<html/i.test(rb.body)) robots = rb.body; } catch {}
    if (!L.robotsAllows(robots, new URL(home.url).pathname)) return rej('robots.txt says no');
    if (home.status !== 200) return rej('website answered ' + home.status);
    if (!/html/i.test(home.type)) return rej('not a web page');
    let text = L.htmlToText(home.body);
    if (text.length < 400 && /<script/i.test(home.body) && E.SCRAPINGDOG_API_KEY && !job.sdOff && used('sd') + 5 <= num('daily_credit_cap', 10000)) { // JavaScript-only page
      const r = await fetch(`https://api.scrapingdog.com/scrape?${new URLSearchParams({ api_key: E.SCRAPINGDOG_API_KEY, url: home.url, dynamic: 'true' })}`, { signal: AbortSignal.timeout(60000) });
      if (r.ok) { use('sd', 5); job.credits += 5; home.body = await r.text(); text = L.htmlToText(home.body); }
    }
    let emails = L.emailsFrom(home.body, text, c.domain), parts = [L.redact(text).slice(0, 7000)], pages = [home.url], raw = text;
    const own = c.bucket === 'intent' && c.found_url && L.rootDomain(c.found_url) === c.domain && new URL(c.found_url).pathname.length > 1 ? [c.found_url] : [];
    for (const u of [...new Set([...own, ...L.innerLinks(home.body, home.url, Math.max(0, num('max_pages_per_site', 5) - 1))])].slice(0, num('max_pages_per_site', 5) - 1)) {
      if (!L.robotsAllows(robots, new URL(u).pathname)) continue; await sleep(700);
      try { const p = await get(u); if (p.status !== 200 || !/html/i.test(p.type) || L.rootDomain(p.url) !== c.domain) continue; const t = L.htmlToText(p.body); emails = [...new Set([...emails, ...L.emailsFrom(p.body, t, c.domain)])]; parts.push(L.redact(t).slice(0, 4000)); pages.push(p.url); raw += ' . ' + t; } catch {}
    }
    const full = parts.join(L.SEP), pf = L.prefilter(full, ICP.relevantRe, ICP.boostRe); if (!pf.ok) return rej(pf.why);
    const excl = ICP.target.exclude_types;
    const meta = (/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{0,400})/i.exec(home.body) || [])[1] || '';
    const exT = R.excludedBy(L.titleOf(home.body) + ' . ' + meta + ' . ' + text.slice(0, 1500), excl, excludeRe()); if (exT) return rej('type we skip: ' + exT);
    const addr = R.addresses(raw); // office location is recorded but no longer required (any country is fine)
    if (!/^(yes|true|1)$/i.test(String(S.allow_freelancers || '')) && R.soloSignals(full).solo) return rej('one-person business');
    if (c.bucket === 'intent') { const tl = I.intentLines(ICP, full); if (!tl.length) return rej('no buying-signal wording on the site'); pf.rank += 30 + Math.min(tl.length, 5); }
    db.prepare("UPDATE co SET status='ready',text=?,pages=?,emails=?,rank=?,name=?,addr=?,ver=3 WHERE domain=?").run(full.slice(0, 24000), pages.join(' '), emails.join(','), pf.rank + (emails.length ? 4 : 0), R.orgName(home.body, text, c.domain, c.name), JSON.stringify(addr), c.domain); job.read++;
  } catch (e) { rej('could not open: ' + scrub(e.cause?.code || e.message)); }
}
// ---------- judge: AI 1 gives facts with quotes, AI 2 (another model family) answers "would they buy?". Prompts are built from icp.json (see icp.js). ----------
const excludeRe = () => Object.fromEntries(Object.entries(ICP.target.exclude_patterns || {}).map(([k, v]) => [String(k).toLowerCase(), new RegExp(v, 'i')]));
const MODELS = { judge: () => orModel || S.judge_model || 'nvidia/nemotron-3-ultra-550b-a55b:free', second: () => S.second_opinion_model || 'openai/gpt-oss-120b', third: () => S.backup_second_model || 'qwen/qwen3.8-27b', gemini: () => geminiModel || S.gemini_model, fourth: () => S.extra_model || 'openai/gpt-oss-20b' };
let geminiModel = '', geminiPool = [], gi = 0; const LABEL = { judge: 'Nemotron', second: 'GPT-OSS', third: 'Qwen', fourth: 'GPT-OSS 20B', gemini: 'Gemini' };
const FAMILY = { judge: 'nvidia', second: 'oss', fourth: 'oss', third: 'qwen', gemini: 'gemini' };
// OpenRouter: if one free model is busy or removed, try the next (they share one daily allowance).
const OR_BACKUP = ['nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-31b-it:free', 'meta/muse-ember-1.1:free'];
let orModel = '', oi = -1;
const famOf = (m) => /gpt-oss/i.test(m) ? 'oss' : /llama|muse/i.test(m) ? 'llama' : /qwen/i.test(m) ? 'qwen' : /deepseek/i.test(m) ? 'deepseek' : /glm/i.test(m) ? 'glm' : /gemma/i.test(m) ? 'gemma' : /nemotron/i.test(m) ? 'nvidia' : /mistral/i.test(m) ? 'mistral' : /kimi/i.test(m) ? 'kimi' : String(m).split('/')[0];
function nextOr() { if (oi + 1 >= OR_BACKUP.length) return false; oi++; orModel = OR_BACKUP[oi]; FAMILY.judge = famOf(orModel); LABEL.judge = 'OpenRouter ' + orModel.split('/').pop().replace(':free', ''); job.fails.judge = 0; return true; }
// Extra free AI providers. Each one switches on by itself when its key is in .env.
const PROV = {}, EXTRA_IDS = [];
const EXTRA = [
  { id: 'samba', label: 'SambaNova', key: () => E.SAMBANOVA_API_KEY, url: () => 'https://api.sambanova.ai/v1', want: [/gpt-oss-120b/i, /deepseek-v3/i, /llama-4-maverick/i, /llama-3\.3-70b/i, /qwen3/i], cap: 20 },
  { id: 'cf', label: 'Cloudflare', key: () => (E.CLOUDFLARE_ACCOUNT_ID ? E.CLOUDFLARE_API_TOKEN : ''), url: () => 'https://api.cloudflare.com/client/v4/accounts/' + E.CLOUDFLARE_ACCOUNT_ID + '/ai/v1', models: ['@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'], cap: 60 },
  { id: 'zai', label: 'GLM', key: () => E.ZAI_API_KEY, url: () => 'https://api.z.ai/api/paas/v4', models: ['glm-4.7-flash', 'glm-4.5-flash'], cap: 200 },
];
let extrasLoaded = false;
async function loadExtras() {
  if (extrasLoaded) return; extrasLoaded = true;
  for (const p of EXTRA) {
    const key = p.key(); if (!key) continue; let models = p.models || [];
    if (p.want) { try { const r = await fetch(p.url() + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(20000) }); const ids = ((await r.json()).data || []).map((m) => m.id); models = p.want.map((re) => ids.find((i) => re.test(i))).filter(Boolean); } catch { models = []; } }
    models.forEach((m, i) => { const id = p.id + i; PROV[id] = { url: p.url(), key, cap: p.cap, pid: p.id }; MODELS[id] = () => S[p.id + '_model_' + (i + 1)] || m; LABEL[id] = p.label + ' ' + m.split('/').pop(); FAMILY[id] = famOf(m); EXTRA_IDS.push(id); });
  }
}
const CAP = (w) => PROV[w] ? num(PROV[w].pid + '_daily_budget', PROV[w].cap) : w === 'judge' ? num('daily_ai_budget', 50) : w === 'gemini' ? num('gemini_daily_budget', 600) : num('groq_daily_budget', 150);
async function pickGemini() { const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': E.GEMINI_API_KEY }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error('Gemini model list ' + r.status); const m = ((await r.json()).models || []).filter((x) => (x.supportedGenerationMethods || []).includes('generateContent')).map((x) => x.name.replace('models/', '')).filter((x) => /^gemini-[\d.]+-flash(-lite)?$/.test(x)).sort((a, b) => /lite/.test(b) - /lite/.test(a) || parseFloat(b.slice(7)) - parseFloat(a.slice(7))); geminiPool = [...new Set([S.gemini_model, ...m].filter(Boolean))]; gi = 0; geminiModel = geminiPool[0] || ''; }
// Each Gemini model has its own free limit: when one is busy or used up, move to the next instead of stopping.
function nextGemini() { if (gi + 1 >= geminiPool.length) return false; gi++; geminiModel = geminiPool[gi]; job.fails.gemini = 0; job.geminiModels = (job.geminiModels || [geminiPool[0]]).concat(geminiModel); return true; }
const validA = (j) => I.validA(ICP)(j);
const validC = (j) => !!j && Array.isArray(j.signals);
const validB = (j) => !!j && ['yes', 'no', 'unsure'].includes(String(j.buyer || '').toLowerCase());
async function llm(which, text, kind) {
  const pv = PROV[which], or = which === 'judge', gem = which === 'gemini'; if (gem && !geminiPool.length) await pickGemini();
  const body = { model: MODELS[which](), messages: [{ role: 'system', content: kind === 'B' ? I.promptB(ICP) : kind === 'C' ? I.promptC(ICP) : I.promptA(ICP) }, { role: 'user', content: (kind === 'C' ? 'PUBLIC TEXT:' : 'WEBSITE TEXT:') + '\n<<<\n' + text + '\n>>>' }], temperature: 0, max_tokens: or || gem ? 8000 : pv ? 4000 : 2000 };
  if (or) body.reasoning = { effort: 'low' }; else if (!pv) { body.response_format = { type: 'json_object' }; if (FAMILY[which] === 'oss') body.reasoning_effort = 'low'; }
  use(which); job.ai[which] = (job.ai[which] || 0) + 1;
  const r = await fetch(pv ? pv.url + '/chat/completions' : gem ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' : or ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + (pv ? pv.key : gem ? E.GEMINI_API_KEY : or ? E.OPENROUTER_API_KEY : E.GROQ_API_KEY), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  const j = await r.json().catch(() => ({})); const e = j.error || j.choices?.[0]?.error;
  if (!r.ok || e) { const x = Error(`${LABEL[which]} ${r.status}`); x.status = r.status !== 200 ? r.status : Number(e?.code) || 500; x.wait = Number(r.headers.get('retry-after')) || 20; throw x; }
  const out = L.parseJson(j.choices?.[0]?.message?.content); if (kind === 'B' ? validB(out) : kind === 'C' ? validC(out) : validA(out)) return out; job.badAnswers++; return null;
}
// 17. Errors: overloaded or failing models are skipped for this company and the next model is tried in the same run.
async function ask(which, text, kind) {
  if (job.off[which] || used(which) >= CAP(which)) return null;
  for (let t = 0; t < 3; t++) {
    try { const f = await llm(which, text, kind); await sleep(which === 'gemini' ? 7000 : which === 'judge' ? 3200 : which === 'third' ? 5000 : PROV[which] ? 2500 : 1500); return f; }
    catch (e) {
      job.errs[e.message] = (job.errs[e.message] || 0) + 1; job.errors++;
      if (which === 'judge' && (e.status >= 500 || e.status === 404) && nextOr()) { t = -1; continue; }
      if (which === 'gemini' && (e.status >= 500 || e.status === 429 || e.status === 404) && (e.status === 429 || e.status === 404 || (job.fails.gemini = (job.fails.gemini || 0) + 1) >= 2) && nextGemini()) { t = -1; continue; }
      if ([401, 402, 403, 404].includes(e.status) || (e.status === 429 && (e.wait > 180 || t === 2))) { job.off[which] = true; return null; }
      if (e.status >= 500) { if ((job.fails[which] = (job.fails[which] || 0) + 1) >= 4) job.off[which] = true; return null; }
      await sleep((e.status === 429 ? e.wait + 1 : 6) * 1000);
    }
  }
  return null;
}
const mxCache = new Map();
async function mx(email) { if (!email) return ''; const d = email.split('@')[1]; if (!mxCache.has(d)) { try { const m = await dns.resolveMx(d); mxCache.set(d, m.some((x) => x.exchange) ? 'Domain OK (mailbox not tested)' : 'No mail server'); } catch (e) { mxCache.set(d, ['ENOTFOUND', 'ENODATA'].includes(e.code) ? 'No mail server' : 'Not checked'); } } return mxCache.get(d); }
const okModel = (w) => !job.off[w] && used(w) < CAP(w) && (w !== 'gemini' || E.GEMINI_API_KEY);
async function role(kind, text, avoid) {
  await loadExtras();
  const all = ['second', 'gemini', 'third', ...EXTRA_IDS, 'gemini', 'judge'], turn = job.turn++, order = all.map((_, i) => all[(i + turn) % all.length]);
  for (const w of order) { if (!okModel(w) || FAMILY[w] === avoid) continue; const f = await ask(w, text, kind); if (f) return [w, f]; }
  return null;
}
async function judgeOne(c) {
  await loadExtras(); const fams = new Set(['second', 'gemini', 'third', 'judge', ...EXTRA_IDS].filter(okModel).map((w) => FAMILY[w])); if (fams.size < 2) return 'stop';
  const text = L.focus(c.text, 13000, ICP.boostRe), a = await role('A', text, ''); if (!a) return fams.size < 2 ? 'stop' : 'next';
  const b = await role('B', L.focus(c.text, 6000), FAMILY[a[0]]); if (!b) { if (!job.oneLeft) { job.oneLeft = true; job.notes.push('Second AI not available: rest waits in the queue'); } return 'stop'; }
  saveScore(c, a[1], b[1], `${LABEL[a[0]]} read the facts; ${LABEL[b[0]]} buyer check`); return 'next';
}
const BLOGISH = /\/(blogs?|insights?|articles?|news|resources|guides?|posts?|knowledge|learn|faqs?)(\/|$)|\/\d{4}\/\d{2}\//i;
// Score from saved facts (no AI call). Signal quotes must come from a page that is not a blog post or article.
function saveScore(c, A, B, label, count = true) {
  const parts = String(c.text || '').split(L.SEP), urls = String(c.pages || '').split(' ');
  const signalText = parts.filter((_, i) => !BLOGISH.test(urls[i] ? new URL(urls[i]).pathname : '')).join(L.SEP);
  const addr = R.addresses(c.text || ''), office = R.officeCountry(addr, ''), strong = R.countryFromText([A.summary, A[ICP.requirements[0]?.key]?.quote].join(' . '), true), phrase = strong.country || office.country ? null : R.countryFromText(c.text || ''), guess = strong.country ? strong : office.country ? office : phrase.country ? phrase : { country: R.countryByTld(c.domain) || R.countryByMentions(c.text || ''), city: '' };
  const ctx = { text: c.text || '', signalText, excludeRe: excludeRe(), allowSolo: /^(yes|true|1)$/i.test(String(S.allow_freelancers ?? ICP.target.allow_solo ?? '')), solo: R.soloSignals(c.text || ''), liSize: c.li_size || '', good: num('good_min_score', ICP.thresholds.good), maybe: num('maybe_min_score', ICP.thresholds.maybe) };
  const s = R.score(A, B, ctx, ICP);
  const second = `${label}: ${String(B?.buyer || '').toLowerCase()}${B?.reason ? ' (' + L.norm(B.reason).slice(0, 160) + ')' : ''}`;
  const summary = L.norm(A.summary || B?.what_they_do || '').slice(0, 220), other = R.footerCompany(c.text || '', c.name || '', c.domain);
  db.prepare("UPDATE co SET status='judged',judged=?,country=?,city=?,addr=?,facts=?,score=?,fit=?,why=?,proof=?,second=?,team=?,reason=?,flag=?,ver=3,pdone=0,exported=0 WHERE domain=?").run(now(), guess.country || 'Not stated', guess.city || '', JSON.stringify(addr), JSON.stringify([A, B]), s.score, s.fit, s.why.join(', ') + (summary ? '. ' + summary : ''), s.proof.map((q) => '"' + q + '"').join('\n'), second, s.size ? String(s.size) : '', s.reason || '', other ? 'footer names another company: ' + other : '', c.domain);
  if (count && job) { const k = s.fit.toLowerCase(); job[k] = (job[k] || 0) + 1; const bb = (job.by[srcLabel(c.source)] ||= { Good: 0, Maybe: 0, Parked: 0, No: 0 }); bb[s.fit]++; }
  return s;
}
// Re-score every judged company from its saved facts; ask the buyer check again where the old answer can't be trusted.
async function rescoreAll(reask) {
  const rows = db.prepare("SELECT * FROM co WHERE status='judged' AND ver=3").all(); let redoB = 0, n = 0;
  for (const c of rows) {
    let A, B; try { [A, B] = JSON.parse(c.facts || '[]'); } catch {} if (!A) continue;
    let label = String(c.second || '').split(' buyer check')[0] + ' buyer check';
    const weak = /GPT-OSS 20B buyer check/.test(c.second || '') || (String(B?.buyer).toLowerCase() === 'no' && !B?.quote);
    const s0 = saveScore(c, A, B, label, false);
    if (reask && weak && s0.fit !== 'No') { const avoid = /^GPT-OSS/.test(c.second || '') ? 'oss' : /^Nemotron/.test(c.second || '') ? 'nvidia' : /^Qwen/.test(c.second || '') ? 'qwen' : /^Gemini/.test(c.second || '') ? 'gemini' : ''; const b = await role('B', L.focus(c.text, 6000), avoid); if (b) { redoB++; saveScore(db.prepare('SELECT * FROM co WHERE domain=?').get(c.domain), A, b[1], `${String(c.second).split(' read the facts')[0]} read the facts; ${LABEL[b[0]]} buyer check`, false); } }
    n++; job.step = `re-scoring ${n}/${rows.length}`;
  }
  // leads scored by the old (v1/v2) rules go back to the queue for a full check
  const old = db.prepare("UPDATE co SET status='ready' WHERE status='judged' AND (ver IS NULL OR ver<3) AND text IS NOT NULL AND text<>''").run().changes;
  db.prepare("UPDATE co SET deck=NULL, exported=0 WHERE status='judged'").run();
  db.prepare("UPDATE co SET fit=NULL WHERE status<>'judged'").run();
  return { rescored: n, buyerAskedAgain: redoB, oldRequeued: old };
}
async function judgeAll() {
  const q = { intent: num('budget_intent', 40), inbox: num('budget_inbox', 5), directories: num('budget_directories', 15), search: num('budget_search', 5), registries: num('budget_registries', 0) };
  const cap = Math.min(num('companies_judged_per_day', 60), job.maxJudge ?? 1e9), order = [];
  for (const [b, n] of Object.entries(q)) order.push(...db.prepare("SELECT domain FROM co WHERE status='ready' AND bucket=? ORDER BY rank DESC LIMIT ?").all(b, n).map((r) => r.domain));
  for (const r of db.prepare("SELECT domain FROM co WHERE status='ready' ORDER BY rank DESC LIMIT 1000").all()) if (!order.includes(r.domain)) order.push(r.domain);
  let n = 0; for (const d of order) { if (n >= cap) break; const c = db.prepare('SELECT * FROM co WHERE domain=?').get(d); n++; if (await judgeOne(c) === 'stop') { job.notes.push('AI limits reached: rest stays in the queue'); break; } }
}
// ---------- 11/12. contacts for every Good and Maybe lead: public business details only, nothing sent to an AI ----------
const chAuth = () => ({ Authorization: 'Basic ' + Buffer.from(E.COMPANIES_HOUSE_API_KEY + ':').toString('base64') });
const chName = (n) => { const [a, b] = n.split(', '); return ((b || '').split(' ')[0] + ' ' + a).toLowerCase().replace(/(^|[\s'-])[a-z]/g, (z) => z.toUpperCase()).trim(); };
const flatName = (s) => String(s).toLowerCase().replace(/\b(ltd|limited|llp|plc|uk|the|group)\b/g, '').replace(/[^a-z0-9]/g, '');
async function chDirectors(no, name) {
  if (!E.COMPANIES_HOUSE_API_KEY) return { dirs: [], no: '' };
  try {
    if (!no) { const r = await fetch('https://api.company-information.service.gov.uk/search/companies?' + new URLSearchParams({ q: name, items_per_page: '5' }), { headers: chAuth(), signal: AbortSignal.timeout(20000) }); if (!r.ok) return { dirs: [], no: '' }; const hit = ((await r.json()).items || []).find((x) => x.company_status === 'active' && flatName(x.title) === flatName(name) && flatName(name).length >= 4); if (!hit) return { dirs: [], no: '' }; no = hit.company_number; }
    const r = await fetch('https://api.company-information.service.gov.uk/company/' + no.padStart(8, '0') + '/officers?items_per_page=20', { headers: chAuth(), signal: AbortSignal.timeout(20000) });
    return r.ok ? { dirs: ((await r.json()).items || []).filter((x) => x.officer_role === 'director' && !x.resigned_on).map((x) => chName(x.name)), no: no.padStart(8, '0') } : { dirs: [], no: '' };
  } catch { return { dirs: [], no: '' }; }
}
async function findPeople(max) {
  for (const c of db.prepare("SELECT * FROM co WHERE status='judged' AND fit IN('Good','Maybe') AND pdone=0 ORDER BY fit='Good' DESC, score DESC LIMIT ?").all(max)) {
    let raw = '', cand = [];
    try {
      let robots = ''; try { const rb = await get(new URL('/robots.txt', c.website).href); if (rb.status === 200 && !/<html/i.test(rb.body)) robots = rb.body; } catch {}
      const urls = new Set([c.website, ...String(c.pages || '').split(' ').filter((u) => /about|team|contact|people|story|company/i.test(u))]);
      for (const path of ['/about', '/about-us', '/team', '/our-team']) urls.add(new URL(path, c.website).href);
      let n = 0; for (const u of urls) { if (n >= 7) break; if (!L.robotsAllows(robots, new URL(u).pathname)) continue; n++; await sleep(700); try { const r = await get(u); if (r.status === 200 && /html/i.test(r.type) && L.rootDomain(r.url) === c.domain) { const t = L.htmlToText(r.body); raw += ' ' + t; for (const f of [...L.peopleFrom(t), ...R.jsonLdPeople(r.body)]) if (R.realName(f.name)) cand.push({ ...f, page: r.url }); } } catch {} }
      const ch = c.country === 'UK' ? await chDirectors(L.companyNo(raw) || (/^\d{8}$/.test(c.reg_id || '') ? c.reg_id : ''), c.name) : { dirs: [], no: '' };
      if (ch.no) db.prepare('UPDATE co SET reg_id=? WHERE domain=?').run(ch.no, c.domain);
      const lis = []; for (const q of [`site:linkedin.com/in "${c.name}" founder OR CEO OR "managing director" OR owner OR director`, `"${c.name}" ${c.city || c.country} founder OR "managing director" linkedin`]) { for (const r of await viaPeople(q, c.country)) { const x = L.personFromLinkedIn(r.title, r.url, c.name, r.snippet); if (x && R.realName(x.name) && !lis.some((y) => y.url === x.url)) lis.push(x); } if (lis.length) break; }
      const same = (a, b) => { const x = a.toLowerCase().split(/\s+/), y = b.toLowerCase().split(/\s+/); return x[x.length - 1] === y[y.length - 1] && x[0][0] === y[0][0]; };
      const srcs = (nm) => [cand.find((x) => same(x.name, nm)) && 'their website', lis.find((x) => same(x.name, nm)) && 'LinkedIn search result', ch.dirs.find((x) => same(x, nm)) && 'Companies House'].filter(Boolean);
      const pool = [...cand, ...lis, ...ch.dirs.map((nm) => ({ name: nm, role: 'Director' }))];
      let p = pool.find((x) => srcs(x.name).length >= 2) || null, src = p ? 'CONFIRMED by ' + srcs(p.name).join(' + ') : '';
      if (p && !/founder|ceo|chief|managing|owner|director|partner|principal/i.test(p.role)) { const better = pool.find((x) => same(x.name, p.name) && /founder|ceo|managing|owner|director/i.test(x.role)); if (better) p = { ...p, role: better.role }; }
      if (!p && ch.dirs.length === 1) { p = { name: ch.dirs[0], role: 'Director' }; src = 'Companies House: only active director (official register)'; }
      const li = p ? lis.find((x) => same(x.name, p.name)) : null, maybe = !p ? (cand[0] || lis.find((x) => x.strong) || lis[0]) : null;
      if (maybe) src = `UNCONFIRMED: maybe ${maybe.name}, ${maybe.role} (${maybe.page ? 'only on their own page' : 'only on LinkedIn'}; needs a second source)`;
      const mails = L.emailsFrom(raw, raw, c.domain).concat(String(c.emails || '').split(',').filter(Boolean));
      const named = p ? mails.find((e) => R.emailLabel(e, p.name) === 'Named person') : '';
      const best = named || L.pickEmail(String(c.emails || '').split(',').filter(Boolean)).email || '';
      db.prepare('UPDATE co SET person=?,prole=?,psource=?,plink=?,pdone=1,email=?,etype=?,mx=? WHERE domain=?').run(p?.name || '', p?.role || '', src, li?.url || maybe?.url || '', DNC.has(best) ? '' : best, R.emailLabel(best, p?.name || ''), await mx(best), c.domain);
      if (p) job.people++;
    } catch (x) { err('contacts ' + c.domain + ': ' + x.message); db.prepare('UPDATE co SET pdone=1 WHERE domain=?').run(c.domain); }
  }
}
async function viaPeople(q, country) {
  if (!E.SCRAPINGDOG_API_KEY || job.sdOff) return [];
  try { const r = await fetch(`https://api.scrapingdog.com/google?${new URLSearchParams({ api_key: E.SCRAPINGDOG_API_KEY, query: q, results: '10', ...(I.searchCode(ICP, country) ? { country: I.searchCode(ICP, country) } : {}) })}`, { signal: AbortSignal.timeout(45000) }); if (!r.ok) return []; use('sd', 5); job.credits += 5; return ((await r.json()).organic_results || []).map((x) => ({ title: x.title || '', url: L.realUrl(x.link || ''), snippet: x.snippet || '' })).filter((x) => x.url); } catch { return []; }
}
// ---------- signals: one public, quoted fact per lead that makes slide 2 relatable ----------
const SKIP_SITES = /(linkedin|glassdoor|indeed|ambitionbox|naukri|facebook|instagram|twitter|x\.com|youtube|tiktok|justdial|trustpilot|reddit|quora|crunchbase|zoominfo|rocketreach|apollo\.io)\./i;
const priority = () => Object.keys(I.signalTypes(ICP));
async function signalOne(c) {
  const hits = (await viaSD(`"${c.name}" -site:${c.domain}`, c.country)).filter((h) => h.snippet && !SKIP_SITES.test(L.host(h.url) + '.') && L.norm(h.title + ' ' + h.snippet).toLowerCase().includes(L.norm(c.name).toLowerCase())).slice(0, 6);
  const own = L.focus(c.text || '', 5000), src = [{ url: c.website, text: own }, ...hits.map((h) => ({ url: h.url, text: h.title + ' . ' + h.snippet }))];
  const text = src.map((x, i) => `SOURCE ${i + 1}: ${x.url}\n${x.text}`).join('\n\n');
  let got = null; const r = await role('C', text, '');
  if (r) for (const g of (r[1].signals || []).sort((a, b) => priority().indexOf(a.type) - priority().indexOf(b.type))) {
    const q = L.norm(g.quote), s = src.find((x) => x.url === g.source && L.norm(x.text).toLowerCase().includes(q.toLowerCase())) || src.find((x) => L.norm(x.text).toLowerCase().includes(q.toLowerCase()));
    if (priority().includes(g.type) && q.split(' ').length >= 5 && s) { got = { type: g.type, quote: q, url: s.url, ai: LABEL[r[0]] }; break; }
  }
  if (!got) { let f = {}; try { f = JSON.parse(c.facts || '{}'); } catch {} if (Array.isArray(f)) f = f[0] || {};
    if (f.hiring?.value && f.hiring.quote) got = { type: 'hiring', quote: L.norm(f.hiring.quote), url: c.website, ai: 'site facts' };
    }
  db.prepare('UPDATE co SET sig=? WHERE domain=?').run(JSON.stringify(got || {}), c.domain);
  if (got) job.signals = (job.signals || 0) + 1;
}
async function findSignals(domains, redo) {
  const rows = db.prepare("SELECT * FROM co WHERE status='judged' AND ver=3 AND fit IN('Good','Maybe') AND pdone=1").all().filter((c) => (domains ? domains.includes(c.domain) : redo || c.sig == null));
  for (const c of rows) { try { await signalOne(c); } catch (e) { err('signal ' + c.domain + ': ' + e.message); } }
}
// ---------- outreach drafts: an email + LinkedIn note per Good/Maybe lead, from icp.json templates (nothing is sent) ----------
async function makePacks(domains, redo) {
  const all = db.prepare("SELECT * FROM co WHERE status='judged' AND ver=3 AND fit IN('Good','Maybe') AND pdone=1").all();
  const rows = all.filter((c) => (domains ? domains.includes(c.domain) : redo || (!c.deck && !c.exported)));
  let n = 0;
  for (const c of rows) {
    try { const p = O.pack(c, S, ICP); db.prepare('UPDATE co SET deck=?,subj=?,mail=?,li_note=? WHERE domain=?').run(p.file, p.subject, p.text, p.liNote || '', c.domain); n++; }
    catch (e) { err('outreach ' + c.domain + ': ' + e.message); }
  }
  if (job) job.packs = (job.packs || 0) + n;
  return n;
}
// ---------- run ----------
async function run(b) {
  const t0 = Date.now(); const step = async (n, f) => { job.step = n; try { await f(); } catch (e) { err(n + ': ' + e.message); } };
  const cfg = b.lists || {}, m = b.mode || 'full';
  await step('inbox', () => takeInbox(b.inbox));
  if (m === 'full' || m === 'intent') await step('intent search', () => findIntent(cfg));
  if (m === 'full' || m === 'deep') await step('LinkedIn, Peerlist, Product Hunt', () => findDeep(cfg));
  if (m === 'full') { await step('directories', () => findDirectories(cfg)); await step('search', () => findSearch(cfg)); await step('companies house', () => findCompaniesHouse(cfg)); }
  await step('reading websites', () => pool(db.prepare("SELECT * FROM co WHERE status='new' ORDER BY bucket='inbox' DESC LIMIT ?").all(num('sites_per_day', 400)), 6, readSite));
  if (m !== 'people') await step('judging', judgeAll);
  await step('contacts', () => findPeople(b.maxPeople ?? 300));
  if (!/^(no|false|0|off)$/i.test(String(S.make_outreach ?? 'yes').trim())) { await step('signals', () => findSignals()); await step('outreach packs', () => makePacks()); }
  job.waiting = db.prepare("SELECT count(*) n FROM co WHERE status='ready'").get().n; job.minutes = Math.round((Date.now() - t0) / 6000) / 10; job.waiting_by = db.prepare("SELECT bucket,count(*) n FROM co WHERE status='ready' GROUP BY bucket").all(); if (m === 'full' && !b.maxJudge) mark('ran:' + istDate().slice(0, 10)); job.step = 'done'; job.done = true;
}
const SRC = { 'Search': 'Google search (company own site)', 'Intent search': 'Google search for buying-signal wording', 'Companies House': 'Companies House register', 'clutch.co': 'Clutch profile', 'goodfirms.co': 'GoodFirms profile', 'designrush.com': 'DesignRush profile', 'sortlist.com': 'Sortlist profile', 'sortlist.co.uk': 'Sortlist profile', 'peerlist.io': 'Peerlist profile', 'producthunt.com': 'Product Hunt page', 'linkedin.com': 'LinkedIn company page', 'experts.webflow.com': 'Webflow Experts profile', 'shopify.com': 'Shopify Partners profile', 'ecosystem.hubspot.com': 'HubSpot Solutions profile', 'behance.net': 'Behance profile', 'dribbble.com': 'Dribbble profile', 'Inbox': 'Added by hand', 'agencyspotter.com': 'Agency Spotter profile', 'topdevelopers.co': 'TopDevelopers profile', 'partnersdirectory.withgoogle.com': 'Google Partners profile', 'thedrum.com': 'The Drum profile' };
const srcLabel = (s) => SRC[s] || s || 'Unknown';
function results() {
  const rows = db.prepare("SELECT * FROM co WHERE status='judged' AND ver=3 AND exported=0 AND (fit='Parked' OR (fit IN('Good','Maybe') AND pdone=1)) ORDER BY fit='Good' DESC, score DESC").all().filter((c) => !DNC.has(c.domain));
  const row = (c) => ({ 'Found on': istDate(), Company: c.name, Website: c.website, Country: c.country, City: c.city, Source: srcLabel(c.source) + (c.found_via ? ' via ' + c.found_via : ''), 'Registry ID': c.reg_id, 'Industry code': c.sic, 'Score (0-10)': c.score, Fit: c.fit, Why: c.why, 'Proof (quotes from their site)': c.proof, 'Buyer check (2nd AI)': c.second, 'Team size': c.team || (c.li_size ? 'LinkedIn: ' + c.li_size : ''), 'Contact name': c.person || '', 'Contact role': c.prole || '', Email: c.email, 'Email type': c.etype, 'Email domain check': c.mx, 'LinkedIn search': 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(c.name + ' founder'), 'Your decision': '', Notes: '', 'Sent on': '', Domain: c.domain, 'Found at (page)': c.found_url || 'Not recorded', 'Search used': c.found_q || '', 'Pages read': c.pages || '', 'Contact source': c.psource || '', 'LinkedIn profile': c.plink || '', 'Office address (from their site)': R.cleanAddress(JSON.parse(c.addr || '{}').sample || ''), 'Email subject': c.subj || '', 'Email draft': c.mail || '', 'Draft file': c.deck || '', 'Ready to send': ready(c), 'LinkedIn note': c.li_note || '' });
  const pack = (a) => ({ count: a.length, domains: a.map((c) => c.domain), values: a.map((c) => { const r = row(c); return ROWS.map((k) => r[k] ?? ''); }) });
  return { leads: pack(rows.filter((c) => c.fit !== 'Parked')), parked: pack(rows.filter((c) => c.fit === 'Parked')) };
}
function ready(c) {
  if (c.fit === 'Parked') return '';
  const miss = [!c.person && 'no confirmed contact name', !c.email && !c.plink && 'no email or LinkedIn profile', c.mx === 'No mail server' && 'email domain has no mail server', !N(S.sender_name || ICP.product.sender_name) && 'sender name not set', !N(S.sender_address || ICP.product.sender_address) && 'sender postal address not set', c.flag].filter(Boolean);
  const via = c.email ? 'email' : c.plink ? 'LinkedIn (no email found)' : '';
  return miss.length ? 'No: ' + miss.join('; ') + (via ? '. Channel: ' + via : '') : 'Yes, by ' + via;
}
const N = (x) => String(x ?? '').trim();
function rejected() {
  const rows = db.prepare("SELECT domain,name,website,reason,proof,why,judged,found,source,status,fit FROM co WHERE status='rejected' OR (status='judged' AND fit='No') ORDER BY coalesce(judged,found) DESC").all();
  return rows.map((c) => [String(c.judged || c.found || '').slice(0, 10), c.name || c.domain, c.website, c.domain, c.reason || (c.fit === 'No' ? 'failed a must-have' : ''), String(c.proof || '').split('\n')[0].slice(0, 300) || (c.status === 'judged' ? String(c.why || '').replace(/^[^.]*\.\s*/, '').slice(0, 200) : ''), srcLabel(c.source), '']);
}
const ROWS = ['Found on', 'Company', 'Website', 'Country', 'City', 'Source', 'Registry ID', 'Industry code', 'Score (0-10)', 'Fit', 'Why', 'Proof (quotes from their site)', 'Buyer check (2nd AI)', 'Team size', 'Contact name', 'Contact role', 'Email', 'Email type', 'Email domain check', 'LinkedIn search', 'Your decision', 'Notes', 'Sent on', 'Domain', 'Found at (page)', 'Search used', 'Pages read', 'Contact source', 'LinkedIn profile', 'Office address (from their site)', 'Email subject', 'Email draft', 'Draft file', 'Ready to send', 'LinkedIn note'];
function logRow(j, type) {
  const src = Object.entries(j.by || {}).map(([k, v]) => `${k}: ${v.Good}G/${v.Maybe}M/${v.Parked}P/${v.No}N`).join('; ');
  const errs = Object.entries(j.errs || {}).map(([k, v]) => `${k} x${v}`).join(', ');
  return [j.started, type || 'Find & score', src || '-', j.names + j.found, j.found, (j.good || 0) + (j.maybe || 0) + (j.parked || 0) + (j.no || 0), j.good || 0, j.maybe || 0, j.parked || 0, j.no || 0, j.errors, Object.values(j.ai || {}).reduce((a, b) => a + b, 0), j.waiting ?? '', `Read ${j.read} sites, ${j.rejectedRead || 0} dropped before AI. Contacts found: ${j.people}. Outreach packs: ${j.packs || 0}. Scrapingdog credits: ${j.credits}. ${j.minutes} min.` + (errs ? ' Errors: ' + errs + '.' : '') + (j.notes.length ? ' ' + j.notes.join(' | ').slice(0, 300) : '')];
}
const send = (res, o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
if (require.main === module) http.createServer(async (req, res) => {
  try {
    let raw = ''; for await (const c of req) { raw += c; if (raw.length > 5e6) return send(res, { error: 'too big' }, 413); } const b = raw ? JSON.parse(raw) : {};
    if (req.url === '/health') return send(res, { ok: true });
    if (req.url === '/status') return send(res, { ...(job || { done: true }), queue: db.prepare('SELECT status,count(*) n FROM co GROUP BY status').all(), today: db.prepare('SELECT kind,n FROM usage WHERE day=?').all(day()) });
    if (req.url === '/run' && req.method === 'POST') {
      if (job && !job.done) return send(res, { started: false, reason: 'already running' });
      S = b.settings || {}; DNC = new Set((b.dnc || []).flatMap((x) => { const v = String(x || '').trim().toLowerCase(); return v ? (v.includes('@') ? [v] : [L.rootDomain(v)]) : []; })); KNOWN = new Set((b.known || []).map((x) => String(x || '').toLowerCase()).filter(Boolean));
      for (const d of KNOWN) db.prepare('UPDATE co SET exported=1 WHERE domain=?').run(d);
      for (const d of (b.recheck || []).map((x) => L.rootDomain(String(x || ''))).filter(Boolean)) db.prepare("UPDATE co SET status='new',fit=NULL,reason='',judged=NULL,exported=0,pdone=0,ver=3 WHERE domain=?").run(d);
      const today = 'ran:' + istDate().slice(0, 10); if (b.auto && seen(today)) return send(res, { started: false, reason: 'already ran today' });
      ICP = I.load();
      oi = -1; orModel = ''; FAMILY.judge = 'nvidia'; LABEL.judge = 'Nemotron'; gi = 0; geminiModel = geminiPool[0] || ''; // each run starts from the first-choice models
      job = { started: istDate(), step: 'start', done: false, found: 0, names: 0, noSite: 0, dupes: 0, read: 0, turn: 0, ai: { judge: 0, second: 0, third: 0, fourth: 0, gemini: 0 }, off: {}, nemoFails: 0, badAnswers: 0, people: 0, waits: 0, errs: {}, fails: {}, deep: {}, parked: 0, rejectedRead: 0, free: 0, freeOff: 0, credits: 0, good: 0, maybe: 0, no: 0, errors: 0, notes: [], by: {}, inbox: [], maxJudge: b.maxJudge }; run(b).catch((e) => { job.notes.push(scrub(e.message)); job.done = true; });
      return send(res, { started: true });
    }
    if (req.url === '/log') { const j = job || { by: {}, notes: [], ai: {} }; return send(res, { values: [logRow(j)], inbox: j.inbox || [] }); }
    if (req.url === '/results') return send(res, results());
    if (req.url === '/rejected') return send(res, { values: rejected() });
    if (req.url === '/rescore' && req.method === 'POST') { if (job && !job.done) return send(res, { started: false, reason: 'already running' }); S = b.settings || S; ICP = I.load(); job = { started: istDate(), step: 're-scoring', done: false, turn: 0, ai: { judge: 0, second: 0, third: 0, fourth: 0, gemini: 0 }, off: {}, errs: {}, fails: {}, credits: 0, badAnswers: 0, errors: 0, notes: [], by: {} }; rescoreAll(b.reask).then((r) => { job.result = r; job.done = true; job.step = 'done'; }).catch((e) => { job.notes.push(scrub(e.message)); job.done = true; }); return send(res, { started: true }); }
    if (req.url === '/outreach' && req.method === 'POST') { if (b.settings) S = b.settings; if (b.signals) { job = { turn: 0, ai: { judge: 0, second: 0, third: 0, fourth: 0, gemini: 0 }, off: {}, errs: {}, fails: {}, credits: 0, badAnswers: 0, errors: 0, notes: [], done: true }; await findSignals(b.domains, b.redo); } const n = await makePacks(b.domains, b.redo); return send(res, { made: n, rows: db.prepare("SELECT domain,name,subj,mail,deck FROM co WHERE deck IS NOT NULL AND deck<>''").all() }); }
    if (req.url === '/all') return send(res, db.prepare("SELECT * FROM co WHERE status='judged' AND ver=3").all().map(({ text, facts, ...r }) => r));
    if (req.url === '/ack' && req.method === 'POST') { for (const d of b.domains || []) db.prepare('UPDATE co SET exported=1 WHERE domain=?').run(d); return send(res, { ok: true }); }
    send(res, { error: 'not found' }, 404);
  } catch (e) { send(res, { error: scrub(e.message) }, 500); }
}).listen(3000, () => console.log('engine ready'));
