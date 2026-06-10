import express from 'express'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js'
import {
  searchAdsByKeyword,
  getWebsiteAnalytics,
  type SearchArgs,
  type AnalyzeArgs,
} from './tools.js'

const PORT = Number(process.env.PORT ?? 3000)
const log = (msg: string) => console.log(`[meta-ads] ${msg}`)

const TOOLS = [
  {
    name: 'search_ads_by_keyword',
    description:
      'Search Meta Ad Library by keyword OR brand name — both work the same way. ' +
      'Returns complete advertiser-level profiles (NOT raw ads): active_ad_count, days_running, ' +
      'platforms, spend_level (HEAVY/LIGHT/DARK), landing_domains, sample_ad_captions. ' +
      'This result is already the full Meta ad signal — do NOT call this again per brand. ' +
      'Pass the landing_domains from this result to get_website_analytics to enrich with traffic data.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: 'Category keyword ("running shoes") OR a brand name ("boAt") — same tool, same result.',
        },
        country: { type: 'string', description: 'ISO-2 country code. Default IN.', default: 'IN' },
        active_status: {
          type: 'string',
          enum: ['active', 'all'],
          description: 'active = currently spending (default). all = include stopped ads.',
          default: 'active',
        },
        limit: {
          type: 'integer',
          description: 'Max advertisers to return. Keep 5–15. You will enrich these with get_website_analytics so only request what you will actually use.',
          default: 10,
        },
        media_type: { type: 'string', enum: ['all', 'image', 'video'], default: 'all' },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'get_website_analytics',
    description:
      'Enrich domains with public website traffic analytics — the demand/scale axis. ' +
      'Pass ALL landing_domains from search_ads_by_keyword in ONE call (never loop domain by domain — ' +
      'this tool already handles batches internally in parallel). ' +
      'Returns per domain: monthly_visits, global_rank, country_rank, bounce_rate, ' +
      'pages_per_visit, avg_visit_duration, authority_score, top_country, ' +
      'and firmographics (company, year_founded, employees, annual_revenue, category). ' +
      'SimilarWeb is primary source; SemRush fills gaps automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        domains: {
          type: 'array',
          items: { type: 'string' },
          description: 'ALL domains to analyse in one call, e.g. ["boat-lifestyle.com", "gonoise.com"]. Max 25. Collect all domains first, then make ONE call.',
        },
      },
      required: ['domains'],
    },
  },
] as const

const asText = (payload: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
})

function makeServer(): Server {
  const server = new Server(
    { name: 'meta-ads', version: '1.0.0' },
    { capabilities: { tools: {} } },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))

  server.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    const { name, arguments: rawArgs } = req.params
    const args = (rawArgs ?? {}) as Record<string, unknown>
    try {
      if (name === 'search_ads_by_keyword')
        return asText(await searchAdsByKeyword(args as SearchArgs, log))
      if (name === 'get_website_analytics')
        return asText(await getWebsiteAnalytics(args as AnalyzeArgs, log))
      return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { content: [{ type: 'text', text: JSON.stringify({ status: 'error', error: msg }) }], isError: true }
    }
  })

  return server
}

const app = express()
app.use(express.json())

// ── Passthrough OAuth (claude.ai requires OAuth handshake) ───────────────────
app.get('/.well-known/oauth-authorization-server', (_req, res) => {
  const base = process.env.PUBLIC_URL ?? `http://localhost:${PORT}`
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
  })
})

app.get('/oauth/authorize', (req, res) => {
  const { redirect_uri, state } = req.query as Record<string, string>
  res.redirect(`${redirect_uri}?code=meta-ads-noop${state ? `&state=${state}` : ''}`)
})

app.post('/oauth/token', (_req, res) => {
  res.json({ access_token: 'meta-ads-noop-token', token_type: 'bearer', expires_in: 86400 })
})
// ─────────────────────────────────────────────────────────────────────────────

// Single endpoint — stateless, one server+transport per request
app.post('/mcp', async (req, res) => {
  log(`POST /mcp`)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  const server = makeServer()
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
})

app.get('/health', (_req, res) => res.json({ status: 'ok', server: 'meta-ads', tools: 2 }))

app.listen(PORT, () => {
  log(`MCP server listening → http://localhost:${PORT}/mcp`)
})
