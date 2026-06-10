# meta-ads MCP — Status

_Last updated: 2026-06-10_

2 tools. Scrapes Meta Ad Library (no login) + public traffic analytics.
Agent flow: **search → enrich**. Two calls, done.

---

## ✅ Done

### Tool 1 — `search_ads_by_keyword`
- [x] Keyword OR brand name — same tool, same result
- [x] Returns complete advertiser profiles: `active_ad_count`, `days_running`,
  `platforms`, `platform_count`, `spend_level`, `landing_domains`, `sample_ad_captions`
- [x] `spend_level` bucketing: HEAVY (15+ ads, 30+ days, 2+ platforms) / LIGHT / DARK
- [x] `platforms` — verified mask-position-Y → name lookup (Facebook/Instagram/
  Audience Network/Messenger/Threads), icon count always reliable
- [x] Video-error junk blacklisted from captions
- [x] 24h TTL cache by `(keyword, country, active_status, media_type)`
- [x] `rate_limited` status on block/login-wall, honest `active_ad_count: 0`
- [x] Default `limit` = 10 (was 50), description tells model "keep 5–15"

### Tool 2 — `get_website_analytics`
- [x] Batch domain enrichment — accepts `domains[]` (≤25), one call
- [x] Returns: `monthly_visits`, `global_rank`, `country_rank`, `bounce_rate`,
  `pages_per_visit`, `avg_visit_duration`, `authority_score`, `top_country`,
  `company`, `year_founded`, `employees`, `annual_revenue`, `category`
- [x] 2 parallel browsers: SimilarWeb (priority) + SemRush (fallback)
- [x] Field-level merge — SimilarWeb wins each field; SemRush fills gaps +
  sole source of `authority_score`; `primary_source` records who supplied headline
- [x] Line-after-label extraction (no CSS selectors — verified from live DOM dumps)
- [x] `company` anchored off `Year Founded` to avoid nav-menu collision
- [x] Per-domain 24h cache
- [x] **Live-proven**: boat-lifestyle.com (7.2M, rank 6990, auth 66, boAt Lifestyle),
  gonoise.com (4.9M, rank 11383, auth 59) in ~22s

### MCP servers
- [x] `server.ts` — stdio (Claude Code / Desktop). Smoke-tested.
- [x] `server-http.ts` — Streamable HTTP + passthrough OAuth (claude.ai via ngrok)
- [x] `.mcp.json` — Claude Code auto-loads the server
- [x] Tool descriptions explicitly say: *"do NOT call again per brand"* and
  *"pass ALL domains in ONE call"* to prevent agent loops

### Removed
- [x] **Tool B `get_brand_ad_activity` deleted** — was identical to Tool A
  (same scraper, same aggregation, same output). `search_ads_by_keyword("brand name")`
  returns the same result. Removed all dead code: `getBrandAdActivity`,
  `resolvePageId`, `emptyAdvertiser`, `pageCache`, `buildPageViewUrl`.

---

## ⚠️ Known limitations

- **`page_id` null for vanity-URL pages** — numeric id not in card DOM for
  handles like `facebook.com/klubfox`. `ad_library_url` also null for those.
- **`landing_domains` empty for video-only ads** — some ads carry no outbound
  link; logic is correct, data simply isn't there.
- **Persistent cache** — in-memory only, lost on server restart.
- **`media_type` filter** — passed through to URL, not verified live.

---

## 📋 Not started

- [ ] Instagram enrichment (`username` / `followers` / `verified`) — needs
  separate `instagram.com` visit, rate-limited. Deferred as opt-in flag.
- [ ] Headed fallback for FB detection — headless works in testing but may
  vary in production.

---

## Run

```bash
npm run dev        # HTTP MCP on :3000 with hot reload (for ngrok / claude.ai)
npm start          # HTTP MCP on :3000 (production)
npm run mcp        # stdio MCP (Claude Code / Desktop)
```
