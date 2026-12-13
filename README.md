# LeadSieve

**An AI lead finder for B2B SaaS that never trusts the AI.** LeadSieve finds companies that match your ideal customer profile, reads their websites, has two different AI model families check each one, and checks every AI claim word for word against the page before it counts. It scores the company, finds a contact from public sources, and drafts an email and a LinkedIn note. Everything lands in a Google Sheet for a human to review. Nothing is sent automatically.

Everything specific to your product lives in one file, `config/icp.json`, and the engine itself is product-neutral. The repo ships two worked examples: a time-tracking SaaS selling to agencies, and a booking SaaS selling to dental clinics.

```
search ─► read site ─► pre-filter ─► AI 1: facts + quotes ─► AI 2 (other family): "would they buy?"
                                            │                          │
                                            └──► code verifies every quote against the page ◄┘
                                                              │
                      score ─► contact from public sources ─► email + LinkedIn draft ─► Google Sheet
```

## Why it is built this way

| Problem with AI lead scoring | What LeadSieve does |
|---|---|
| LLMs invent "facts" | The AI must return a word-for-word quote for every yes. Code checks the quote is on the page; a made-up quote earns nothing. |
| One model's blind spots | Facts and the buyer check come from **two different model families** (for example Gemini and GPT-OSS). |
| Scores you can't explain | Points come from rules in your config, not from the AI. Every lead shows *why* (e.g. `shows hours, rates or T&M (+3), team of 12 (+2)`) with the quotes behind it. |
| Blog posts read as buying signals | Signal quotes only count from the company's own offer pages, not blog or article pages. |
| Free AI tiers run out mid-run | Rotates across Groq, Gemini (several models, each with its own quota), OpenRouter and optional SambaNova / Cloudflare / Z.ai, and moves on when one is busy or exhausted. |
| Outreach that makes claims you never approved | Every sentence about your product comes from your templates; the only words from the lead's site are verified quotes. |

## AI engineering highlights

LeadSieve is an AI engineering project about one problem: how to build a reliable pipeline on top of models that can be wrong, rate-limited or unavailable.

- **Grounding:** a model's "yes" counts only if its word-for-word quote is found on the source page. Code does the check, not another model.
- **Cross-model verification:** one model family extracts facts and a different one judges whether the company would buy.
- **Deterministic scoring:** models supply evidence; rules in the config assign the points, so every score can be traced.
- **Multi-provider routing:** requests rotate across providers and models, moving on when one is busy or out of quota.
- **Privacy before inference:** emails, phone numbers and people's names are redacted before page text reaches a model.
- **Config-driven prompts:** prompts are built from a validated customer profile, so changing the product needs no code change.
- **No invented copy:** outreach is assembled from your templates, and the only words taken from the lead's site are verified quotes.

## Features

- **Five lead sources:** intent search (phrases only a likely buyer writes, e.g. `"billed hourly"`), directory profiles (Clutch, GoodFirms, …), LinkedIn/Product Hunt/Peerlist company pages, plain search, and the UK Companies House register (optional). Plus a hand-fed Inbox tab.
- **Polite crawler:** respects `robots.txt`, blocks private/internal addresses (SSRF guard), caps page size and redirects, reads at most 5 pages per site, and redacts emails, phone numbers and people's names before any text goes to an AI.
- **Configurable scoring:** must-have requirements (pass/fail), points per buying signal with optional confirm/reject regexes, team-size bands, hiring signal, excluded business types, and Good/Maybe thresholds.
- **Contacts from public sources:** names from the company's own team pages and structured data, LinkedIn search results and Companies House directors. A name counts as *confirmed* only when two sources agree, or when the official register lists a single director.
- **Clean data:** company names from the copyright line, JSON-LD or `og:site_name`, with HTML entities decoded. The country comes from the office address, then what the site says, then the web address ending, then a clear majority of place names, and is left blank rather than guessed.
- **Daily schedule** via n8n, with catch-up if the machine was asleep and at most one scheduled run per day.
- **Runs locally** in Docker. Nothing is exposed to the network: n8n and search bind to `127.0.0.1`, and the engine has no port at all.

## Tech stack

Node.js 24 (no npm dependencies: built-in `node:sqlite`, `fetch` and `node:assert`) · SQLite · n8n · SearXNG · Docker Compose · Google Sheets API · LLM APIs (Groq, Gemini, OpenRouter, optional SambaNova, Cloudflare Workers AI, Z.ai) · Scrapingdog (optional)

## Quick start

1. **Describe your customer:** copy an example and edit it.
   ```bash
   cp examples/icp.agency-time-tracking.json config/icp.json
   ```
   See [docs/icp-guide.md](docs/icp-guide.md) for every field.
2. **Add keys:** `cp .env.example .env`, generate the two secrets (`openssl rand -hex 32`), and add API keys for at least two AI providers.
3. **Start it:** `docker compose up -d`
4. **Connect the Sheet:** create a Google Sheet with the tabs in [docs/google-sheet.md](docs/google-sheet.md). In n8n (http://localhost:5678), import `n8n/workflow.json`, replace `YOUR_GOOGLE_SHEET_ID`, connect a Google Sheets credential, then click **Execute workflow**.

Run the tests (no network, no keys needed):
```bash
cd engine && npm test
```

## Project layout

```
engine/
  engine.js     HTTP service for n8n: find → read → judge → contacts → drafts; AI rotation; SQLite state
  icp.js        loads config/icp.json, validates it, builds the AI prompts from it
  rules.js      scoring, exclusions, team size, country, company name, hiring, address parsing (pure functions)
  lib.js        crawling helpers: URL/domain handling, robots.txt, redaction, quote checking, text focus
  outreach.js   email + LinkedIn drafts from templates; shows only verified quotes
  test*.js      unit tests (scoring, parsing, config, templates)
config/         your icp.json (git-ignored) and icp.example.json
examples/       ready-made ICPs: agency time tracking, dental clinic booking
n8n/            the workflow: schedule, read Sheet, start engine, poll, write Leads/Parked/Rejected/Log
searxng/        settings for the bundled private search engine
```

## Responsible use

LeadSieve reads only public business websites, honours `robots.txt`, identifies itself with a plain user agent, sends no email, and keeps a Do-not-contact list that is checked on every run. Before you contact anyone, check the rules that apply to you (for example GDPR/PECR in the UK and EU, CAN-SPAM in the US).

## License

MIT, see [LICENSE](LICENSE).
