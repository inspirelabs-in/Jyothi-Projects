# architecture.md — Technical Architecture (code-ready)

Everything here is concrete enough to start building. Postgres-flavored SQL, a single-orchestrator agent topology, the signal generation/validation algorithm, and a full worked case study.

---

## 1. System architecture (components & flow)

```
┌──────────────────────────────────────────────────────────────────┐
│ CLIENT (web) — FOUR surfaces (objects the user navigates)           │
│  ├─ Assistant (chat) ─────────── the front door                     │
│  ├─ Business (org + offerings) ─ chat-editable + provenance         │
│  ├─ ICP & Signals (per offering) fit def + signals w/ live precision│
│  └─ Files (the store) ────────── leads land here as CSV/HTML/MD     │
│   (Discovery / deep-dive / research are BEHAVIORS, not pages.)      │
└───────────────┬──────────────────────────────┬─────────────────────┘
                │ chat (SSE/WebSocket stream)    │ REST (CRUD + file reads)
                ▼                                ▼
┌──────────────────────────────┐   ┌────────────────────────────────┐
│ API / BFF (Node or Python)    │   │ Read API (serves files, runs,   │
│  - auth, org scoping          │   │   signal validation stats)      │
│  - chat gateway               │   └────────────────────────────────┘
└──────────────┬────────────────┘
               ▼
┌──────────────────────────────────────────────────────────────────┐
│ ORCHESTRATOR (LLM, single front door · long-running spine)          │
│  - intent classify + silent route   no separate skills —            │
│  - owns conversation, shared state   everything in one prompt:      │
│  - relays worker summaries           classify → brief → route → relay│
└───┬───────────────────┬───────────────────────┬────────────────────┘
    ▼                   ▼                       ▼
┌──────────────┐  ┌────────────────────────┐  ┌──────────────────┐
│ PROFILER     │  │        HUNTER          │  │      SCORER      │
│ (LLM, long-  │  │ (LLM + JOB, long-run)  │  │ (LLM + prompt,   │
│  running)    │  │ sub-agent: discover    │  │  long-run + on-  │
│ 3 sub-agents:│  │ pipeline:              │  │  demand)         │
│  onboard_co, │  │  enrich_waterfall,     │  │ DB data + math   │
│  build_icp   │  │  match_signals,        │  │  prompt → LLM    │
│  (+pushback),│  │  dedupe, progress      │  │  returns score   │
│  define_sig  │  │ tools: people_search,  │  │  + reasoning     │
│ tools: web_  │  │  company_enrich,       │  │ tools: file_     │
│  research,   │  │  funding_lookup,       │  │  render, DB read │
│  site_crawl, │  │  hiring_signal,        │  │  (math logic     │
│  customer_   │  │  tech_stack            │  │  embedded in     │
│  enrich      │  │                        │  │  LLM prompt)     │
└─────┬────────┘  └─────────┬──────────────┘  └────────┬─────────┘
      │ writes              │ async job                 │ writes scores +
      │ org/offering/       │ (queue/worker)            │ RENDERS files
      │ icp/signal_def      │ writes account/           │
      │                     │ contact/lead/             │
      │                     │ signal_evidence           │
      ▼                     ▼                           ▼
┌──────────────────────────────────────────────────────────────────┐
│ TOOLS (plain function calls, no autonomy) — by category             │
│  Profiler: web_research · site_crawl · customer_enrich              │
│  Hunter:   people_search · company_enrich · funding_lookup ·        │
│            hiring_signal · tech_stack                               │
│  Scorer:   file_render (CSV/HTML/MD) · DB read/write (NO external)  │
│  Shared:   crm_push                                                 │
└───────────────┬───────────────────────────────┬────────────────────┘
                ▼                                 ▼
        EXTERNAL DATA                       ┌──────────────┐
   Apollo / PDL / Crunchbase /              │ JOB QUEUE     │
   job boards / BuiltWith / web             │ (background)  │
                                            └──────────────┘
                ▼
┌──────────────────────────────────────────────────────────────────┐
│ POSTGRES (source of truth: all lead rows survive)                   │
│  + FILE STORE (rendered views: CSV/HTML/MD, linked to lead_run)     │
│  + Redis (job state, run progress)  + object store (raw payloads)   │
│  + trace/eval log                                                   │
└──────────────────────────────────────────────────────────────────┘
```

> **Surfaces note:** the user navigates four object-surfaces (Assistant, Business, ICP & Signals, Files). There is **no lead-workspace grid**. Leads are delivered as files rendered by Scorer from the DB rows. See the table-vs-files decision in §2.1.

### Why this shape
- **Single orchestrator front door:** the consensus pattern — one router classifies and hands off; only one agent works the input at a time; routing is cheap (~tens of ms) vs the seconds-long worker calls, so a thin router is correct.
- **Hunter as an async job, not an inline call:** deep research overflows context and takes minutes; it must run as a background job with intermediate state and a **structured handoff** (summary) back to the orchestrator, not a raw firehose. This is the documented failure mode to design around (context-loss incoherence, premature wrap-up).
- **Scorer split from Hunter:** so you can re-score without re-enriching when a signal weight changes.
- **Tools ≠ agents:** deterministic capability behind function calls; reasoning stays in the three workers.

### Recommended V1 stack (pragmatic, not dogmatic)
- **Agent framework:** LangGraph (typed `StateGraph` for explicit shared state + node routing) *or* a thin custom orchestrator if you want full control. Typed state schemas prevent the runtime errors that kill multi-step agent runs.
- **Backend:** Python (FastAPI) — best agent/LLM ecosystem. Node fine if your team is JS-first.
- **DB:** Postgres (relational fits this domain perfectly; use `jsonb` for flexible enrichment blobs).
- **Queue:** Redis + a worker (RQ/Celery/BullMQ) for background runs; Redis also holds live run progress for the streaming UI.
- **LLM:** Claude for the reasoning workers (Profiler/Scorer) and orchestration; web research via tool calls.
- **Chat transport:** SSE (simplest) or WebSocket for streaming partials.
- **Observability:** trace every prompt/tool-call/handoff from day 1 — non-deterministic systems are untestable without it.

---

## 2. Data model (Postgres DDL)

Designed around the first-principles cuts from `review.md`: **definition ≠ evidence, fit ≠ timing, account ≠ contact, conversation links to what it produced.**

```sql
-- ========== TENANT / SELLER ==========
create table organization (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  website         text,
  positioning     text,                  -- brand / how they describe themselves
  brand_voice     text,
  profile         jsonb default '{}',     -- flexible: value props, geos served, etc.
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

-- ========== WHAT THEY SELL ==========
-- one org -> many offerings. ICP & signals hang off the OFFERING, not the org.
create table offering (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organization(id) on delete cascade,
  name            text not null,
  kind            text check (kind in ('product','service','other')) default 'product',
  description     text,
  value_props     jsonb default '[]',
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

-- ========== ICP (per offering; versioned) ==========
create table icp (
  id              uuid primary key default gen_random_uuid(),
  offering_id     uuid not null references offering(id) on delete cascade,
  version         int not null default 1,
  is_active       boolean default true,
  -- the FIT definition:
  firmographics   jsonb default '{}',   -- {industry:[], hc_min, hc_max, revenue, geo:[], ...}
  personas        jsonb default '[]',   -- [{title_keywords:[], seniority:[], dept}]
  exclusions      jsonb default '{}',   -- negative filters
  notes           text,
  created_at      timestamptz default now(),
  unique (offering_id, version)
);
-- NOTE: two offerings can legitimately share customers; that's fine, they each
-- keep their own ICP. Overlap is discovered at the lead level, not modeled here.

-- ========== SIGNAL DEFINITION (the RULE; per ICP; versioned) ==========
create table signal_definition (
  id              uuid primary key default gen_random_uuid(),
  icp_id          uuid not null references icp(id) on delete cascade,
  name            text not null,                 -- "Series A in last 90d"
  description     text not null,                 -- plain-English rule
  source          text not null,                 -- 'funding'|'hiring'|'tech'|'web'|'job_change'|...
  detect_config   jsonb not null default '{}',   -- machine params: {window_days:90, round:['A']}
  weight          numeric not null default 1.0,  -- contribution to timing score
  axis            text not null default 'timing' -- 'timing' | 'fit' (most signals = timing)
                    check (axis in ('timing','fit')),
  is_active       boolean default true,
  version         int not null default 1,
  created_at      timestamptz default now()
);

-- ========== LEADS: ACCOUNT (company) and CONTACT (person) ==========
create table account (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organization(id) on delete cascade,
  domain          text,
  name            text,
  firmographics   jsonb default '{}',     -- enriched: hc, industry, revenue, geo, tech
  enrichment_raw  jsonb default '{}',     -- raw provider payloads (audit/debug)
  created_at      timestamptz default now(),
  unique (org_id, domain)
);

create table contact (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references account(id) on delete cascade,
  full_name       text,
  title           text,
  seniority       text,
  email           text,
  email_status    text,                   -- 'verified'|'guessed'|'unknown'
  linkedin_url    text,
  enrichment_raw  jsonb default '{}',
  created_at      timestamptz default now()
);

-- ========== LEAD = a contact scored against an offering's ICP, in a run ==========
create table lead_run (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organization(id) on delete cascade,
  offering_id     uuid not null references offering(id),
  icp_id          uuid not null references icp(id),       -- which ICP version
  mode            text not null check (mode in ('discovery','deep_dive')),
  status          text not null default 'queued'          -- queued|running|partial|done|failed
                    check (status in ('queued','running','partial','done','failed')),
  requested_count int,
  summary         jsonb default '{}',     -- counts, top drivers, written summary
  created_at      timestamptz default now(),
  completed_at    timestamptz
);

create table lead (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references lead_run(id) on delete cascade,
  account_id      uuid not null references account(id),
  contact_id      uuid references contact(id),            -- may be null for account-only
  icp_id          uuid not null references icp(id),
  fit_score       numeric,                -- 0..100  (does it match the ICP?)
  timing_score    numeric,                -- 0..100  (signal-driven; why now?)
  confidence      numeric,                -- 0..1    (data completeness/verification)
  freshness_at    timestamptz,            -- newest signal evidence timestamp
  rationale       text,                   -- agent-written "why this lead"
  status          text default 'new'      -- new|reviewed|pursue|garbage|converted
                    check (status in ('new','reviewed','pursue','garbage','converted')),
  created_at      timestamptz default now()
);

-- ========== SIGNAL EVIDENCE (the RECEIPT; attached to a lead) ==========
-- this is the trust layer. one row per matched signal per lead.
create table signal_evidence (
  id                  uuid primary key default gen_random_uuid(),
  lead_id             uuid not null references lead(id) on delete cascade,
  signal_definition_id uuid not null references signal_definition(id),
  matched             boolean not null,
  evidence_text       text,               -- "Raised $12M Series A on 2026-04-02"
  source_url          text,
  source              text,               -- 'crunchbase'|'job_board'|...
  observed_at         timestamptz,        -- when the event happened (drives freshness)
  raw                 jsonb default '{}',
  created_at          timestamptz default now()
);

-- ========== THE FEEDBACK LOOP (capture from day 1) ==========
create table lead_feedback (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references lead(id) on delete cascade,
  user_id         uuid,
  disposition     text not null           -- 'good'|'garbage'|'converted'|'no_response'
                    check (disposition in ('good','garbage','converted','no_response')),
  note            text,
  created_at      timestamptz default now()
);

-- ========== FILE STORE (the delivery VIEWS, rendered from rows) ==========
-- leads are delivered as files, NOT a workspace grid. each file is rendered
-- by Scorer from the lead rows of a run, and links back to that run.
create table file (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references lead_run(id) on delete cascade,
  org_id          uuid not null references organization(id) on delete cascade,
  kind            text not null check (kind in ('csv','html','md')),
  name            text not null,
  storage_url     text,                    -- object-store pointer to the blob
  meta            jsonb default '{}',       -- {row_count, top_drivers, ...}
  created_at      timestamptz default now()
);
-- NOTE: the file is a frozen snapshot. Dispositions and re-scoring operate on
-- the `lead` / `signal_evidence` ROWS (above), never on the file. A new file is
-- re-rendered after a re-score. This is the whole reason the rows must persist.

-- ========== CHAT: conversations + messages, LINKED to what they produced ==========
create table conversation (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organization(id) on delete cascade,
  offering_id     uuid references offering(id),   -- scope, nullable
  title           text,
  created_at      timestamptz default now()
);

create table message (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversation(id) on delete cascade,
  role            text not null check (role in ('user','assistant','tool','system')),
  content         text,
  tool_call       jsonb,                  -- if assistant invoked a tool/worker
  created_at      timestamptz default now()
);

-- provenance: which message mutated which structured object
create table object_mutation (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid references message(id),
  object_type     text not null,          -- 'icp'|'offering'|'signal_definition'|...
  object_id       uuid not null,
  change          jsonb,                  -- diff
  created_at      timestamptz default now()
);
```

### How scoring reads the schema
The Scorer fetches DB data and sends it with the math logic embedded in the LLM prompt. The LLM returns both computed scores and natural-language reasoning in one response — no separate math functions or rationalize sub-agent.

- **Fit score** = how well `account.firmographics` + `contact.title` match `icp.firmographics`/`personas` (minus `exclusions`). Pure ICP match.
- **Timing score** = weighted sum over `signal_evidence` where `matched=true`, using each `signal_definition.weight`, decayed by `observed_at` recency.
- **Confidence** = data completeness + `email_status` verification + number of corroborating sources.
- **Freshness** = newest `observed_at` among matched evidence. Surface it raw; SDRs care.

### 2.1 The table-vs-files decision (codified)
**Decision: no lead-workspace grid UI. Leads are delivered as files. The normalized lead tables stay in Postgres.** These are two different layers and must not be collapsed:
- **Rows (`account`, `contact`, `lead`, `signal_evidence`)** = the invisible source of truth. They persist.
- **Files (`file`: CSV/HTML/MD)** = the views Scorer renders from those rows. They are what the user touches.

Why the rows cannot be dropped (the three things files alone can't do):
1. **Feedback** attaches to a stable `lead.id`. A CSV row has no identity — regenerate the file and every disposition orphans, killing signal validation.
2. **Re-scoring** reads `signal_evidence`. A file is a frozen snapshot; you can't run math over it.
3. **Cross-offering overlap** ("this account fits both products") is a query across rows.

So dispositions write to `lead_feedback(lead_id)`; re-scores re-run Scorer over existing rows and re-render a fresh `file`. **Rows = truth, files = views, chat = control.**

---

## 3. Dynamic signal generation & validation (your Q4)

The hard part. Signals must be (a) generated from natural language for one or many offerings, (b) concrete and machine-detectable, (c) **validated against reality**, and (d) editable by the user anytime.

### 3a. Generation — NL → concrete definition
```
User describes a signal (chat, in the ICP & Signals surface, scoped to an ICP)
        ▼
Profiler agent proposes a STRUCTURED definition:
   { name, description, source, detect_config, weight, axis }
   - it MUST pick a concrete `source` it can actually detect (funding/hiring/tech/web/job_change)
   - it MUST emit machine params in detect_config (windows, thresholds, keywords)
   - if it can't ground the signal in a real source, it says so and proposes the
     closest detectable proxy instead of inventing one (anti-hallucination guard)
        ▼
User approves / tunes weight / edits rule  → row written, versioned
```

**Multi-offering / multi-product case (your explicit requirement):**
- Signals are defined **per ICP**, and each ICP belongs to one offering — so a product gets its own signal set by default.
- For **shared signals across products** (overlapping customers): define once, then *attach* the same `signal_definition` template to multiple ICPs (copy with a shared `template_id` in `detect_config`, or a join table `icp_signal_link` if you want true sharing). V1: copy-with-link is simpler; promote to a join table only if dedup becomes painful.
- When two offerings target an overlapping customer, the **same account** can appear in two runs with different fit/timing — that's correct and useful (shows cross-sell). Overlap lives at the lead level, not forced into the ICP.

### 3b. Validation — does the signal actually predict good leads?
Two-stage, because you can't wait for conversions to start trusting a signal.

**Stage 1 — Detectability/precision dry-run (immediate, before first real use):**
- Run the new signal's `detect_config` against a sample of known accounts (the client's existing customers + a random control set).
- Report: *coverage* (% it fires on), *base rate* (does it fire on everything? then it's useless), and *separation* (does it fire more on known-good customers than on the control?). A good signal fires **more on customers than on random**. If it fires equally, it's noise — flag it.

**Stage 2 — Outcome validation (continuous, from the feedback loop):**
- As SDRs disposition leads, compute per-signal **precision** = `good / (good + garbage)` among leads where that signal fired.
- Surface it live in the ICP & Signals surface ("Series A: fired on 34, 61% marked good"). 
- Auto-flag low-precision signals; the agent proactively suggests reweighting or retiring. High-precision signals get their weight nudged up (with user confirmation — never silently).

**Editability:** every change is a new `signal_definition.version`. Changing a weight or rule offers an optional **re-score** of existing leads (Scorer re-runs, no re-enrichment needed — that's why Scorer is separate). The user is always in control; the system only *recommends*.

### 3c. Validation math (drop-in)
```
precision(signal)  = good_count / max(1, good_count + garbage_count)
lift(signal)       = fire_rate_on_customers / max(ε, fire_rate_on_control)
timing_score(lead) = 100 * Σ_matched ( weight_i * recency_decay(observed_at_i) )
                          / Σ_active ( weight_i )           -- normalized 0..100
recency_decay(t)   = exp(-age_days / half_life_days)        -- half_life ~ source-specific
```

---

## 4. Tool / data-source mapping (your Q on Apollo/Clay/marketing)

| Tool (function) | V1 source(s) | What it traps | Notes |
|---|---|---|---|
| `people_search` | Apollo API | contacts matching persona | broad + cheap + you know it |
| `company_enrich` | Apollo → PeopleDataLabs (waterfall) | firmographics, HC, industry | waterfall = try A, fall back to B; ~80% vs ~40–50% single-source |
| `funding_lookup` | Crunchbase | funding events (timing) | highest signal/cost, clean dates |
| `hiring_signal` | job-board scrape / jobs API | open roles (timing) | "hiring SDRs" = expansion intent |
| `tech_stack` | BuiltWith / Wappalyzer | installed tech (fit+timing) | tech adoption/change = trigger |
| `web_research` | LLM web search | context, news, "why now" | the reasoning glue (Claygent-style) |
| `crm_push` | HubSpot/Salesforce API | delivery | two-way later; one-way V1 |

**On Clay specifically:** don't make it infrastructure in V1 — it's a UI product and automating it is fragile; replicate the *waterfall concept* yourself with the table above. Clay is your conceptual benchmark, not a dependency.

**The "marketing signal" you were reaching for** = intent data. V1: skip third-party intent (expensive, noisy). Phase 2: web-visitor de-anonymization (RB2B/Vector/Warmly) — highest-value because it needs a pixel on the *client's* site, which is also a stickiness land-grab. **V1 picks just 2 sources: funding + hiring.** Two good signals beat a static list.

---

## 5. Case study (end-to-end worked example)

**Client:** "DealReach" — a coupons/deals platform (GrabOn-shaped). Sells two offerings: **(O1) Sponsored Merchant Listings**, **(O2) Affiliate-Delivery-as-a-Service**. These share *some* customers (a brand might buy both) — the per-offering ICP model handles this cleanly.

**Step 1 — Onboard (Profiler + `web_research`).**
SDR lead types the business in chat; agent crawls dealreach.com, proposes an org profile and both offerings. Confirmed. → `organization`, 2× `offering`.

**Step 2 — ICP for O1 (Profiler).**
Agent: "Who buys sponsored listings?" → proposes: D2C/retail brands, HC 50–1000, India+UAE, persona = Head of Growth / Performance Marketing. It enriches DealReach's 3 named customers, notices they're all 200–1000 HC, and **pushes back** on the SMB instinct. User widens. → `icp` (O1, v1).

**Step 3 — ICP for O2 (Profiler).**
Different shape: brands that *already run affiliate programs but lack delivery muscle* — persona = Affiliate/Partnerships Manager. → `icp` (O2, v1). *Same customer can appear in both; that's the cross-sell view.*

**Step 4 — Signals (Profiler → ICP & Signals surface).**
For O1: "brands ramping paid search" → `tech_stack`/`web_research` proxy (detects ad-tech + recent campaign pages), and "brands that just raised" → `funding_lookup` (window 120d). For O2: "brands hiring affiliate/partnerships roles" → `hiring_signal` (title keywords). Each gets a Stage-1 dry-run: the funding signal shows good *lift* (fires 3× more on known customers than control) → kept at weight 1.5; the "ramping paid search" proxy shows weak separation → flagged, weight dropped to 0.5, user keeps it provisionally.

**Step 5 — Find leads, O1, discovery mode (Hunter + Scorer, background job).**
"Find 50 strong O1 leads." Orchestrator confirms, kicks a background run, returns a progress handle instantly. Hunter: `people_search` + `company_enrich` (waterfall) for candidates, then `funding_lookup` + `tech_stack` per candidate → writes `signal_evidence`. Scorer: fit (firmographic match) × timing (funding recency-weighted) → writes `lead.rationale` → renders CSV/HTML/MD into the **file store**. Chat posts "Found 212 → 38 high-fit + fresh-signal. Top driver: Series A in 120d (14 leads)." with links to the files.

**Step 6 — Deep-dive, O2 (Mode B).**
Client pastes 15 brand names they met at a conference. Same pipeline minus discovery: enrich → `hiring_signal` match → score. 4 come back hot ("hiring 2 partnerships managers, source: careers page, 6 days ago"). Near-real-time because the set is small.

**Step 7 — Review (Files surface — HTML dashboard, not a grid, not chat).**
SDR opens the rendered HTML file, sorts by timing_score, reads evidence + source links per row, marks 9 "pursue," 6 "garbage" (the "ramping paid search" proxy produced most of the garbage) — dispositions write back to the `lead` rows — and exports 9 to HubSpot via `crm_push`.

**Step 8 — Learn (feedback loop).**
Dispositions roll up: funding signal precision = 78% (good), paid-search proxy = 22% (bad). The ICP & Signals surface flags the proxy red; agent suggests retiring it. User retires it; offers re-score → Scorer recomputes timing over existing rows without re-enriching → re-renders a fresh file. **Next O1 run is measurably cleaner.** Loop closed.

**What the SDR experienced:** one assistant, plain English, fast trustworthy files with receipts on every row, and a system that visibly got smarter. No agent dropdown, no filter spreadsheet, no naked list. That's the product.

---

## 6. Build order 

1. **Schema + CRUD + chat gateway** (org/offering/icp/signal_definition editable via chat *and* panel; provenance logging).
2. **Profiler worker** (onboarding, ICP, signal generation with the anti-hallucination grounding guard).
3. **2 real tools only:** `company_enrich` (Apollo+PDL waterfall) + `funding_lookup` + `hiring_signal`. (Yes that's 3 — funding and hiring are your two signals; enrich is plumbing.)
4. **Hunter as a background job** (queue, progress in Redis, streaming partials) + **Scorer**.
5. **File store + Scorer render** (HTML dashboard with evidence per row, plus CSV/MD — *this is the differentiator, don't skimp on the evidence*).
6. **Feedback capture + signal validation stats** (capture in step 1's schema; surface in the ICP & Signals surface).
7. Trace/eval logging throughout — you can't tune a non-deterministic system you can't see.

---

## 7. Tradeoff: artifacts-per-conversation vs unified leads dashboard

Refer to `core.md` §11 for the full reasoning. In short:

- **V1 choice:** leads are delivered as artifacts per run (files in the store), not a unified dashboard. Each file is scoped to one `lead_run`, one ICP, one goal.
- **Why:** preserves context, limits cognitive load, keeps feedback cleanly attached to the ICP/signal version that produced it, and avoids building a grid/filter workspace.
- **Escape hatch:** normalized DB rows (`lead`, `account`, `contact`, `signal_evidence`) persist regardless. A unified dashboard can be built as a new UI surface over the same tables — no schema migration required.

This tradeoff is re-evaluated when cross-run dedup becomes a voiced pain point.

