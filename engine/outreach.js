'use strict';
// Outreach drafts: one email + one LinkedIn connection note per Good/Maybe lead. Nothing is ever sent.
// Every sentence about YOUR product comes from the templates in config/icp.json, so no AI can invent a claim.
// The only words taken from the lead's site are quotes that were checked word for word against that site.
const fs = require('node:fs'), path = require('node:path');
const L = require('./lib');
const OUT = process.env.OUTREACH_DIR || path.join(process.env.DATA_DIR || '/data', 'outreach');
const N = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cap = (s, n) => { s = N(s); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const slug = (s) => N(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'lead';
const tidy = (q) => N(q).replace(/\s+[·|•]\s+/g, ', ').replace(/\s+\.\s+/g, ', ').replace(/^[,.\s]+|[,\s]+$/g, '');

// A quote good enough to show back to them: a statement about their own offer, not a heading, table cell or article line.
function showable(q, sg) {
  if (q.length < 30 || q.length > 170 || /\|/.test(q) || /\?$/.test(q)) return false;
  if (/^(then|and|or|but|so|which|that|as|with|to)\b/i.test(q)) return false; // starts mid-sentence
  if ((q.match(/[^A-Za-z\s]/g) || []).length > q.length * 0.2) return false;
  if (sg?.rejectRe?.test(q)) return false;
  if (sg?.confirmRe && !sg.confirmRe.test(q) && !sg.partial?.re?.test(q)) return false;
  return /\b(we|our|us|you|your)\b|\d/i.test(q);
}
// The quote for the email: the first signal (in icp.json order) that has a showable quote.
function bestQuote(facts, icp, text) {
  for (const sg of icp.signals) {
    const qs = [facts?.[sg.key]?.value ? facts[sg.key].quote : '', ...(facts?.[sg.key + '_more'] || [])].filter(Boolean).map(tidy);
    const q = qs.find((x) => showable(x, sg) && (!text || L.quoteOk(x, text))); if (q) return { quote: q, signal: sg };
  }
  return { quote: '', signal: null };
}
const firstName = (c) => { const p = N(c.person); const f = p.split(' ')[0]; return /^[A-Z][a-z'-]{1,20}$/.test(f) ? f : ''; };

function fields(c, S = {}, icp) {
  let facts = {}; try { facts = JSON.parse(c.facts || '{}'); } catch {}
  if (Array.isArray(facts)) facts = facts[0] || {};
  const P = icp.product, O = icp.outreach, company = cap(c.name || c.domain, 34), first = firstName(c);
  const fill = (s) => String(s || '').replace(/\{\{COMPANY\}\}/g, company).replace(/\{\{PRODUCT\}\}/g, P.name);
  const { quote, signal } = bestQuote(facts, icp, c.text);
  let sig = {}; try { sig = JSON.parse(c.sig || '{}') || {}; } catch {}
  const sigLine = sig.type && O.signal_lines[sig.type] && N(sig.quote).split(' ').length >= 5 ? fill(O.signal_lines[sig.type]) : '';
  const F = {
    COMPANY: company, FIRST_NAME: first, GREETING_NAME: first || `${company} team`,
    PRODUCT: P.name, PRODUCT_URL: P.website || '', PITCH: fill(P.pitch || P.description),
    QUOTE: cap(quote, 150), SIGNAL_LABEL: signal ? signal.label : '',
    SIGNAL_LINE: sigLine, SIGNAL_QUOTE: sigLine ? cap(sig.quote, 120) : '',
    OPENER: sigLine || fill(O.hook || ''), TOPIC: fill(O.topic || P.name),
    SENDER_NAME: N(S.sender_name || P.sender_name) || '[YOUR NAME]', SENDER_ROLE: N(S.sender_role || P.sender_role) || P.name,
    SENDER_FOOTER: N(S.sender_address || P.sender_address) || '[LEGAL COMPANY NAME, POSTAL ADDRESS]',
    DEMO_LINK: N(S.demo_link || P.demo_link) || '',
  };
  F.SUBJECT = render(O.subject || 'Question for {{COMPANY}}', F).trim();
  return F;
}
// Fill {{TOKENS}}. A line whose token is empty is dropped, so "Your site says: {{QUOTE}}" never prints half-empty.
function render(tpl, F) {
  const lines = Array.isArray(tpl) ? tpl : String(tpl).split('\n');
  return lines.filter((l) => [...l.matchAll(/\{\{(\w+)\}\}/g)].every((m) => N(F[m[1]]))).map((l) => l.replace(/\{\{(\w+)\}\}/g, (x, k) => F[k] ?? x)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const DEFAULT_EMAIL = ['Hi {{GREETING_NAME}},', '', '{{OPENER}}', '', 'Your site says: "{{QUOTE}}"', '', '{{PITCH}}', '', 'Would a short demo help? {{DEMO_LINK}}', '', '{{SENDER_NAME}}, {{SENDER_ROLE}}', '{{PRODUCT_URL}}', '{{SENDER_FOOTER}}', '', 'Not interested? Reply "no thanks" and we won’t write again.'];
const DEFAULT_NOTE = 'Hi {{FIRST_NAME}}, I came across {{COMPANY}}. I work on {{PRODUCT}}. Happy to connect.';
const emailText = (F, icp) => render(icp.outreach.email || DEFAULT_EMAIL, F);
function linkedinNote(F, icp) {
  const t = render(icp.outreach.linkedin || DEFAULT_NOTE, { ...F, FIRST_NAME: F.FIRST_NAME || 'there' }).replace(/\n+/g, ' ');
  return t.length <= 300 ? t : t.slice(0, 297) + '...'; // LinkedIn's limit for a connection note
}
// Write the draft for one lead to data/outreach/<domain>/. Returns what the Sheet shows.
function pack(c, S, icp) {
  const F = fields(c, S, icp), text = emailText(F, icp), liNote = linkedinNote(F, icp);
  const dir = path.join(OUT, c.domain), file = path.join(dir, `email-${slug(F.COMPANY)}.txt`);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, `Subject: ${F.SUBJECT}\n\n${text}\n`);
  return { file, subject: F.SUBJECT, text, liNote, F };
}
module.exports = { fields, render, emailText, linkedinNote, pack, bestQuote, showable, cap };
