const R = require('./rules'), I = require('./icp'), a = require('node:assert/strict'), path = require('node:path');
const icp = I.load(path.join(__dirname, '..', 'examples', 'icp.agency-time-tracking.json'));
const bill = icp.signals[0], kind = (q) => (bill.rejectRe.test(q) ? '' : bill.confirmRe.test(q) ? 'hours' : bill.partial.re.test(q) ? 'retainer' : '');
// example ICP signal: time billing (patterns live in examples/icp.agency-time-tracking.json)
for (const q of ['From £49/hour', 'Avg. Hourly Rate $25/hr.', 'Packages start from 7 hours per month', 'With dedicated hours each month', 'Fixed price, time and materials or a dedicated team.', 'Day Rate: £500-£1,000', 'Flexible retainers on an hourly / monthly basis', 'roughly 40 hours of ongoing feature additions']) a.equal(kind(q), 'hours', q);
for (const q of ['HubSpot Subscription Ongoing support on a monthly retainer', 'Monthly Design Retainers from a Freelance Graphic Design Team', 'Growth retainer']) a.equal(kind(q), 'retainer', q);
for (const q of ['A monthly retainer is an ongoing arrangement', 'We reply within 24 hours', 'Hire Dedicated Developers in India']) a.equal(kind(q), '', q);
// 4. hiring
a.ok(R.realVacancy("Fenti Marketing are on the lookout for a confident, proactive Social Media Executive"));
a.ok(R.realVacancy("We're hiring a Senior UI Designer in Leeds"));
for (const q of ['Company About . Team . Careers . Contact', 'IT Staff Augmentation Experts for a tech projects on any request.', 'Hire skilled developers!', 'Open Roles .', 'Current Openings : Career at SEOYug.com']) a.ok(!R.realVacancy(q), q);
// 2. solo
a.ok(R.soloSignals("Hi, I'm a freelance web designer based in Oxford. I help small businesses. I design websites. I work with charities. My clients love it.").solo);
a.ok(!R.soloSignals('We are a team of 20. Our team helps brands. We help companies grow.').solo);
// 5. exclusions
a.equal(R.excludedBy('Tensla provides accounting, tax, audit and advisory services. Chartered Accountants in Kochi', ['accounting']), 'accounting');
a.equal(R.excludedBy('Learn digital marketing with our certification course', ['training']), 'training');
a.equal(R.excludedBy('We are a digital marketing agency for brands', ['recruitment', 'accounting', 'training', 'marketplace']), '');
// 6. addresses
let x = R.addresses('Visit us: 2 Park Square, Leeds LS1 2NE, United Kingdom. Call 0113');
a.equal(x.uk, 1); a.equal(R.officeCountry(x, '').city, 'Leeds'); a.equal(R.officeCountry(x, '').country, 'UK');
x = R.addresses('Office: 4th Floor, MG Road, Bengaluru, Karnataka 560001. India');
a.equal(R.officeCountry(x, '').country, 'India'); a.equal(R.officeCountry(x, '').city, 'Bengaluru');
x = R.addresses('Offices: Tallinn, Estonia 10111. Oslo, Norway. New York, NY 10001'); a.equal(x.uk + x.india, 0);
// 14. names
a.equal(R.orgName('<title>QuakPit | Creative</title>', '© 2025 Ooble Studio Ltd. All rights reserved.', 'quakpit.com', ''), 'Ooble Studio');
a.equal(R.orgName('<script type="application/ld+json">{"@type":"Organization","name":"Honest London"}</script><title>Social Media Agency Manchester l Honest London</title>', '', 'honestlondon.co.uk', ''), 'Honest London');
a.notEqual(R.orgName('<title>Architects</title>', 'Copyright 2024 Brightman Clarke Architects Ltd', 'bcarchitects.co.uk', 'Architects'), 'Architects');
// 10. email label
a.equal(R.emailLabel('creative@vgc.in', ''), 'Shared inbox'); a.equal(R.emailLabel('michelle@web-editing.com', 'Michelle Jones'), 'Named person'); a.equal(R.emailLabel('contact.us@x.com', 'Asha Rao'), 'Shared inbox');
// scoring
const F = (v, q) => ({ value: v, quote: q });
const T = 'We are a 25-person agency. Day rate: £600. Clients include Acme and Bolt. We are hiring a Senior Designer now.';
const A = { agency_or_consultancy: F(true, 'We are a 25-person agency'), many_clients: F(true, 'Clients include Acme and Bolt'), bills_by_time: F(true, 'Day rate: £600'), hiring: F(true, 'We are hiring a Senior Designer now'), product_only: F(false, ''), solo_operator: F(false, ''), over_1000_staff: F(false, ''), team_size: { number: 25, quote: '25-person agency' }, type: 'design', summary: 'design agency' };
const ctx = { text: T, allowSolo: false, solo: { solo: false }, good: 4, maybe: 3 };
let s = R.score(A, { buyer: 'yes' }, ctx, icp); a.equal(s.score, 3 + 2 + 1); a.equal(s.fit, 'Good'); // buyer check gives no points
s = R.score(A, { buyer: 'no' }, ctx, icp); a.equal(s.fit, 'Good'); // a "no" without a quote from the site is ignored
s = R.score(A, { buyer: 'no', quote: 'Clients include Acme and Bolt' }, ctx, icp); a.equal(s.fit, 'Parked'); a.equal(s.score, 6); // a quoted "no" fails the gate
s = R.score({ ...A, team_size: { number: 25, quote: '25-person agency' }, bills_by_time: F(false, ''), hiring: F(false, '') }, { buyer: 'yes' }, ctx, icp); a.equal(s.fit, 'Parked'); // team alone is not enough
s = R.score({ ...A, team_size: { number: 0, quote: '' }, hiring: F(false, '') }, { buyer: 'yes' }, ctx, icp); a.equal(s.fit, 'Good'); a.equal(s.size, 25); // team size read from the site text
s = R.score({ ...A, agency_or_consultancy: F(true, 'We are a busy design agency'), team_size: { number: 0, quote: '' }, hiring: F(false, '') }, { buyer: 'yes' }, { ...ctx, text: T.replace('a 25-person agency', 'a busy design agency') }, icp); a.equal(s.fit, 'Maybe'); // hours proof alone
s = R.score({ ...A, bills_by_time: F(true, 'No Hourly Billing, fixed prices only') }, { buyer: 'yes' }, { ...ctx, text: T + ' No Hourly Billing, fixed prices only.' }, icp); a.ok(!/\+3/.test(s.why.join())); // negation
s = R.score(A, { buyer: 'yes' }, { ...ctx, signalText: 'nothing here' }, icp); a.ok(!/\+3/.test(s.why.join())); // billing proof from a blog page does not count
a.equal(R.teamFromText('We are a team of seven architects').number, 7); a.equal(R.teamFromText('over fifty staff members').number, 50); a.equal(R.teamFromText('500+ clients served'), null);
a.equal(R.countryFromText('ByteQuest is based in Noida, Uttar Pradesh.').country, 'India'); a.equal(R.countryFromText('Studio based in Amsterdam.').country, 'Netherlands');
a.ok(!R.realName('Online Coaching')); a.ok(!R.realName('Sigma Terminals')); a.ok(R.realName('Vatsal Gudhka'));
a.equal(R.footerCompany('© 2024 Krapton IT Consultancy. All rights reserved', 'Techsleight Labs', 'techsleight.com'), 'Krapton IT Consultancy'); a.equal(R.footerCompany('© 2024 Techsleight Labs Ltd', 'Techsleight Labs', 'techsleight.com'), '');
a.equal(R.cleanAddress(' *. CAPTCHA. Freshwater Cardiff . Hodge House . 114-116 St Mary Street . Cardiff, UK . CF10 1DY'), 'Hodge House, 114-116 St Mary Street, Cardiff, UK, CF10 1DY');
a.equal(R.score({ ...A, team_size: { number: 500, quote: 'a team of 500 staff' } }, { buyer: 'yes' }, { ...ctx, text: T + ' We are a team of 500 staff.' }, icp).fit, 'No');
a.equal(R.score({ ...A, type: 'accounting' }, { buyer: 'yes' }, ctx, icp).fit, 'No');
a.equal(R.score(A, { buyer: 'yes', excluded_type: 'recruitment' }, ctx, icp).fit, 'No');
a.equal(R.score({ ...A, many_clients: F(false, '') }, { buyer: 'yes' }, ctx, icp).fit, 'No');
// names: decode entities, stop at the first sentence, skip third-party brands and legal suffixes
a.equal(R.tidyName('Invincible Lion. Scroll to Top'), 'Invincible Lion');
a.equal(R.tidyName('Google. Abhikos Private Limited Tirupati'), 'Abhikos');
a.equal(R.tidyName('Kemp &amp;amp; Kjær'), 'Kemp & Kjær');
a.equal(R.tidyName('iOTA Infotech Pvt. Ltd. Virtues'), 'iOTA Infotech');
a.equal(R.tidyName('Bain & Company'), 'Bain & Company');
// country: first place named wins; web address ending; clear majority only
a.equal(R.countryFromText('We are headquartered in Tirupati, India, delivering for clients in the UK').country, 'India');
a.equal(R.countryFromText('Our studio is located in Copenhagen').country, 'Denmark');
a.equal(R.countryByTld('buzzgen.uk'), 'UK'); a.equal(R.countryByTld('acme.com'), '');
a.equal(R.countryByMentions('Ahmedabad. Ahmedabad. India.'), 'India'); a.equal(R.countryByMentions('Australia Canada Denmark India'), '');
// the scorer is generic: the dental example scores with its own signals and must-haves
{ const d = I.load(path.join(__dirname, '..', 'examples', 'icp.dental-clinic-booking.json')), T2 = 'Smile Dental has three clinics in Leeds. Call us to book your check-up. We welcome new patients.';
  const A2 = { treats_patients: F(true, 'Call us to book your check-up'), phone_booking: F(true, 'Call us to book your check-up'), multi_location: F(true, 'Smile Dental has three clinics in Leeds'), new_patients: F(true, 'We welcome new patients'), hiring: F(false, ''), product_only: F(false, ''), solo_operator: F(false, ''), team_size: { number: 0, quote: '' } };
  const r = R.score(A2, { buyer: 'yes' }, { text: T2, allowSolo: false, solo: { solo: false }, good: 4, maybe: 3 }, d); a.equal(r.score, 6); a.equal(r.fit, 'Good');
  a.equal(R.score({ ...A2, treats_patients: F(false, '') }, { buyer: 'yes' }, { text: T2, allowSolo: false, solo: { solo: false }, good: 4, maybe: 3 }, d).fit, 'No'); }
// a made-up quote earns nothing
a.equal(R.score({ ...A, bills_by_time: F(true, 'We charge £90 per hour') }, { buyer: 'yes' }, ctx, icp).why.some((w) => /\+3/.test(w)), false);
console.log('rules tests passed');
