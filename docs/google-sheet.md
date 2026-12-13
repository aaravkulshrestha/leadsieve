# Google Sheet setup

LeadSieve uses one Google Sheet as its control panel and output. Create a Sheet with these tabs (names must match exactly), then put its ID (the long part of the URL between `/d/` and `/edit`) in place of `YOUR_GOOGLE_SHEET_ID` in the n8n workflow.

## Settings
Column A = setting name, column B = value (row 1 is a header). Every setting is optional; the defaults are shown.

| Setting | Default | What it does |
|---|---|---|
| `good_min_score` / `maybe_min_score` | from icp.json (`thresholds`) | Score needed for Good / Maybe. Lower scores go to Parked. |
| `countries` | all in icp.json | Narrow the run to some locations, e.g. `UK, India`. |
| `sender_name`, `sender_role`, `sender_address`, `demo_link` | from icp.json (`product`) | Used in the drafts. A lead is not "Ready to send" until name and postal address are set. |
| `make_outreach` | `yes` | `no` skips drafting. |
| `allow_freelancers` | from icp.json (`target.allow_solo`) | `yes` keeps one-person businesses. |
| `sites_per_day` | 400 | Websites read per run. |
| `companies_judged_per_day` | 60 | AI checks per run. |
| `max_pages_per_site` | 5 | Pages read per website. |
| `intent_queries_per_day`, `directory_queries_per_day`, `deep_queries_per_day`, `search_queries_per_day` | 60, 12, 30, 12 | Searches per source per run. |
| `budget_intent`, `budget_directories`, `budget_search`, `budget_inbox`, `budget_registries` | 40, 15, 5, 5, 0 | How many of each source are judged first. |
| `daily_ai_budget`, `groq_daily_budget`, `gemini_daily_budget`, `samba_daily_budget`, `cf_daily_budget`, `zai_daily_budget` | 50, 150, 600, 20, 60, 200 | Daily call limits per provider (OpenRouter is `daily_ai_budget`). |
| `daily_credit_cap` | 10000 | Scrapingdog credits per day. |
| `memory_days` | 90 | A company added by hand is re-checked if its last check is older than this. |
| `judge_model`, `second_opinion_model`, `backup_second_model`, `gemini_model` | built-in | Override a model ID. |

Optional list overrides (one item per row, from row 2): column E = business types, column H = UK SIC codes, column J = directory searches. Empty columns fall back to icp.json.

## Inbox
Add companies by hand. Columns: A (free), **B company**, **C website**, D source, E country, F (free). LeadSieve writes **G status**, H date and I result.

## Leads and Parked
Written by LeadSieve, one row per company (35 columns, header in row 1). Leads holds Good and Maybe, Parked holds the rest. Main columns: Company, Website, Country, City, Source, Score, Fit, **Why**, **Proof (quotes from their site)**, Buyer check, Team size, Contact name/role, Email, Email type, Email domain check, Your decision, Notes, Sent on, **Domain (column X, used to avoid duplicates)**, Email subject, Email draft, Draft file, **Ready to send**, LinkedIn note.

## Rejected
Rewritten on every run: companies that failed a basic rule, with the rule and the evidence. Type `yes` in column H to have a company checked again on the next run.

## Do not contact
Column A: domains or email addresses that LeadSieve must never add or draft for.

## Log
One row per run: start time, sources, counts per Fit, AI calls, errors.
