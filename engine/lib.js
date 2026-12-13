// Pure helpers: no network, no database. Tested by test.js
'use strict';
const SEP = ' ### ';
const DIRECTORY_HOSTS = ['clutch.co','goodfirms.co','designrush.com','sortlist.com','sortlist.co.uk','peerlist.io','producthunt.com','linkedin.com','webflow.com','shopify.com','hubspot.com','behance.net','dribbble.com','agencyspotter.com','topdevelopers.co','withgoogle.com','thedrum.com'];
const JUNK_HOSTS = ['facebook.com','instagram.com','twitter.com','x.com','youtube.com','youtu.be','google.com','google.co.in','google.co.uk','maps.app.goo.gl','wikipedia.org','medium.com','reddit.com','quora.com','justdial.com','sulekha.com','indiamart.com','tradeindia.com','yelp.com','yelp.co.uk','yell.com','glassdoor.com','glassdoor.co.in','glassdoor.co.uk','indeed.com','indeed.co.uk','naukri.com','ambitionbox.com','crunchbase.com','zaubacorp.com','tofler.in','tracxn.com','zoominfo.com','rocketreach.co','apollo.io','themanifest.com','upcity.com','semrush.com','expertise.com','g2.com','capterra.com','trustpilot.com','github.com','upwork.com','fiverr.com','freelancer.com','pinterest.com','threads.net','tiktok.com','amazon.com','amazon.in','gov.uk','gov.in','company-information.service.gov.uk','opencorporates.com','endole.co.uk','companycheck.co.uk','bark.com','urbancompany.com','agencyspotter.com','techbehemoths.com','selectedfirms.co','appfutura.com','mobileappdaily.com','extract.co','topdevelopers.co','topseos.com','wadline.com','f6s.com','wellfound.com','startupblink.com','ycombinator.com','thomsonlocal.com','linktr.ee','issuu.com','slideshare.net','scribd.com','vimeo.com','prnewswire.com','businesswire.com','forbes.com','yourstory.com','shiksha.com','collegedunia.com','magicbricks.com','99acres.com','houzz.com','houzz.in','houzz.co.uk','architizer.com','archdaily.com','threebestrated.in','threebestrated.co.uk','wordpress.com','blogspot.com','wixsite.com','weebly.com','about.me','notion.site','canva.com','adobe.com','microsoft.com','apple.com','cylex-uk.co.uk','freeindex.co.uk','scoot.co.uk','hotfrog.co.uk','thedrum.com','campaignlive.co.uk','prweek.com','prca.global','ricsfirms.com','architecture.com'];
const SECOND_LEVEL = new Set(['co','com','org','net','gov','ac','edu','ltd','plc','me','firm','gen','ind','nic','res','sch']);

function host(u) { try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); return x.hostname.toLowerCase().replace(/^www\d?\./, ''); } catch { return ''; } }
function rootDomain(u) {
  const p = host(u).split('.'); if (p.length < 2) return '';
  const n = p.length >= 3 && p[p.length - 1].length === 2 && SECOND_LEVEL.has(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join('.');
}
const onList = (h, list) => list.some((d) => h === d || h.endsWith('.' + d));
const isDirectory = (u) => onList(host(u), DIRECTORY_HOSTS);
const isJunk = (u) => { const h = host(u); return !h || onList(h, JUNK_HOSTS) || onList(h, DIRECTORY_HOSTS) || /\.(gov|edu|ac|nic)(\.|$)/.test(h); };

// Google sometimes returns google.com/url?...; only use it when the real address is readable.
function realUrl(u) {
  try { const x = new URL(u); if (/(^|\.)google\./.test(x.hostname) && x.pathname === '/url') { const t = x.searchParams.get('q') || x.searchParams.get('url') || ''; return /^https?:\/\//.test(t) ? t : ''; } return u; } catch { return ''; }
}
const LISTICLE = /\b(top|best|leading|list of)\b.{0,40}\b(\d+|agenc|compan|firms?|studios?|consult)|\b\d+\s*\+?\s*(top|best)\b|\b(jobs?|salary|vacanc|courses?|training institute|near me)\b/i;
const isListicle = (title, url) => LISTICLE.test(title || '') || /\/(blog|blogs|news|article|articles|top-|best-)/i.test(url || '');

// Only single-company profile pages count. List pages are ignored.
const PROFILE = [/agencyspotter\.com\/(?!(?:blog|search|about|login|signup|pricing|agencies|services|contact|resources|top)\b)[a-z0-9-]+\/?$/, /topdevelopers\.co\/profile\/[^/?]+\/?$/, /partnersdirectory\.withgoogle\.com\/partners\/\d+/, /thedrum\.com\/profile\/(?!search\b)[^/?]+\/?$/, /clutch\.co\/profile\//, /goodfirms\.co\/company\//, /designrush\.com\/agency\/profile\//, /sortlist\.[a-z.]+\/agency\//, /linkedin\.com\/company\/[^/?]+\/?$/, /experts\.webflow\.com\/profile\//, /webflow\.com\/@/, /shopify\.com\/(?:[a-z-]+\/)?partners\/directory\/partner\//, /ecosystem\.hubspot\.com\/(?:[a-z]+\/)?marketplace\/solutions\/[^/?]+/, /producthunt\.com\/products\/[^/?]+\/?$/, /behance\.net\/[^/?]+\/?$/, /dribbble\.com\/[^/?]+\/?$/, /peerlist\.io\/(company\/)?[^/?]+\/?$/];
const isProfile = (u) => PROFILE.some((r) => r.test(u)) && !/\/(search|directory|browse|jobs|shots|tags|designers|marketplace|explore)\/?$/.test(u);

function nameFromTitle(title) {
  let t = String(title || '').replace(/\s+/g, ' ').replace(/\.\.\.|…/g, '').trim();
  t = t.split(/\s+[|–—·•]\s+|\s+-\s+|:\s+/)[0];
  t = t.replace(/\b(reviews?( and clients)?|company profile|services? & company info|overview|on behance|on dribbble|resume of)\b.*$/i, '').replace(/\s+in\s+[A-Z][a-z]+(,\s*[A-Z][a-z]+)?$/, '').trim();
  return t.length >= 2 && t.length <= 60 ? t : '';
}
const STOP = new Set('the and for of in a an agency agencies digital marketing design designs web studio studios company companies ltd limited llp pvt private inc solutions services technologies technology group india uk london media creative consulting consultants consultancy software seo branding pr'.split(' '));
const tokens = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 1);
function nameMatches(name, domain, title) {
  const all = tokens(name); const key = all.filter((w) => !STOP.has(w)); const d = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  const joined = all.join('');
  if (joined.length >= 4 && (d === joined || d.startsWith(joined) || (d.length >= 5 && joined.startsWith(d)))) return true;
  if (!key.length) return false;
  if (!key.every((w) => d.includes(w))) return key.length >= 2 && key.every((w) => tokens(title).includes(w)) && key.some((w) => w.length >= 4 && d.includes(w));
  return key.some((w) => w.length >= 4) || key.length >= 2;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', hellip: '...', copy: '(c)' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : ' '; } return ENT[e.toLowerCase()] ?? ' '; });
const norm = (s) => String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
function htmlToText(html) {
  return norm(decode(String(html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|li|h\d|section|tr|article)>|<br\s*\/?>/gi, ' . ').replace(/<[^>]+>/g, ' ')).replace(/(\s*\.\s*){2,}/g, '. '));
}
const titleOf = (html) => norm(decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '')).slice(0, 160);

const PAGE_RANK = [[/pric|rates|engagement|retainer/i, 6], [/contact/i, 5], [/about|who-we-are|company/i, 4], [/services?|what-we-do|capabilit/i, 4], [/career|jobs|join-us|hiring/i, 3], [/work|case|portfolio|clients/i, 2]];
function innerLinks(html, base, max) {
  const out = new Map(); const root = rootDomain(base);
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
    let u; try { u = new URL(decode(m[1]), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || rootDomain(u.href) !== root || /\.(pdf|jpe?g|png|zip|mp4|svg|webp|docx?)$/i.test(u.pathname)) continue;
    u.search = ''; u.hash = ''; const path = u.pathname.replace(/\/+$/, ''); if (!path) continue;
    const depth = path.split('/').length - 1; if (/\/(blog|news|tag|category|author)\//i.test(path)) continue;
    const r = Math.max(0, ...PAGE_RANK.map(([re, s]) => re.test(path) ? s : 0)) - (depth - 1) * 1.5;
    if (r > 0 && !out.has(u.href)) out.set(u.href, r);
  }
  // one best page per kind, so five service pages don't crowd out contact/about
  const picked = [], kinds = new Set();
  for (const [u] of [...out].sort((a, b) => b[1] - a[1])) { const k = PAGE_RANK.findIndex(([re]) => re.test(new URL(u).pathname)); if (kinds.has(k)) continue; kinds.add(k); picked.push(u); if (picked.length >= max) break; }
  return picked;
}

const ROLE = /^(info|hello|hi|contact|contactus|enquir(y|ies)|inquir(y|ies)|sales|business|bd|team|office|mail|admin|connect|work|projects?|newbusiness|studio|hey|support|help|care)$/i;
const BAD_LOCAL = /^(noreply|no-reply|donotreply|privacy|dpo|gdpr|legal|abuse|careers?|jobs?|hr|recruit.*|example|your.*|name|user|email|test|john.*doe|sentry.*|.*[0-9a-f]{16,}.*)$/i;
function emailsFrom(html, text, domain) {
  let h = decode(String(html));
  try { h = h.replace(/mailto:([^"'?>\s]+)/gi, (m, a) => { try { return ' ' + decodeURIComponent(a) + ' '; } catch { return m; } }); } catch {}
  const set = new Set();
  for (const s of [h, text]) for (const m of s.matchAll(/[a-z0-9._%+-]{1,40}@[a-z0-9.-]+\.[a-z]{2,10}/gi)) {
    const e = m[0].toLowerCase().replace(/^[.]+|[.]+$/g, ''); const [l, d] = e.split('@');
    if (/\.(png|jpe?g|gif|webp|svg|css|js)$/.test(d) || BAD_LOCAL.test(l) || rootDomain(d) !== domain) continue; set.add(e);
  }
  return [...set];
}
function pickEmail(list) {
  const pref = ['hello', 'info', 'contact', 'enquiries', 'enquiry', 'sales', 'business'];
  const r = (e) => { const l = e.split('@')[0]; const i = pref.indexOf(l); return i >= 0 ? i : ROLE.test(l) ? (/support|help|care|admin/.test(l) ? 30 : 10) : 50; };
  const e = [...list].sort((a, b) => r(a) - r(b))[0];
  return e ? { email: e, type: ROLE.test(e.split('@')[0]) ? 'role' : 'personal' } : { email: '', type: '' };
}

// Removed before any text goes to an AI provider: emails, phones, and names shown next to a job title.
function redact(t) {
  return norm(t).replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]').replace(/(?:\+|\b0)\d[\d\s().-]{7,16}\d/g, '[phone]')
    .replace(/\b(?:(?:Mr|Ms|Mrs|Dr)\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z'.-]+){1,2}(?=\s*[,.\-|]?\s*(?:Co-?Founder|Founder|CEO|CTO|COO|CMO|Managing Director|Director|Owner|Partner|Head of|Manager)\b)/g, '[name]')
    .replace(/\b(Co-?Founder|Founder|CEO|Managing Director|Director|Owner)(\s*[,:\-|]\s*|\s+)[A-Z][a-z]+\s+[A-Z][a-z]+\b/g, '$1$2[name]');
}

// Generic page checks. What counts as "relevant" comes from the ICP (config/icp.json): see icp.js.
const KW = { prod: /\b(add to cart|free trial|start your trial|app store|download the app|shop now|checkout)\b/gi, parked: /\b(domain (is|may be) for sale|buy this domain|parked|under construction|account suspended)\b|coming soon\b.{0,40}$/i };
// relevant: regex of words that show the company might fit; boost: regex of words that show a buying signal.
function prefilter(text, relevant, boost) {
  const n = (re) => (re ? text.match(new RegExp(re.source, 'gi')) || [] : []).length;
  if (text.length < 400) return { ok: false, why: 'almost no text on the site', rank: 0 };
  if (text.length < 3000 && KW.parked.test(text)) return { ok: false, why: 'parked or unfinished site', rank: 0 };
  const rel = n(relevant), sig = n(boost), prod = n(KW.prod);
  if (relevant && rel === 0 && sig === 0) return { ok: false, why: 'nothing on the site matches the target profile', rank: 0 };
  return { ok: true, why: '', rank: Math.min(sig, 5) * 4 + Math.min(rel, 6) - Math.min(prod, 5) * 2 };
}

// The AI only supplies facts + quotes. This code checks the quotes and does the scoring.
// Quotes may be joined with "..." by the AI: every part must still be on the page, word for word.
function quoteOk(q, text) {
  const t = norm(text).toLowerCase(); const parts = norm(q).toLowerCase().split(/\s*(?:\.\.\.|…)\s*/).map((x) => x.replace(/^["'.\s]+|["'.\s]+$/g, '')).filter((x) => x.length >= 4);
  return parts.length > 0 && parts.join(' ').length >= 8 && parts.every((p) => t.includes(p));
}
// Drops repeated menu text, then keeps the openings plus the sentences that matter for scoring.
const SIGNAL = /team of|\d+\+?\s*(people|employees|staff|professionals|experts|specialists)|our clients|clients include|trusted by|worked with|case stud|portfolio|hiring|vacanc|open (roles|positions)|join (us|our)|current roles|we help|based in|pricing/i;
function focus(text, max, extra) {
  const seen = new Set(), s = [];
  for (const x of norm(text.replaceAll(SEP, ' . ')).split(/(?<=[.!?])\s+/)) { const k = x.toLowerCase(); if (x.length < 3 || seen.has(k)) continue; seen.add(k); s.push(x); }
  const keep = new Set(); let n = 0; const take = (i) => { if (!keep.has(i) && n + s[i].length + 1 <= max) { keep.add(i); n += s[i].length + 1; } };
  for (let i = 0; i < s.length && n < max * 0.25; i++) take(i);
  s.forEach((x, i) => { if (SIGNAL.test(x) || (extra && extra.test(x))) take(i); }); s.forEach((x, i) => take(i));
  return s.filter((x, i) => keep.has(i)).join(' ');
}
function parseJson(s) { const t = String(s || '').replace(/<think>[\s\S]*?<\/think>/g, ''); const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b <= a) return null; try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; } }

function robotsAllows(txt, path) {
  let groups = [], cur = null, lastUA = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(#.*)?$/i.exec(raw); if (!m) continue; const k = m[1].toLowerCase(), v = m[2];
    if (k === 'user-agent') { if (!lastUA) { cur = { ua: [], rules: [] }; groups.push(cur); } cur.ua.push(v.toLowerCase()); lastUA = true; }
    else { lastUA = false; if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push([k, v]); }
  }
  const g = groups.filter((x) => x.ua.some((u) => u !== '*' && 'leadfinderbot'.includes(u))); const use = g.length ? g : groups.filter((x) => x.ua.includes('*'));
  let best = ['allow', -1];
  for (const [k, v] of use.flatMap((x) => x.rules)) { const re = new RegExp('^' + v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$(?!$)/g, '\\$')); if (re.test(path) && (v.length > best[1] || (v.length === best[1] && k === 'allow'))) best = [k, v.length]; }
  return best[0] === 'allow';
}
function privateIp(ip) { const a = ip.toLowerCase(); if (a.includes(':')) { const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a); return m ? privateIp(m[1]) : !/^[23]/.test(a); } const p = a.split('.').map(Number); return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 || (p[0] === 100 && p[1] >= 64 && p[1] < 128) || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] < 32) || (p[0] === 192 && p[1] === 168); }

// Scrapingdog: recover the real host from the address Google displays.
function sdUrl(link, shown) { const r = realUrl(link || ''); if (r) return r; const sh = String(shown || '').trim(), sl = sh.split(/\s*›\s*/); if (sl.length > 1 && sl.every((x, i) => i === 0 ? /^https?:\/\/[a-z0-9.-]+$/i.test(x) : /^[a-z0-9_-]+$/i.test(x))) { const u = sl.join('/'); if (isProfile(u)) return u; } const m = /^(https?:\/\/[a-z0-9.-]+\.[a-z]{2,})(\s|\/|$)/i.exec(sh); return m ? m[1] + '/' : ''; }
function bestName(html, domain, given) {
  if (given && given !== domain && nameMatches(given, domain, given)) return given;
  const og = (/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{2,60})["']/i.exec(html) || [])[1];
  const c = [og && norm(decode(og)), ...titleOf(html).split(/\s+[|–—·•:-]\s+|:\s+/)].filter((x) => x && x.length <= 45);
  const hit = c.find((x) => nameMatches(x, domain, '')); if (hit) return hit;
  if (og && c[0] && !/agency|company|services/i.test(c[0])) return c[0];
  const d = domain.split('.')[0]; return d[0].toUpperCase() + d.slice(1);
}
function excerpt(text, max) { if (text.length <= max) return text; const p = text.split(SEP), each = Math.floor(max / p.length); let spare = 0; for (const x of p) spare += Math.max(0, each - x.length); return p.map((x, i) => x.slice(0, i === 0 ? each + spare : each)).join(SEP).slice(0, max); }
// ---------- people (code only, nothing here is sent to an AI) ----------
const ROLES = '(?:Co-?Founder(?:\\s*(?:&|and)\\s*[A-Z][A-Za-z ]{1,25})?|Founder(?:\\s*(?:&|and|,|/)\\s*(?:CEO|Director|Managing Director|Creative Director|Owner|Principal))?|CEO|Chief Executive(?: Officer)?|Managing Director|Managing Partner|Owner|Operations Director|Director of Operations|COO|Chief Operating Officer|Agency Director|Principal Architect)';
const NAME = "[A-Z][a-z]+(?:[-'][A-Z][a-z]+)?(?:\\s+[A-Z]\\.?)?\\s+[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?";
const NOTNAME = /\b(our|the|meet|about|contact|read|more|team|company|digital|marketing|design|agency|studio|services?|solutions?|software|web|creative|managing|chief|executive|founder|director|owner|business|project|senior|head|technical|account|case|work|new|best|with|from|email|phone|india|london|group|brand|media|strategy|success|client|customer|hi|hello|as|by|and|technology|technologies|development|growth|art|sales|operations|finance|commercial|company|message|quote|linkedin|view|profile|book|call)\b/i;
const goodName = (n) => !!n && !/founder/i.test(n.split(' ')[0]) && !/\b(construction|films?|buildwell|homes|founders?|nagar|limited|ltd|properties|foods?|bank|hotel|school|university|trust|council|institute|partners?|ventures|capital|group|energy|health|law|legal|road|street|park|house)\b/i.test(n) && !NOTNAME.test(n) && n.length <= 40 && n.split(/\s+/).length <= 4;
function peopleFrom(text) {
  const out = []; const t = norm(text);
  for (const m of t.matchAll(new RegExp('\\b(' + NAME + ')\\s*(?:[,|(\\-.:]\\s*|\\s)(?:our |the )?(' + ROLES + ')\\b', 'g'))) if (goodName(m[1])) out.push({ name: m[1], role: m[2] });
  for (const m of t.matchAll(new RegExp('\\b(' + ROLES + ')\\s*(?:[,|\\-:.]\\s*|\\s)(' + NAME + ')\\b', 'g'))) if (goodName(m[2])) out.push({ name: m[2], role: m[1] });
  const rank = (r) => /founder/i.test(r) ? 0 : /ceo|chief exec|managing|owner/i.test(r) ? 1 : 2;
  const seen = new Map(); for (const p of out) { const k = p.name.toLowerCase(), e = seen.get(k); if (e) e.n++; else seen.set(k, { ...p, n: 1 }); }
  return [...seen.values()].sort((a, b) => rank(a.role) - rank(b.role) || b.n - a.n);
}
// "Asha Rao - Founder - Acme Studio | LinkedIn"
function personFromLinkedIn(title, url, company, snippet) {
  if (!/linkedin\.com\/in\/[^/?]+/.test(url)) return null;
  const p = norm(title).replace(/\s*\|\s*LinkedIn.*$/i, '').split(/\s+-\s+/); const name = (p[0] || '').replace(/,.*$/, '').trim(), rest = p.slice(1).join(' - ');
  if (!goodName(name) || !/^[A-Z][\w.'-]+(\s+[A-Z][\w.'-]*){1,3}$/.test(name)) return null;
  const role = (new RegExp(ROLES, 'i').exec(rest) || new RegExp(ROLES + "(?=[^.]{0,40}" + company.replace(/[^a-z0-9 ]/gi, '.').slice(0, 20) + ')', 'i').exec(snippet || '') || [])[0]; if (!role) return null;
  const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); const c = flat(company.replace(/\b(ltd|limited|pvt|private|llp|uk|company|agency)\b/gi, '')); if (c.length < 4 || !flat(rest + ' ' + (snippet || '')).includes(c)) return null;
  if (/\b(former|ex-|previously|past)\b/i.test(rest)) return null;
  return { name, role, url: url.split('?')[0], strong: flat(rest).includes(c) };
}
const companyNo = (t) => (/(?:company|registration|registered|reg\.?|co\.?)\s*(?:reg(?:istration)?\.?\s*)?(?:no|number|num|#)?\.?\s*(?:is|in england(?: and| &) wales)?\s*[:.]?\s*((?:SC|NI|OC)?\d{6,8})\b/i.exec(norm(t)) || [])[1] || '';
module.exports = { decode, peopleFrom, personFromLinkedIn, companyNo, focus, sdUrl, bestName, excerpt, SEP, host, rootDomain, isDirectory, isJunk, realUrl, isListicle, isProfile, nameFromTitle, nameMatches, htmlToText, titleOf, innerLinks, emailsFrom, pickEmail, redact, prefilter, quoteOk, parseJson, robotsAllows, privateIp, norm };
