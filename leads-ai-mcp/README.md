# meta-ads MCP

A Model Context Protocol server that scrapes the **public** Meta Ad Library
(no login, no Graph API) and enriches brands with public website traffic
analytics — the two signals a lead hunter needs: *"is this brand spending?"*
and *"how big are they?"*

## Tools

| Tool | Purpose |
|---|---|
| `search_ads_by_keyword` | Pass a **category keyword** OR a **brand name** — same tool, same result. Returns advertiser-level profiles: `active_ad_count`, `days_running`, `platforms`, `spend_level`, `landing_domains`, `sample_ad_captions`. |
| `get_website_analytics` | Pass ALL `landing_domains` from the search result in **one batch call**. Returns per domain: `monthly_visits`, `global_rank`, `country_rank`, `bounce_rate`, `pages_per_visit`, `avg_visit_duration`, `authority_score`, firmographics (`company`, `year_founded`, `employees`, `annual_revenue`, `category`). |

## Agent flow

```
1. search_ads_by_keyword("running shoes")
   → 10 advertisers, each with full Meta ad signals

2. get_website_analytics(["brand1.com", "brand2.com", ...])
   → traffic + firmographics for all domains in one parallel call
```

Two calls. Done.

## Spend signal

Meta publishes no dollar figures for commercial ads. `spend_level` is a proxy:

| Level | Criteria |
|---|---|
| `HEAVY` | 15+ active ads AND 30+ days running AND 2+ platforms |
| `LIGHT` | 1+ active ads, below HEAVY |
| `DARK` | 0 active ads (went quiet) |

## Setup

Requires Node 18+ and the Playwright Chromium browser:

```
npm install
npx playwright install chromium
```

## Register the server

### Claude Code
A `.mcp.json` is included — Claude Code auto-loads it. Or register manually:

```
claude mcp add meta-ads -- npx tsx src/mcp/server.ts
```

### Claude Desktop
Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "meta-ads": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts"],
      "cwd": "C:\\Users\\JyothiKumar\\Desktop\\work\\Jyothi-Projects\\leads-ai-mcp"
    }
  }
}
```

### claude.ai (remote via ngrok)

```bash
PUBLIC_URL=<LIVE_URL> npm start
# or for dev with hot reload:
PUBLIC_URL=<LIVE_URL> npm run dev
```

Add `<LIVE_URL>/mcp` as a custom connector in claude.ai → Settings → Connectors. No OAuth credentials needed — the server handles the handshake automatically.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | HTTP/MCP server on `:3000` with hot reload — use during dev |
| `npm start` | HTTP/MCP server on `:3000` — for ngrok / production |
| `npm run mcp` | stdio MCP — for Claude Code / Claude Desktop |

```bash
PORT=8080 npm start   # change port if needed
```

## File map

| File | Role |
|---|---|
| `src/mcp/server.ts` | stdio MCP server (Claude Code / Desktop) |
| `src/mcp/server-http.ts` | Streamable HTTP MCP server + passthrough OAuth (claude.ai) |
| `src/mcp/tools.ts` | Tool handlers + 24h TTL cache |
| `src/mcp/advertisers.ts` | ads → advertiser objects, `spend_level` |
| `src/mcp/cache.ts` | 24h TTL in-memory cache |
| `src/playwright/scrape.ts` | Meta Ad Library scrape orchestration |
| `src/playwright/extract.ts` | Card marking + per-ad field extraction |
| `src/playwright/analytics.ts` | SimilarWeb + SemRush parallel scraper |
| `src/playwright/browser.ts` | Browser/context setup + anti-detection |
| `src/utils/url.ts` | Meta Ad Library URL builder |
| `src/utils/aggregate.ts` | `parseAdDate` + CLI aggregation |
