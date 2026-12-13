'use strict';
// Scoring rules. Pure functions, no network. What earns points comes from the ICP (config/icp.json). Tested by test_rules.js.
const L = require('./lib');
const N = (s) => L.norm(s);

// Hiring: only a named role counts. "Careers" menus and "hire our developers" do not.
const ROLE = /\b(designer|developer|engineer|programmer|manager|executive|architect|writer|copywriter|analyst|specialist|marketer|consultant|intern(ship)?|strategist|coordinator|officer|assistant|associate|editor|animator|producer|planner|technician|accountant|lead|head of|director|tester|qa|devops|sre|seo|ppc|recruiter|illustrator|photographer|videographer)s?\b/i;
const SERVICE_HIRE = /\bhire (our|a|an|dedicated|expert|skilled|top|certified|offshore|remote|the best|vetted)?\s*(\w+\s){0,2}(developers?|designers?|engineers?|programmers?|experts?|team)\b|staff augmentation|dedicated (developers?|team)/i;
const VACANCY = /\b(hiring|vacanc(y|ies)|open (roles?|positions?)|join (our|the) team|we('| a)re looking for|on the lookout for|apply (now|here|today)|job (opening|description)|current openings|position available|recruiting)\b/i;
function realVacancy(q) { const t = N(q); if (t.split(' ').length < 4 || SERVICE_HIRE.test(t)) return false; return ROLE.test(t) && (VACANCY.test(t) || /\b(role|position|job)\b/i.test(t)); }

// One-person businesses.
const SOLO = /\b(i am an? (freelance|independent|self-employed)|i'?m an? (freelance|independent)|freelance (graphic |web |ui |ux |seo )?(designer|developer|consultant|copywriter|photographer|marketer) (based|in|from)|one[- ]person (business|studio|agency)|one[- ]man band|solo (designer|developer|consultant|founder|studio)|sole trader|solopreneur|hire me\b|my (clients|portfolio|services|work) )/i;
const soloSignals = (t) => { const x = N(t); const m = x.match(new RegExp(SOLO, 'gi')) || []; const i = (x.match(/\b(I am|I'm|I've|I have|I help|I work|I design|I build|my clients)\b/g) || []).length, we = (x.match(/\b(we are|we're|we help|our team|we work|we build|we design)\b/gi) || []).length; return { hits: m.length, firstPerson: i, we, solo: m.length > 0 && i >= 3 && i > we * 2 }; };

// Exclusions, checked on the company's own description before any AI call.
const EXCLUDE = {
  accounting: /\b(chartered accountants?|accountancy (firm|practice|services)|accounting (firm|services) and tax|audit,? (tax|assurance)|tax (returns?|advisory|consultants?|planning) (and|&)|bookkeeping (and|&) (payroll|tax|accounts))\b/i,
  recruitment: /\b(recruitment (agency|consultancy|firm|specialists?)|staffing (agency|firm|solutions|services|company)|executive search|talent acquisition (firm|partner)|placement (agency|consultants?)|permanent and contract recruitment)\b/i,
  training: /\b(training institute|digital marketing (course|courses|training|institute|academy)|enrol(l)? (now|today)|certification (course|program)|(join|explore) (our )?courses|learn (digital marketing|web design|coding) (with|at|from))\b/i,
  marketplace: /\b(marketplace (for|of|connecting)|platform (that )?connect(s|ing) (businesses|clients|customers) (with|to)|book (trusted|verified) professionals|find and hire (freelancers|agencies)|list your (agency|business))\b/i,
};
// extra: { type: regex } from the ICP's target.exclude_patterns, for types the built-in list doesn't know.
function excludedBy(desc, types, extra = {}) { for (const t of types) { const re = extra[t] || EXCLUDE[t]; if (re && re.test(N(desc))) return t; } return ''; }

// Office address from the site's own text (footer, contact page). Phones do not count.
const UK_PC = /\b([A-Z]{1,2}\d[A-Z\d]? ?\d[ABD-HJLNP-UW-Z]{2})\b/g;
const IN_PIN = /\b([1-9]\d{2} ?\d{3})\b/g;
const UK_CITIES = 'London,Manchester,Birmingham,Leeds,Liverpool,Bristol,Sheffield,Nottingham,Leicester,Newcastle,Glasgow,Edinburgh,Cardiff,Belfast,Brighton,Oxford,Cambridge,Reading,Southampton,Portsmouth,Bournemouth,Bath,Exeter,Plymouth,York,Hull,Bradford,Coventry,Derby,Stoke,Wolverhampton,Milton Keynes,Norwich,Ipswich,Chelmsford,Guildford,Swindon,Cheltenham,Gloucester,Worcester,Aberdeen,Dundee,Stockport,Salford,Bolton,Wigan,Warrington,Chester,Preston,Blackpool,Lancaster,Huddersfield,Wakefield,Harrogate,Middlesbrough,Sunderland,Durham,Swansea,Newport,Wirral,Birkenhead,Northampton,Peterborough,Luton,Watford,St Albans,Maidstone,Canterbury,Kent,Surrey,Sussex,Essex,Leamington,Solihull,Altrincham,Shrewsbury,Telford,Lincoln,Dorset,Devon,Cornwall,Wiltshire,Hampshire,Berkshire,Yorkshire,Lancashire,Cheshire,Merseyside'.split(',');
const IN_CITIES = 'Mumbai,Navi Mumbai,Thane,Pune,Delhi,New Delhi,Noida,Gurugram,Gurgaon,Faridabad,Ghaziabad,Bengaluru,Bangalore,Hyderabad,Secunderabad,Chennai,Kolkata,Ahmedabad,Surat,Vadodara,Rajkot,Jaipur,Udaipur,Jodhpur,Indore,Bhopal,Nagpur,Nashik,Aurangabad,Kochi,Cochin,Kozhikode,Calicut,Thiruvananthapuram,Trivandrum,Coimbatore,Madurai,Mysuru,Mysore,Mangaluru,Mangalore,Chandigarh,Mohali,Panchkula,Ludhiana,Amritsar,Dehradun,Lucknow,Kanpur,Varanasi,Patna,Ranchi,Bhubaneswar,Guwahati,Visakhapatnam,Vijayawada,Goa,Panaji,Raipur,Agra,Meerut,Kota,Ajmer,Hubli,Belgaum,Thrissur,Salem,Tiruchirappalli,Vellore,Bidhannagar,Salt Lake,Howrah,Tirupati,Warangal,Jalandhar,Gandhinagar'.split(',');
const IN_STATES = /\b(maharashtra|karnataka|tamil nadu|kerala|telangana|andhra pradesh|gujarat|rajasthan|uttar pradesh|madhya pradesh|west bengal|haryana|punjab|delhi|bihar|odisha|assam|goa|uttarakhand|jharkhand|chhattisgarh|india)\b/i;
const cityIn = (s, list) => { const t = N(s); let best = '', at = -1; for (const c of list) { const i = t.search(new RegExp('\\b' + c + '\\b', 'i')); if (i >= 0 && i > at) { at = i; best = c; } } return best; };
function addresses(raw) {
  const t = N(raw), out = { uk: [], india: [] };
  for (const m of t.matchAll(UK_PC)) { const s = t.slice(Math.max(0, m.index - 90), m.index + m[0].length + 25); if (/\b(uk|united kingdom|england|scotland|wales|great britain|gb)\b/i.test(s) || cityIn(s, UK_CITIES) || /\b(street|road|lane|avenue|square|house|building|floor|suite|unit|place|court|park|way|row|hill|business centre)\b/i.test(s)) out.uk.push(s); }
  for (const m of t.matchAll(IN_PIN)) { const s = t.slice(Math.max(0, m.index - 110), m.index + m[0].length + 25); if (IN_STATES.test(s) || cityIn(s, IN_CITIES)) out.india.push(s); }
  const pick = (a, list) => { for (const s of a) { const c = cityIn(s.slice(0, s.length - 20), list); if (c) return c; } return ''; };
  return { uk: out.uk.length, india: out.india.length, ukCity: pick(out.uk, UK_CITIES), inCity: pick(out.india, IN_CITIES), sample: cleanAddress(out.uk[0] || out.india[0] || '') };
}
const CITY_FIX = { Bangalore: 'Bengaluru', Gurgaon: 'Gurugram', Cochin: 'Kochi', Calicut: 'Kozhikode', Trivandrum: 'Thiruvananthapuram', Mysore: 'Mysuru', Mangalore: 'Mangaluru', 'Salt Lake': 'Kolkata', Bidhannagar: 'Kolkata', Secunderabad: 'Hyderabad' };
function officeCountry(a, hint) {
  if (!a || (!a.uk && !a.india)) return { country: '', city: '' };
  const country = a.uk && a.india ? (hint === 'UK' || hint === 'India' ? hint : a.uk >= a.india ? 'UK' : 'India') : a.uk ? 'UK' : 'India';
  const city = country === 'UK' ? a.ukCity : a.inCity; return { country, city: CITY_FIX[city] || city };
}

// 14. Company name from structured data / copyright line, not the page title.
const GENERIC = /^(home|about( us)?|about \w+|contact( us)?|welcome|architects?|digital|agency|services|our team|blog|portfolio|official site|website|index|untitled|sheffield residential architects)$/i;
const SUFFIX = /\s*(\b(ltd\.?|limited|llp|plc|pvt\.? ltd\.?|private limited|inc\.?|llc|gmbh)\b\.?)\s*$/i;
// Names: decode &amp; etc., and stop at the end of the first sentence ("Invincible Lion. Scroll to Top").
const BRAND = /^(google|wordpress|wix|shopify|squarespace|godaddy|webflow|hubspot|elementor|upwork|fiverr|linkedin|facebook|instagram|youtube|apple|microsoft)$/i;
const LEGAL = /\s*\b(pvt\.?\s*ltd\.?|private limited|pvt\.?|limited|ltd\.?|llp|plc|inc\.?|llc|gmbh|tm|®|™)(?=\s|$|[.,])/i;
function firstSegment(raw) {
  let s = L.decode(L.decode(String(raw || ''))).replace(/[®™]/g, ' ').replace(/\b(Pvt|Co|Inc|Ltd|Corp|St|Pte)\.(?=\s)/g, '$1');
  const segs = s.split(/\s*\.\s+|\s+\.\s*/).map((x) => x.trim()).filter(Boolean);
  const seg = segs.find((x) => !/^\d+$/.test(x) && !BRAND.test(x) && !GENERIC.test(x) && x.length >= 2) || '';
  const cut = LEGAL.exec(seg); return (cut && cut.index > 1 ? seg.slice(0, cut.index) : seg).replace(/[.,|:-]+$/, '').trim();
}
const tidyName = (s) => N(firstSegment(s));
function orgName(html, text, domain, given) {
  const h = String(html || ''), cand = [];
  for (const m of h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); const ty = [].concat(o['@type'] || []).join(' '); if (/Organization|LocalBusiness|ProfessionalService|Corporation|WebSite/.test(ty) && typeof o.name === 'string') cand.push([o.name, /WebSite/.test(ty) ? 2 : 5]); if (o['@graph']) walk(o['@graph']); }; walk(JSON.parse(m[1].trim())); } catch {} }
  const t = N(text);
  for (const m of t.matchAll(/(?:©|\(c\)|copyright)\s*(?:(?:©|\(c\)|copyright)\s*)*(?:\d{4}\s*(?:[-–]\s*\d{2,4})?\s*)?(?:by\s+)?([A-Z0-9][\w&'’.-]*(?:\s+[A-Z0-9&][\w&'’.-]*){0,4})/gi)) { if (!/^(all|designed|website|site|powered|made)\b/i.test(m[1])) cand.push([m[1], 5]); };
  const og = (/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{2,60})["']/i.exec(h) || [])[1]; if (og) cand.push([og, 2]);
  for (const s of L.titleOf(h).split(/\s+[|–—·•:-]\s+|:\s+/)) cand.push([s, 1]);
  const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''), d = flat(domain.split('.')[0]);
  const clean = (s) => N(firstSegment(s)).replace(/^(copyright|©)\s*/i, '').replace(/\s*\b(all rights|rights reserved|registered (in|office)|company (no|number)|privacy|terms|cookie|\d{4})\b.*$/i, '').replace(/[.,|:-]*\s+all$/i, '').replace(/[.,|:-]+$/, '').replace(SUFFIX, '').replace(/[.,|:-]+$/, '').trim();
  let best = '', bs = -1;
  for (let [raw, w] of cand) { const c = clean(raw); if (c.length < 2 || c.length > 45 || GENERIC.test(c) || /\b(agency|company|services) (in|for)\b/i.test(c) || (/^(hire|book|get|find|best|top)\b/i.test(c) && !d.includes(flat(c))) || c.split(' ').length > 6) continue; const f = flat(c); const match = f && (d.includes(f) || f.includes(d) || L.nameMatches(c, domain, c)); const s = w + (match ? 3 : 0); if (s > bs) { bs = s; best = c; } }
  if (best) return best;
  if (given && given !== domain && !GENERIC.test(given)) return clean(given) || given;
  const x = domain.split('.')[0]; return x[0].toUpperCase() + x.slice(1);
}
function jsonLdPeople(html) { const out = []; for (const m of String(html || '').matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { const walk = (o, role) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach((x) => walk(x, role)); if ([].concat(o['@type'] || []).includes('Person') && typeof o.name === 'string' && role) out.push({ name: N(o.name), role: N(o.jobTitle || role) }); for (const k of ['founder', 'founders', 'employee', 'member', 'ceo']) if (o[k]) walk(o[k], k === 'employee' || k === 'member' ? '' : k === 'ceo' ? 'CEO' : 'Founder'); if (o['@graph']) walk(o['@graph'], role); }; walk(JSON.parse(m[1].trim()), ''); } catch {} } return out.filter((p) => /^[A-Z][\w'.-]+(\s+[A-Z][\w'.-]+){1,3}$/.test(p.name)); }

// 10. Email label: personal only when it matches the contact's name.
function emailLabel(email, person) {
  if (!email) return ''; const l = email.split('@')[0].toLowerCase(); if (!person) return 'Shared inbox';
  const p = person.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean); if (!p.length) return 'Shared inbox'; const f = p[0], s = p[p.length - 1];
  return [f, s, f + s, f + '.' + s, f + '_' + s, f[0] + s, f[0] + '.' + s, f + s[0], f + '.' + s[0]].includes(l) ? 'Named person' : 'Shared inbox';
}

// The scoring. A = facts AI, B = buyer-check AI (a different model asked a different question).
// AI 1 gives facts with word-for-word quotes; AI 2 answers "would they buy?". This code checks every quote
// against the page and does the scoring, so a made-up quote earns nothing.
// ctx.text: all pages; ctx.signalText: pages that are not blog posts (signals must come from the company's own offer).
function score(A, B, ctx, icp) {
  const T = ctx.text, ST = ctx.signalText || T, ok = (f, t = T) => f && f.value === true && L.quoteOk(f.quote, t), proof = [], why = [], add = (q) => { const x = N(q); if (x && !proof.includes(x)) proof.push(x.slice(0, 220)); };
  const no = (reason) => ({ fit: 'No', score: 0, why, proof, reason, kind: '' });
  const t = icp.target;
  // disqualifiers
  const desc = [A.summary, A.type, B?.what_they_do].join(' . ');
  const exT = t.exclude_types.find((x) => String(A.type || '').toLowerCase() === x) || excludedBy(desc, t.exclude_types, ctx.excludeRe) || (B?.excluded_type && t.exclude_types.includes(String(B.excluded_type).toLowerCase()) ? String(B.excluded_type).toLowerCase() : '');
  if (exT) return no('type we skip: ' + exT);
  if (ok(A.product_only)) return no('product-only company');
  if (!ctx.allowSolo && (ok(A.solo_operator) || ctx.solo.solo || B?.solo === true)) return no('one-person business');
  const sizeOf = (x) => x && Number(x.number) > 0 && L.quoteOk(x.quote, T) && numIn(x.quote).includes(Number(x.number)) ? Number(x.number) : 0;
  let size = sizeOf(A.team_size), sizeQ = size ? A.team_size.quote : '';
  if (size && (size < t.team.min || size > t.team.max)) return no(`team of ${size} is outside ${t.team.min}-${t.team.max}`);
  if (t.team.max < 1000 && ok(A.over_1000_staff)) return no('1,000+ staff');
  // must-haves: each needs a verified quote
  for (const r of icp.requirements) { if (!ok(A[r.key])) return no('no proof: ' + (r.label || r.key.replace(/_/g, ' '))); add(A[r.key].quote); }
  if (!size) for (const x of [B?.team_size, teamFromText(T)]) { const n = sizeOf(x); if (n >= t.team.min && n <= t.team.max) { size = n; sizeQ = x.quote; break; } }
  // points: each signal counts once, from its best verified quote
  let pts = 0, kind = '';
  for (const sg of icp.signals) {
    let best = null;
    for (const f of [A[sg.key], ...(A[sg.key + '_more'] || []).map((q) => ({ value: true, quote: q }))]) {
      if (!ok(f, ST)) continue; const q = N(f.quote);
      if (sg.rejectRe && sg.rejectRe.test(q)) continue;
      if (!sg.confirmRe || sg.confirmRe.test(q)) { best = { pts: sg.points, q, label: sg.label }; break; }
      if (sg.partial?.re?.test(q) && !best) best = { pts: sg.partial.points, q, label: sg.partial.label || sg.label + ' (partly)' };
    }
    if (best) { pts += best.pts; why.push(`${best.label} (+${best.pts})`); add(best.q); kind ||= sg.key; }
  }
  if (size) { add(sizeQ); const p = size <= t.team.sweet_max ? t.team.points_sweet : t.team.points_ok; if (p) { pts += p; why.push(`team of ${size} (+${p})`); } } else if (ctx.liSize) why.push(`LinkedIn says ${ctx.liSize} employees (not scored)`);
  if (t.hiring_points && ok(A.hiring) && realVacancy(A.hiring.quote)) { pts += t.hiring_points; why.push(`hiring for a named role (+${t.hiring_points})`); add(A.hiring.quote); }
  // buyer check: pass/fail gate, no points. A "no" only counts with a quote from their site.
  let fit = pts >= ctx.good ? 'Good' : pts >= ctx.maybe ? 'Maybe' : 'Parked', reason = '';
  const bv = String(B?.buyer || '').toLowerCase(), bq = B?.quote && L.quoteOk(B.quote, T) ? N(B.quote).slice(0, 200) : '';
  if (bv === 'no' && bq) { fit = 'Parked'; reason = '2nd AI: not a buyer'; why.push(`2nd AI: not a buyer, "${bq}"`); }
  else if (bv === 'no') why.push('2nd AI said no but gave no quote from their site (ignored)');
  else why.push(bv === 'yes' ? '2nd AI: buyer check passed' : '2nd AI unsure');
  return { fit, score: pts, why, proof, reason, kind, size };
}

// Numbers written as digits or words ("team of seven", "over fifty staff").
const WORDN = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const numIn = (q) => { const t = N(q).toLowerCase().replace(/(\d),(\d{3})/g, '$1$2'); return [...(t.match(/\d+/g) || []).map(Number), ...Object.entries(WORDN).filter(([w]) => new RegExp('\\b' + w + '\\b').test(t)).map(([, n]) => n)]; };
const NUMW = '(\\d{1,4}|' + Object.keys(WORDN).join('|') + ')';
const TEAM_RE = new RegExp(`\\b(?:a |our )?team of (?:over |more than |around |about )?${NUMW}\\b|\\b${NUMW}\\+?[ -]?(?:person|people|member|strong)[ -](?:team|agency|studio|company|firm|practice)\\b|\\b(?:over |more than |around |about )?${NUMW}\\+? (?:in-house |full-time |talented |dedicated )?(?:staff|people|employees|team members)\\b`, 'i');
function teamFromText(text) { const t = N(text), m = TEAM_RE.exec(t); if (!m) return null; const raw = (m[1] || m[2] || m[3]).toLowerCase(), n = WORDN[raw] || Number(raw); return n ? { number: n, quote: t.slice(Math.max(0, m.index - 20), m.index + m[0].length).replace(/^\S*\s/, '') } : null; }

// Head-office country when no postcode address is found: "based in Noida", "offices in Amsterdam".
const OTHER = { Netherlands: /netherlands|amsterdam|rotterdam|utrecht/i, Poland: /poland|wroc[lł]aw|warsaw|krak[oó]w/i, USA: /\b(usa|united states|new york|california|texas|san francisco)\b/i, UAE: /\b(uae|dubai|abu dhabi)\b/i, Ireland: /\b(ireland|dublin)\b/i, Canada: /\b(canada|toronto|vancouver)\b/i, Australia: /\b(australia|sydney|melbourne)\b/i, Germany: /\b(germany|berlin|munich)\b/i, Pakistan: /\b(pakistan|lahore|karachi)\b/i, Singapore: /\bsingapore\b/i, Denmark: /\b(denmark|copenhagen|aarhus)\b/i };
function countryFromText(text, strongOnly) {
  const t = N(text);
  const STRONG = /\b(based in|headquartered in|head office (?:is )?in|hq in|(?:agency|company|studio|firm|consultancy|practice) (?:based )?in(?: the)?)\s+([^.;|]{2,60})/gi;
  for (const m of strongOnly ? t.matchAll(STRONG) : t.matchAll(/\b(based in|headquartered in|headquarters (?:is |are )?in|head office (?:is )?in|hq in|located in|offices? in|studio in|from)\s+([^.;|]{2,60})/gi)) {
    const p = firstPlace(m[2]); if (p) return p;
  }
  return { country: '', city: '' };
}
// The first place named in a phrase wins: "headquartered in Tirupati, India, serving the UK" = India.
function firstPlace(s) {
  const at = (re) => { const i = N(s).search(re); return i < 0 ? 1e9 : i; }, hits = [];
  const ukc = UK_CITIES.find((c) => at(new RegExp('\\b' + c + '\\b', 'i')) < 1e9), inc = IN_CITIES.find((c) => at(new RegExp('\\b' + c + '\\b', 'i')) < 1e9);
  hits.push(['UK', Math.min(at(/\b(uk|united kingdom|england|scotland|wales)\b/i), ukc ? at(new RegExp('\\b' + ukc + '\\b', 'i')) : 1e9), ukc || '']);
  hits.push(['India', Math.min(at(/\bindia\b/i), inc ? at(new RegExp('\\b' + inc + '\\b', 'i')) : 1e9), inc ? CITY_FIX[inc] || inc : '']);
  for (const [k, re] of Object.entries(OTHER)) hits.push([k, at(re), '']);
  hits.sort((a, b) => a[1] - b[1]); return hits[0][1] < 1e9 ? { country: hits[0][0], city: hits[0][2] } : null;
}
// Last resorts, used only when the site states no office: the web address ending, then a clear majority of place names.
const TLD = [[/\.(co\.uk|org\.uk|uk)$/, 'UK'], [/\.(co\.in|in)$/, 'India'], [/\.nl$/, 'Netherlands'], [/\.pl$/, 'Poland'], [/\.ie$/, 'Ireland'], [/\.(ca)$/, 'Canada'], [/\.(com\.au|au)$/, 'Australia'], [/\.de$/, 'Germany'], [/\.(com\.pk|pk)$/, 'Pakistan'], [/\.(sg|com\.sg)$/, 'Singapore'], [/\.ae$/, 'UAE'], [/\.dk$/, 'Denmark']];
const countryByTld = (domain) => (TLD.find(([re]) => re.test(String(domain || '').toLowerCase())) || [])[1] || '';
function countryByMentions(text) {
  const t = N(text), n = {}, add = (k, re) => { n[k] = (n[k] || 0) + (t.match(re) || []).length; };
  add('UK', /\b(uk|united kingdom|england|scotland|wales)\b/gi); add('UK', new RegExp('\\b(' + UK_CITIES.join('|') + ')\\b', 'g'));
  add('India', /\bindia\b/gi); add('India', new RegExp('\\b(' + IN_CITIES.join('|') + ')\\b', 'g'));
  for (const [k, re] of Object.entries(OTHER)) add(k, new RegExp(re.source, 'gi'));
  const [a, b] = Object.entries(n).sort((x, y) => y[1] - x[1]);
  return a && a[1] >= 3 && a[1] >= 2 * ((b && b[1]) || 0) ? a[0] : '';
}
// Keep only the address itself: from the building or street part up to the postcode.
const ADDR_JUNK = /captcha|@|\[email|follow us|quick links|services|call|phone|tel\b|telephone|mobile|copyright|©|rights reserved|privacy|cookie|subscribe|menu|get in touch|contact us|email|whatsapp|linkedin|instagram|facebook/i;
function cleanAddress(s) {
  let t = N(s); if (!t) return '';
  const pc = [...t.matchAll(UK_PC)].pop() || [...t.matchAll(IN_PIN)].pop(); if (pc) t = t.slice(0, pc.index + pc[0].length);
  const segs = t.split(/\s+\.\s+|\s*\|\s*/).map((x) => x.trim()).filter(Boolean), keep = [];
  for (let i = segs.length - 1; i >= 0 && keep.length < 5; i--) { if (ADDR_JUNK.test(segs[i])) break; keep.unshift(segs[i]); }
  let out = keep.join(', ').replace(/,\s*,/g, ',').replace(/^[a-z0-9]{0,3}[a-z]\b[,\s]*/, '').replace(/^\W+/, '').trim();
  return out.length >= 8 ? out.slice(0, 160) : '';
}
// A contact must be a real first and last name, not a service or company phrase.
const NOT_NAME = /\b(online|coaching|terminals?|coverage|events?|services?|solutions?|digital|media|marketing|design|studio|agency|technolog(y|ies)|tech|software|consult(ing|ancy)|group|limited|ltd|team|company|creative|web|development|global|systems?|labs?|sigma|seo|support|contact|about|home|office|production|photography|video|owner|founder|director|manager|ceo|business|brand|branding|social|content|strategy|growth|cloud|data|it|infotech|india|uk|london)\b/i;
const realName = (n) => { const w = N(n).split(' '); return w.length >= 2 && w.length <= 4 && w.every((x) => /^[A-Z][A-Za-z'’.-]+$/.test(x)) && !NOT_NAME.test(n) && w.some((x) => x.replace(/\./g, '').length >= 3); };
// A footer that names another company (a template, or a site built for someone else).
function footerCompany(text, name, domain) {
  const m = /(?:©|\(c\)|copyright)\s*(?:(?:©|copyright)\s*)*(?:\d{4}\s*(?:[-–]\s*\d{2,4})?\s*)?(?:by\s+)?([A-Z][\w&'’.-]*(?:\s+[A-Z&][\w&'’.-]*){0,4})/.exec(N(text)); if (!m) return '';
  const f = (s) => s.toLowerCase().replace(/\b(ltd|limited|llp|plc|pvt|private|inc|llc|all|rights|reserved)\b/g, '').replace(/[^a-z0-9]/g, '');
  const a = f(m[1]), b = f(name), d = f(domain.split('.')[0]); if (a.length < 4 || /^(copyright|all|the|this|website|designed|powered)/.test(a)) return '';
  if (b.includes(a) || a.includes(b) || d.includes(a) || a.includes(d) || a.slice(0, 5) === d.slice(0, 5) || a.slice(0, 5) === b.slice(0, 5)) return '';
  return N(m[1]).replace(/\s+(all|rights).*$/i, '').replace(/[.,]+$/, '');
}

module.exports = { firstPlace, countryByTld, countryByMentions, tidyName, teamFromText, countryFromText, cleanAddress, realName, footerCompany, numIn, realVacancy, soloSignals, excludedBy, addresses, officeCountry, orgName, jsonLdPeople, emailLabel, score, UK_CITIES, IN_CITIES };
