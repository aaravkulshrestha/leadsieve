# Writing your ICP (`config/icp.json`)

The ICP file is the only thing you change to point LeadSieve at a different market. It is loaded at the start of every run, so edits need no restart. If it has a mistake, the run stops with a message that names the field.

Start from an example:
- `examples/icp.agency-time-tracking.json`: a time-tracking SaaS selling to agencies (scores how they bill clients)
- `examples/icp.dental-clinic-booking.json`: a booking SaaS selling to dental clinics (scores how patients book)

## `product`
| Field | Used for |
|---|---|
| `name`, `description` | The buyer-check prompt ("would this company buy *name*: *description*?"). |
| `pitch` | The product paragraph in every email. Write it yourself: the AI never writes product claims. |
| `website`, `demo_link`, `sender_name`, `sender_role`, `sender_address` | Email footer. The Sheet's Settings tab can override them. |

## `target`
| Field | Used for |
|---|---|
| `buyer`, `not_buyer` | What "yes" and "no" mean in the buyer check. Be concrete. |
| `product_only` | What "sells only its own product" means for your market (these are disqualified). |
| `business_types` | Search terms, combined with each location (e.g. `web design agency London`). |
| `locations` | `[{ "country": "UK", "search_code": "uk", "cities": [...] }]`. `search_code` is the Google country code used for search. |
| `directories` | Optional `site:` searches for directory profiles, e.g. `site:clutch.co/profile`. |
| `types`, `exclude_types`, `exclude_patterns` | The AI labels each company with one type. Types in `exclude_types` are disqualified. `exclude_patterns` adds a regex per type so they are also caught before any AI call. Built-in patterns exist for recruitment, accounting, training and marketplace. |
| `relevant_words` | Regex. A site with none of these words (and no signal words) is skipped before any AI call. |
| `team` | `min`/`max`: allowed team size (outside = disqualified). `sweet_max`: up to this size earns `points_sweet`; above it earns `points_ok`. |
| `hiring_points` | Points when the site names a specific open role. |
| `allow_solo` | Keep one-person businesses. |
| `uk_sic_codes` | Optional: industry codes for the UK Companies House source. |

## `requirements` (must-haves)
Each is a yes/no fact the AI must prove with a word-for-word quote. If any is missing, the company is **No**.
```json
{ "key": "treats_patients", "label": "treats patients", "question": "is a dental practice or clinic that treats patients." }
```

## `signals` (what earns points)
```json
{ "key": "bills_by_time", "label": "shows hours, rates or T&M", "points": 3, "more": true,
  "question": "the company itself states hourly or day rates ...",
  "confirm": "regex the quote must match for full points",
  "reject": "regex that voids a quote (negations, explainers)",
  "partial": { "pattern": "regex for a weaker form", "points": 1, "label": "mentions retainers only" } }
```
- The AI answers `question` with a quote. Code checks the quote is really on the page, and only on non-blog pages.
- `confirm`, `reject` and `partial` are optional regexes that let code, not the AI, decide what the quote proves.
- `more: true` lets the AI return up to 3 extra quotes for this signal; the best verified one counts.
- The `confirm` words also steer the crawler: sentences containing them are kept when a page is trimmed for the AI, and sites that mention them are judged first.

## `intent`
`phrases`: search phrases that only a likely buyer would write on its own site. They are combined with business types and countries. With `page_must_match` (a regex), intent hits are dropped unless the site really contains it; without it, the `confirm` regexes are used.

## `thresholds`
`good` and `maybe`: the minimum score for each. The Settings tab can override them.

## `outreach`
| Field | Used for |
|---|---|
| `subject`, `email` (list of lines), `linkedin` | Templates. Tokens: `{{GREETING_NAME}} {{FIRST_NAME}} {{COMPANY}} {{PRODUCT}} {{PITCH}} {{OPENER}} {{QUOTE}} {{TOPIC}} {{DEMO_LINK}} {{SENDER_NAME}} {{SENDER_ROLE}} {{SENDER_FOOTER}} {{PRODUCT_URL}}`. A line whose token is empty is left out, so a lead without a usable quote never gets a half-empty line. |
| `hook` | Opening line when no public signal was found. |
| `signal_topic`, `signal_lines`, `signal_types` | The outreach step looks for one public fact (hiring, growth, many clients, …) about the company. `signal_lines` maps a fact type to your opening line for it. `signal_types` can add types of your own. |
| `topic` | Fills `{{TOPIC}}` in the subject. |

## Checking your file
```bash
cd engine && node -e "const I=require('./icp'); const x=I.load('../config/icp.json'); console.log(I.promptA(x)); console.log(I.promptB(x))"
```
This prints the exact prompts the AIs will get. Then run `npm test`: `test_icp.js` loads every file in `examples/`.
