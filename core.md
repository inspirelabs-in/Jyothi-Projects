# core.md — The Product: Data Flow, UX, Agents, and How Each Step Works

This is the "how it actually behaves" document. `architecture.md` turns this into schemas and tech. Read this one first.

---

## 0. The one-sentence product

> A conversational analyst that learns the client's business, builds an ICP **per offering**, hunts on **fresh signals**, and delivers SDRs a list of leads **with the receipts** (why it matched + what the signal is + how confident we are).

Everything below serves that sentence.

---

## 1. The mental model: two axes, four objects, one loop

**Two axes of a good lead:** `Fit` (should they buy?) × `Timing` (why now?). Score both, separately.

**Four core objects** the whole product revolves around:
1. **Organization** — the client (the seller). Root of everything.
2. **Offering** — a product or service the client sells. *One org → many offerings.*
3. **ICP** — who's a fit, defined **per offering** (with an optional org-level default).
4. **Signal** — a reason-to-buy-now, attached to an ICP. Split into **definition** (the rule) and **evidence** (the observed fact on a lead).

**One loop** that makes it smarter: SDR dispositions a lead (good/bad/converted) → that feedback validates or weakens signals → next run is sharper.

---

## 2. The data flow (narrative, end to end)

```
                        ┌─────────────────────────────────────────────┐
                        │  CONVERSATIONAL FRONT DOOR (one assistant)    │
                        │  user types in plain English, always.         │
                        └───────────────────┬───────────────────────────┘
                                            │  (silent router decides intent)
        ┌──────────────────┬───────────────┼────────────────┬─────────────────────┐
        ▼                  ▼               ▼                ▼                     ▼
   [Understand]      [Define ICP]     [Define Signals]   [Find Leads]        [Review/Steer]
   org+offering      per offering     per ICP            (2 modes)           dispositions
        │                  │               │                │                     │
        └──────────────────┴───────────────┴────────┬───────┴─────────────────────┘
                                                     ▼
                                          STRUCTURED STATE (DB)
                                org → offerings → icps → signal_defs
                                                     │
                                                     ▼
                                        BACKGROUND RESEARCH JOBS
                             (discover → enrich → match signals → score → dedupe)
                                                      │
                                                      ▼
                                           FILE STORE (rendered views)
                               CSV · HTML · MD — rendered from DB rows by Scorer,
                                    each lead with fit score, timing score,
                                        signal evidence + source link, rationale
                                                      │
                                                      ▼
                                         SDR ACTIONS + DISPOSITIONS
                                                      │
                                                      └────────► feeds back into signal validation
```

**The key flow rule:** chat *mutates structured objects*; structured objects *drive jobs*; jobs *populate the file store*; the file store *captures feedback*; feedback *re-tunes objects*. Chat is never the storage — it's the editor.

---

## 3. The two lead-discovery modes (you named these — formalizing)

**Mode A — Discovery (outbound hunt).** "Go find me people who match." The agent searches across data sources + web, applies the offering's ICP, matches signals, scores, returns a ranked list. This is the heavy, background-job path.

**Mode B — Deep-dive (client gives names).** "Here's a list / a name — research it and tell me who's worth it." The agent enriches each, runs signal matching against the ICP, scores, returns the same enriched output. Lighter, faster, often near-real-time for small lists.

Both modes **converge on the same output object** (a scored, evidenced lead) and the same workspace. That's what lets you keep one UX. The only difference is the *source* of the candidate set (we found them vs you gave them).

---

## 4. The UX — surfaces, and what each does

Four surfaces. That's it for V1. Resist adding more.

### Surface 1 — Assistant (the front door)
- A single chat. No agent picker, no mode dropdown.
- Left rail: list of the client's **offerings** and recent **lead runs**.
- The chat is context-aware: if you're scoped to "Offering: Analytics Suite," it talks about that.
- This is where *everything* starts. "Set up my company," "build an ICP for X," "find me leads for Y," "why did lead #42 score low" — all typed here, all routed silently.

### Surface 2 — Business (org + offerings, structured, chat-editable)
- A readable profile of the org: positioning, brand, value props.
- A list of offerings; click one to see its details.
- **Every field here was filled by chat and is editable by chat OR inline.** The chat and the form are two views of the same object. (This is the antidote to "chat that's secretly a form" — here the form is honest, and chat is the fast path.)
- Shows *provenance*: "this value prop was confirmed in conversation on 2026-05-30."

### Surface 3 — ICP & Signals (per offering)
- Scoped to one offering. Shows the current ICP: firmographics, persona(s), geos, exclusions — plus the signals attached to this ICP, each with name, plain-English rule, source, weight, and **a live validation stat** ("matched 34 leads last run; 61% of those SDRs marked 'good'").
- ICP is built conversationally ("who buys this?") and signals are added the same way ("companies hiring SDRs right now") — both rendered as editable structured panels.
- **Pushback is a feature:** the agent surfaces tension ("you said SMB, but enrichment of your 3 named customers says 500+ HC — widen?"). This is what makes it feel like an analyst, not a wizard.
- Versioned. You can see ICP v1 → v2 and why it changed.
- Toggle, reweight, retire signals. Changes are versioned and **trigger optional re-scoring** of existing leads.

### Surface 4 — Files (THE delivery surface — NOT a grid, NOT chat)
> **Design decision (taken, with reasoning below): leads are delivered as FILES, not as a dedicated workspace grid.**
- A **file store** (DB-backed): each lead run renders artifacts the agent chose for the request — **CSV** (sort/export), **HTML** (dashboard to review, evidence per row), **MD** (quick summary).
- Click a file → preview. The HTML preview shows each lead with fit score, timing score, **top signal + evidence + source link**, confidence, freshness, and the agent's "why this lead" rationale.
- Dispositions (👍 pursue / 👎 garbage) live on the lead rows *inside* the preview, and write back to the database (see the table-vs-files decision below).
- Each file links back to the `lead_run` that produced it (status, counts, which ICP/signal version).

> **The table-vs-files decision (and why it's not what it looks like):** We drop the *dedicated lead-workspace grid UI*. We do **not** drop the *normalized lead tables in the database*. These are different layers. The user touches files; the system keeps `account`/`contact`/`lead`/`signal_evidence` as real rows underneath. Why the rows must survive: (1) **feedback** attaches to a stable `lead.id` — a CSV row has no identity, so a regenerated file orphans every disposition and signal validation dies; (2) **re-scoring** ("changed a weight, re-rank without re-enriching") needs `signal_evidence` to still exist — a file is a frozen snapshot you can't run math over; (3) **cross-offering overlap** ("this account fits both products") is a query across rows files can't answer. So: **files = the views the agent renders; tables = the invisible source of truth.** This gives the clean file-first UX *and* keeps the loop, re-score, and overlap powers. Killing the tables to "simplify" would quietly amputate the three things that make this more than a list generator.

Each surface maps to objects the user actually navigates. **Discovery, deep-dive, research are NOT pages — they are agent behaviors that produce files.** The user navigates objects, not agents.

---

## 5. How to show SDRs the leads — the answer to your explicit question

You asked: background processing, chat-based, or both (customized)? **Both, split by job — this is the correct and defensible answer:**

- **Generation = background job.** Deep research is slow (minutes). Never block the user. Kick it off from chat, return immediately with "working on it, ~3 min, I'll drop the files in your store," stream partial results as they land, notify on completion. Long-running agent design is a known hard problem and must be deliberate, not an afterthought.
- **Steering = chat.** "Tighten to fintech," "drop anyone without a fresh signal," "find more like lead #12" — natural language, mutates the run.
- **Review = files.** The leads are rendered as files (CSV/HTML/MD) in the file store, never in the chat transcript. SDRs open the HTML dashboard to triage; the agent picks the format that fits the request.
- **Explanation = chat, on demand.** "Why did #42 score 40?" → agent answers in chat, pulling from the structured scoring it already computed (read from the DB rows behind the file).

So: **chat to start and steer, files to review, chat to explain.** The lead data is structured and persistent in the DB; the files are rendered views; chat is the control surface over both.

---

## 6. The agents — how many, and what each is (V1)

**Hard rule from the research: do not build an agent per noun.** Start minimal; split only where context genuinely overflows. Concretely, V1 has **one orchestrator + three capability workers + a set of plain tools.** The user sees ONE assistant.

### The Orchestrator (router) — 1
- The single conversational front door. Classifies intent and routes silently.
- Holds the conversation, owns shared state, decides which worker/tool to invoke, assembles replies.
- Routing is cheap and fast — the expensive part is the workers, so a thin router is the right call.
- It does NOT do heavy research itself; it delegates so its context stays clean.

### Worker 1 — Profiler (understand + define)
- Handles: company/offering understanding, ICP construction, signal definition.
- Conversational, reasons about the business, proposes structured objects, pushes back.
- Output: writes/updates `organization`, `offering`, `icp`, `signal_definition` rows.
- *Why its own worker:* this is exploratory, low-tool, high-reasoning — a different mode from research.

### Worker 2 — Hunter (discovery + enrichment + signal matching)
- The heavy one. Runs the background research job. For each candidate: enrich (waterfall across data sources), match signal definitions → produce signal evidence, gather web context.
- This is the one place context genuinely overflows (hundreds of candidates), so it runs as a **job with per-lead sub-tasks**, with structured handoff back to the orchestrator (summary, not raw firehose). Long-horizon orchestration with intermediate state is exactly what this needs.
- Output: `account`, `contact`, `signal_evidence` rows.

### Worker 3 — Scorer (fit × timing + rationale)
- Takes enriched leads + signal evidence + the ICP, computes fit score, timing score, confidence, and writes the one-paragraph "why this lead" rationale.
- Kept separate from Hunter so scoring logic can change and **re-run over existing leads** without re-enriching (saves money, enables "re-score after I changed a signal weight").

### Tools (not agents) — shared by the workers
Plain function calls, no autonomy: `people_search`, `company_enrich`, `web_research`, `funding_lookup`, `hiring_signal`, `tech_stack`, `crm_push`. Tools are deterministic-ish; agents reason. Don't promote a tool to an agent.

> **When you'd add a 4th agent (NOT V1):** an Outreach/Sequencer agent that writes and sends. Deliberately out of scope — many buyers don't want AI sending yet, and it doubles your trust/compliance surface. Ship research+trust first.

### On the "analyst pushback agent" — it is NOT an agent
You may have pictured pushback as its own agent. It isn't, and shouldn't be. **Pushback is a behavior baked into Profiler's prompt + skill, not a separate agent.** It has no tools of its own and no distinct context — it's the clause that makes Profiler tell you when your stated ICP contradicts your enriched reality. Promoting it to an agent would be the exact "agent per noun" trap. Pushback = a prompt directive (spelled out in 6a below), nothing more.

---

## 6a. Each agent in detail — prompt, skill, tools, long-running behavior

Every worker is a **long-running agent**: it persists across multiple turns within its job, owns intermediate state, and hands control back to the orchestrator with a *summary* (never the raw firehose). Each has (1) a **system prompt** defining its role/contract, (2) one or more **skills** — reusable instruction modules it loads for a sub-task — and (3) its own **category of tools**.

> A **skill** here = a named, reusable instruction block (procedure + output contract + guardrails) the agent loads when doing a specific sub-task. Think of it as a SKILL.md the agent reads before acting. One agent can have several skills.

### ORCHESTRATOR
- **System prompt (essence):** *"You are the single front door. You never do research or scoring yourself. Read the user's message, classify intent into {onboard, define_icp, define_signal, find_leads, deep_dive, explain, steer, chitchat}, resolve the active scope (org + offering), and route to exactly one worker with a clean task brief. Hold the conversation and shared state. When a worker returns a summary, relay it to the user in plain language. Never expose worker names, agent topology, or internal mechanics. If intent is ambiguous, ask ONE clarifying question, then route."*
- **Skills:** `intent_classify` (map message → intent + scope), `task_brief` (compress convo into a clean brief for the worker), `summary_relay` (turn a worker summary into a user-facing reply).
- **Tools:** none external. Its only "tools" are *route-to-worker* and *read/write shared state*.
- **Long-running:** it's the persistent spine of the whole session; every other agent's lifetime nests inside it.

### PROFILER  (define + pushback)
- **System prompt (essence):** *"You are a sharp B2B analyst who learns a seller's business and defines who they should sell to. You propose STRUCTURED objects (org/offering/icp/signal_definition), never freeform prose-only answers. You are skeptical: when the user's stated target contradicts evidence (e.g. their named customers enrich to a different size/industry), you SURFACE the tension and propose the evidence-backed alternative before writing. You never invent a signal you cannot ground in a real data source; if you can't, you propose the closest detectable proxy and say so. Every object you write logs provenance back to the message that produced it."*
- **Skills:**
  - `onboard_company` — crawl site + web_research → propose org profile + first offering; output contract = `organization` + `offering` draft.
  - `build_icp` — ask the fit questions, enrich named customers, run the **pushback check**, propose `icp` (firmographics + personas + exclusions), versioned.
  - `define_signal` — NL → concrete `signal_definition` (must pick a real `source` + `detect_config` + weight); then trigger the Stage-1 dry-run.
  - `pushback` (the "analyst pushback" you asked about) — *"Compare stated targeting against enriched reality. If firmographic deltas exceed a threshold, state the mismatch plainly, show the evidence, propose the corrected definition, and ask the user to confirm before writing. Do not silently obey; do not silently override."*
- **Tools:** `web_research`, `site_crawl`, `customer_enrich` (to enrich named customers for the pushback check). Low-tool, high-reasoning.
- **Long-running:** persists across a multi-turn definition session (onboarding → ICP → signals can span many turns); holds the draft objects until the user confirms.

### HUNTER  (discover + enrich + signal-match)  — the async JOB
- **System prompt (essence):** *"You build a candidate set and turn each candidate into an enriched, evidence-backed lead. You run as a background job over many candidates. For each: enrich via WATERFALL (try source A; on miss, fall back to B); then test every active signal_definition for this ICP and, when it fires, WRITE the evidence (fact + source_url + observed_at). You never score — you only gather facts and receipts. You emit progress as you go and hand back a compact summary, not the raw payloads."*
- **Skills:**
  - `discover` — translate the ICP into queries for `people_search`; build the candidate set (Mode A only).
  - `enrich_waterfall` — ordered source attempts with fallback; merge into `account`/`contact`; stash raw payload.
  - `match_signals` — for each `signal_definition`, run its `detect_config` against the candidate → write `signal_evidence(matched, evidence_text, source_url, observed_at)`.
  - `progress_report` — push run progress to the channel the UI watches.
- **Tools:** `people_search`, `company_enrich`, `funding_lookup`, `hiring_signal`, `tech_stack`, `web_research`. The data-heavy category.
- **Long-running:** this is the canonical long-runner — minutes, hundreds of per-candidate sub-tasks, intermediate state in the job store. Designed against the known failure modes (context-loss incoherence, premature wrap-up): it processes in batches, checkpoints, and resets context between batches with a structured carry-over.

### SCORER  (fit × timing + rationale + render)
- **System prompt (essence):** *"You read enriched leads + their signal_evidence + the ICP, and you produce the two-axis scores, confidence, freshness, and a one-paragraph human rationale per lead. You do NOT call external data tools — everything you need is already in the DB. You can be re-run over existing leads at any time (e.g. after a weight change) without any re-enrichment. After scoring, you render the requested files."*
- **Skills:**
  - `score_fit` — match `account.firmographics` + `contact.title` against `icp` minus exclusions → 0–100.
  - `score_timing` — weighted, recency-decayed sum over matched `signal_evidence` → 0–100.
  - `write_rationale` — compose the "why this lead" paragraph from the scores + top evidence.
  - `render_files` — produce CSV / HTML / MD from the scored rows; the agent picks formats to fit the request (summary→MD, export→CSV, review→HTML).
- **Tools:** `file_render`, plus DB read/write. No external data tools (by design — that's the re-score guarantee).
- **Long-running:** runs as the second half of the job, and *separately* on demand for re-scores. Its independence from Hunter is the whole reason re-scoring is cheap.

### Tool categories at a glance
| Agent | Tool category | Why |
|---|---|---|
| Orchestrator | route + state only | thin router, no real work |
| Profiler | reasoning/context (`web_research`, `site_crawl`, `customer_enrich`) | exploration + pushback |
| Hunter | data acquisition (`people_search`, `company_enrich`, `funding_lookup`, `hiring_signal`, `tech_stack`) | the firehose |
| Scorer | compute + render (`file_render`, DB) | no external = re-score safe |

---

## 7. How each step is *envisioned* (the experience, step by step)

**Step 1 — Onboard the business (Profiler).**
User: "We're GrabOn-style — we run a coupons/deals platform, we sell sponsored merchant listings and an affiliate-delivery service to brands." Agent asks 3–4 sharp questions, optionally crawls the client's site, and proposes a structured company profile + a first offering. User confirms in chat or edits the panel. *Outcome: `organization` + first `offering` exist, with provenance.*

**Step 2 — Build an ICP for an offering (Profiler).**
Scoped to "Sponsored Listings." Agent: "Who's the best-fit buyer — what kind of brand, what size, which persona signs off?" It proposes firmographics + persona + exclusions, **and pushes back** using any named-customer enrichment. User tunes. *Outcome: `icp` v1 under that offering.*

**Step 3 — Define signals (Profiler → Signal Studio).**
Agent: "What tells you a brand is ready *now*?" User: "When they start running a lot of paid search / launch new products." Agent converts each into a concrete, sourced definition with a suggested weight. User approves. *Outcome: `signal_definition` rows under the ICP.*

**Step 4 — Find leads (Hunter + Scorer).**
User: "Find me 50 strong leads for sponsored listings." Orchestrator confirms scope, kicks a **background run**, returns instantly with a progress handle. Hunter discovers candidates, enriches via waterfall, matches signals → evidence. Scorer scores fit×timing, writes rationale, renders files. Partial results stream as progress; chat gets a summary + the files appear in the **file store** when done. *Outcome: a `lead_run` full of scored, evidenced leads (DB rows) + rendered files.*

**Step 5 — (Mode B variant) Deep-dive a given list.**
User pastes 20 company names. Same pipeline minus discovery — straight to enrich → match → score → render. Faster, often near-real-time. Same output object, same file store.

**Step 6 — Review & steer.**
SDR opens the HTML file in the store, sorts by timing score, reads the evidence per row, marks 8 as "pursue," 5 as "garbage" (dispositions write back to the `lead` rows), exports the CSV.

**Step 7 — Learn.**
Dispositions roll into Signal Studio's validation stats. A signal that keeps producing "garbage" gets visibly flagged ("low precision — 18% good"); the agent proactively suggests retiring or reweighting it. *Outcome: next run is sharper. The loop closes.*

---

## 8. Customer-first vs UX, when they conflict (your operating-mindset ask)

Your rule was: keep customer value first; if value and UX collide, know how to weigh them. The tie-breaker for THIS product:

- **Value (a trustworthy, signal-backed lead) wins over UX polish** — because the entire wedge is trust. A slightly clunkier flow that shows evidence beats a gorgeous flow that shows naked rows.
- **But UX wins over completeness** — a *narrow, fast, beautifully-explained* list of 30 beats a sprawling 500-row dump, even if the dump technically contains more "value." Scope tight, explain richly. Breadth is a phase-2 problem; trust is a day-1 problem.

Net: **Trustworthy-and-narrow > pretty-but-naked > broad-but-noisy.** Hold that ranking when you make trade-offs.

---

## 9. First-principles check — does every captured data point earn its place?

| Data point | Why it must exist (the job it does) | Cut it if… |
|---|---|---|
| org profile | scopes all research; without it research is generic | never — it's the root |
| offering | enables per-offering ICP (the structural edge) | you only ever sell one thing (unlikely) |
| icp (per offering) | defines *fit*; the filter | never |
| signal_definition | defines *timing*; the differentiator | never |
| signal_evidence | the "receipt" per lead; the trust layer | never — this IS the moat |
| fit_score / timing_score | lets SDRs triage by the two axes | never |
| confidence/freshness | tells SDR how much to trust the row | never |
| rationale text | the human-readable "why" | could defer, but cheap and high-trust |
| **disposition/feedback** | the *only* way signals get validated | **never — capture from day 1 even if unused** |
| conversation→object link | provenance + traceability + re-steer | never if you want chat to mean anything |

If a field can't fill the middle column, it doesn't go in the schema. That's the test.

---

# 10. Navigation, agent prompts, skills & per-feature data flows

*(Added after review — this section makes the agentic layer concrete: how the product is navigated, the exact role of each agent, the prompt each one carries, the skills it owns, its tool category, and how data flows for every feature including the analyst-pushback behavior.)*

## 10.1 How the product is navigated (object-scoped, not feature-scoped)

There is **one screen**: chat (left) + context rail (middle-left) + workspace/file-store (right). The user never navigates *to* an agent or a feature. They navigate to **objects** — an offering, an ICP, a signal set, a lead run — by clicking the rail. Clicking an object **re-scopes the one assistant** to it.

So "Discover", "Research", and "ICP" are **not pages or tabs.** They are *intents the orchestrator detects from the user's words*, operating on whatever object is currently scoped:

| User says (while scoped to an offering) | Detected intent | Routed to | Mode |
|---|---|---|---|
| "who buys this?" / "build an ICP" | define-icp | Profiler | — |
| "what tells us they're ready now?" | define-signal | Profiler | — |
| "set up my company" | onboard | Profiler | — |
| "go find people like that" / "find 50 leads" | discover | Hunter | discovery |
| "research these 15 names" | research | Hunter | deep-dive |
| "why did lead 3 score low?" | explain | Scorer | — |

This is why there is no Discover/Research/ICP tab bar: the *scope* (the object) changes via the rail, and the *intent* (what to do with it) is parsed from language. One front door, one scope at a time, different worker behind the curtain.

## 10.2 The agentic architecture — one orchestrator, three long-running workers, tools

- **Orchestrator** — thin router. Holds the conversation, owns shared state, classifies intent, hands off, assembles replies. Does **no heavy work itself** so its context stays clean. Routing is cheap (~tens of ms) vs the seconds-to-minutes the workers take.
- **Three workers** — each a *long-running agent* with its **own system prompt, own skills, own tool category.** Workers never call each other; they hand back to the orchestrator, which decides the next hop. This keeps the topology debuggable and prevents context bleed.
- **Tools** — plain function calls, no autonomy. Grouped by worker. A tool reasons about nothing; the worker reasons.

**The "analyst pushback agent" is NOT an agent.** It is the `pushback` **skill** on the Profiler — a behavior its prompt always invokes during ICP/signal work. It enriches the client's *named* customers, compares them to what the user just claimed, and surfaces any contradiction before writing the object. Promoting it to its own agent would be over-engineering; it's a reflex the Profiler always runs.

## 10.3 Skills per worker (named, reusable behaviors)

Skills are modular instructions/tools a worker loads for a sub-task — like the SKILL.md pattern. Each worker owns a small set:

**Profiler skills**
- `onboard_company` — crawl site, propose org profile + first offering.
- `build_icp` — propose firmographics + persona + exclusions for the scoped offering.
- `pushback` — **the "analyst pushback":** enrich named customers, detect contradiction with user's claim, surface it. Always runs during `build_icp` and `define_signal`.
- `define_signal` — convert NL → concrete, sourced signal definition with weight; **grounding guard** refuses ungrounded signals, offers detectable proxy.
- `signal_dryrun` — Stage-1 validation: fire the new signal on customers vs control, report lift/separation.

**Hunter skills**
- `discover` — build candidate set from ICP (Mode A).
- `ingest_list` — parse/validate a user-given list (Mode B).
- `enrich_waterfall` — multi-source enrichment with fallback ordering.
- `match_signals` — evaluate each active signal definition → write evidence rows.
- `dedupe` — collapse duplicate accounts/contacts across sources.

**Scorer skills**
- `score_fit` — ICP match → fit_score.
- `score_timing` — recency-decayed weighted signal sum → timing_score.
- `confidence` — completeness + verification → confidence.
- `write_rationale` — write the "why this lead" paragraph.
- `rescore` — recompute scores over existing leads (no re-enrich) after a definition change.
- `explain` — answer "why did lead X score this way" from stored data.

## 10.4 Tool categories (grouped by worker)

| Worker | Tool category | Tools (V1) |
|---|---|---|---|
| Profiler | research/context | `web_research`, `site_crawl`, `customer_enrich` (for named customers) |
| Hunter | discovery + enrichment | `people_search`, `company_enrich`, `funding_lookup`, `hiring_signal`, `tech_stack`, `web_research` |
| Scorer | compute + render | scoring functions (in-process), `file_render` (CSV/HTML/MD), DB read/write (NO external) |
| Shared | delivery | `crm_push` |

Tools are deterministic capability; reasoning lives in the workers' prompts + skills.

## 10.5 Per-feature data flows (in words; see diagrams in chat)

**A. Define flow (onboard / ICP / signal) — Profiler.**
`user msg (scoped) → orchestrator classifies define-* → Profiler proposes structured object → pushback skill enriches named customers & surfaces any contradiction → loops the contradiction back into the proposal → user confirms/edits (in chat OR panel) → write versioned row + provenance link (message→object_mutation) → ICP/Signal panel re-renders the same object.` Chat and panel are two views of one row.

**B. Discover flow (Mode A) — Hunter + Scorer, background job.**
`"find 50 leads" → orchestrator writes lead_run, pushes job to queue, replies instantly with ETA (chat now free) → worker (Hunter) runs: discover candidates → enrich (waterfall) → signal-match (write evidence) → Scorer: score-fit × score-timing + confidence + rationale → file_write (csv/html/md) → files land in store + summary posts back to chat.` Progress streams to the UI bar throughout.

**C. Research flow (Mode B) — same pipeline, different candidate source.**
`user pastes names → orchestrator intent=research → Hunter ingest-list (skip discover) → enrich → signal-match → Scorer → files.` Converges with Mode A right after the candidate step; identical output object and workspace. Often near-real-time for small lists.

**D. Review + feedback flow.**
`SDR opens a file in the store → sees leads with fit/timing/evidence/confidence → marks dispositions (good/garbage/converted) → lead_feedback rows written → rolled up into per-signal precision → surfaced in Signal Studio → Profiler proactively suggests reweight/retire on low-precision signals → optional Scorer rescore (no re-enrich).` This is the loop that makes the product improve.

**E. Explain flow.**
`"why did lead 3 score low?" → orchestrator intent=explain → Scorer explain skill reads stored scores + evidence → natural-language answer in chat.` Chat is the explain surface; the data was already computed during the run.

---

## 10. The full data flow (consolidated flowchart)

```
                              USER (types plain English)
                                       │
                       ┌───────────────▼────────────────┐
                       │        ORCHESTRATOR             │
                       │  long-running · owns convo +    │
                       │  shared state · classify intent │
                       │  · route · relay summary        │
                       │  (no heavy work itself)         │
                       └───┬──────────┬──────────┬───────┘
              route        │          │          │        route
        ┌──────────────────┘          │          └──────────────────┐
        ▼                             ▼                             ▼
┌───────────────┐          ┌────────────────────┐         ┌──────────────┐
│   PROFILER    │          │      HUNTER        │         │    SCORER    │
│ define+pushbk │          │  the async JOB     │         │ fit×timing   │
│ skills:       │          │  skills: discover, │         │ skills:      │
│  onboard_co   │          │   enrich_waterfall,│         │  score_fit,  │
│  build_icp    │          │   match_signals,   │         │  score_timing│
│  define_signal│          │   progress_report  │         │  write_      │
│  pushback     │          │                    │         │  rationale,  │
│ tools: web_   │          │ tools: people_     │         │  render_files│
│  research,    │          │  search, company_  │         │ tools: file_ │
│  site_crawl,  │          │  enrich, funding_  │         │  render, DB  │
│  customer_    │          │  lookup, hiring_   │         │  (NO external│
│  enrich       │          │  signal, tech_stack│         │   = re-score │
└──────┬────────┘          └─────────┬──────────┘         │   safe)      │
       │ writes                      │ writes             └──────┬───────┘
       ▼                             ▼                           ▼ writes
   org, offering,              account, contact,            lead.fit/timing/
   icp, signal_definition      lead(shell),                 conf/fresh/rationale
       │                       signal_evidence                  + CSV/HTML/MD files
       └───────────────┬───────────┴──────────────┬─────────────┘
                       ▼                           ▼
              ┌─────────────────┐         ┌──────────────────┐
              │ POSTGRES (truth)│◄────────│ FILE STORE (views)│
              │ all rows survive│ rendered│ CSV · HTML · MD   │
              └────────┬────────┘  from   └────────┬─────────┘
                       │                           │ user opens HTML
                       │ 👍/👎 writes lead_feedback │ marks dispositions
                       ▼                           ▼
              recompute per-signal precision = good/(good+bad)
                       │
                       ▼
              low precision ──► Orchestrator: "retire this signal?"
                       │ user reweights
                       ▼
              SCORER re-runs over EXISTING leads (no re-enrich) ──► new file


  PER-FEATURE PATHS THROUGH THE ABOVE:
  ─────────────────────────────────────────────────────────────────────
  ONBOARD     : user → Orch → Profiler.onboard_company → org+offering
  DEFINE ICP  : user → Orch → Profiler.build_icp (+pushback) → icp(vN)
  DEFINE SIG  : user → Orch → Profiler.define_signal → dry-run → signal_def
  DISCOVERY   : user → Orch [queue job, reply now] → Hunter(discover→
                enrich→match) → Scorer(score→render) → files [BACKGROUND]
  DEEP-DIVE   : user pastes names → Orch → Hunter(skip discover, start
                enrich) → Scorer → files [often inline, near-real-time]
  FEEDBACK    : 👍/👎 in file → lead_feedback → precision → suggest retire
  RE-SCORE    : weight change → Scorer only (reads signal_evidence) → file
  EXPLAIN     : "why low?" → Orch → Scorer reads stored scores → chat reply
```

### The one rule the whole diagram encodes
**Tables are the truth; files are the views; chat is the control surface.** Profiler/Hunter/Scorer write *rows*; Scorer *renders* files from those rows; feedback and re-scoring operate on the rows (never the files). That separation is exactly what lets us drop the workspace-grid UI without losing the feedback loop, re-scoring, or cross-offering overlap. Discovery / deep-dive / research are **behaviors that flow through this graph**, not pages the user visits.

---

## 11. Tradeoff: artifacts-per-conversation vs unified leads dashboard

The current design delivers leads as **artifacts per run** — each discovery or deep-dive produces a set of files (CSV/HTML/MD) linked to that specific `lead_run`. The alternative is a **unified leads dashboard** — one workspace showing every lead across all runs, filterable, sortable, with global dedup.

**Why artifacts-per-run wins for V1:**

| Dimension | Artifacts-per-run (chosen) | Unified dashboard |
|---|---|---|
| **Context** | Each file is scoped to one run, one ICP, one goal. The SDR knows why they're looking at it. | Leads from different runs mix; the "why" is diluted. |
| **Cognitive load** | Open a file, review, dispose, move on. | Leads accumulate; every re-score or new run adds rows; an SDR never feels "done." |
| **Feedback clarity** | Dispositions feed back to the specific ICP/signal version that produced them. Signal precision is computed per-run and rolls up cleanly. | A lead's origin-run is a foreign key; aggregation must undo the mix. Doable but adds complexity. |
| **Simplicity** | Files are stateless views over a known set. No filtering/sorting UI to build. | Requires a full grid: filters, saved views, bulk actions, pagination — a workspace product, not a research-product feature. |

**The cost:** Cross-run dedup is manual (the SDR might see the same account in two files). Cross-offering overlap queries exist in the DB but are not surfaced in a single view.

**The escape hatch:** The DB rows exist and are normalized. If a later phase demands a unified dashboard, the data is ready — it's a new UI surface over the existing tables, no schema migration. We're not painting ourselves into a corner; we're deferring complexity until we have evidence a dashboard is what SDRs actually need.

For now: **files per run, with receipts.** The tradeoff is re-evaluated when cross-run dedup becomes a voiced pain point.