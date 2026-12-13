'use strict';
// Config loading, prompt building and outreach templates. No network.
const I = require('./icp'), O = require('./outreach'), a = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const ex = (f) => path.join(__dirname, '..', 'examples', f);

// every shipped example must load and produce prompts that name each of its fields
for (const f of fs.readdirSync(path.join(__dirname, '..', 'examples')).filter((x) => x.endsWith('.json'))) {
  const icp = I.load(ex(f)), A = I.promptA(icp), B = I.promptB(icp);
  for (const k of [...icp.requirements, ...icp.signals].map((x) => x.key)) a.ok(A.includes(`"${k}"`), `${f}: prompt A is missing ${k}`);
  a.ok(B.includes(icp.product.name), `${f}: prompt B names the product`);
  a.ok(I.promptC(icp).includes('"signals"'));
}
// bad configs are refused with a readable message
a.throws(() => I.normalize({}), /product\.name/);
const base = JSON.parse(fs.readFileSync(ex('icp.dental-clinic-booking.json'), 'utf8'));
a.throws(() => I.normalize({ ...base, signals: [] }), /signals/);
a.throws(() => I.normalize({ ...base, signals: [{ key: 'Bad Key', question: 'x' }] }), /not a valid key/);
a.throws(() => I.normalize({ ...base, signals: [{ key: 'xy', question: 'y', confirm: '(' }] }), /bad regex/);

// validA: an answer is usable only if every yes/no field is a real boolean
const icp = I.load(ex('icp.agency-time-tracking.json')), F = (v, q = '') => ({ value: v, quote: q });
const good = { agency_or_consultancy: F(true), many_clients: F(false), bills_by_time: F(false), hiring: F(false), product_only: F(false) };
a.ok(I.validA(icp)(good)); a.ok(!I.validA(icp)({ ...good, bills_by_time: { value: 'yes' } }));

// intent filter: keeps only sentences with the buying signal
a.equal(I.intentLines(icp, 'We are nice. From £60 per hour. Open 24 hours a day.').length, 1);
a.equal(I.searchCode(icp, 'India'), 'in'); a.equal(I.searchCode(icp, 'Nowhere'), 'uk');

// templates: an empty token drops its whole line; nothing about the product is invented
a.equal(O.render(['Hi {{NAME}},', 'Your site says: "{{QUOTE}}"', 'Bye'], { NAME: 'Asha', QUOTE: '' }), 'Hi Asha,\nBye');
process.env.OUTREACH_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'leadsieve-'));
const text = 'We are a 25-person agency. We charge £85 per hour for design work. Clients include Acme.';
const lead = { domain: 'acme.example', name: 'Acme Studio', person: 'Asha Rao', text, facts: JSON.stringify([{ ...good, bills_by_time: F(true, 'We charge £85 per hour for design work'), summary: 'Design agency' }]) };
const out = require('./outreach').pack(lead, { sender_name: 'Sam' }, icp);
a.match(out.text, /^Hi Asha,/); a.match(out.text, /We charge £85 per hour for design work/); a.match(out.subject, /Acme Studio/);
a.ok(out.liNote.length <= 300); a.ok(fs.existsSync(out.file));
// a quote that is not on their site is never shown
const fake = O.pack({ ...lead, facts: JSON.stringify([{ ...good, bills_by_time: F(true, 'We charge £99 per hour for everything') }]) }, {}, icp);
a.ok(!/£99/.test(fake.text)); a.match(fake.text, /\[YOUR NAME\]/);
console.log('icp tests passed');
