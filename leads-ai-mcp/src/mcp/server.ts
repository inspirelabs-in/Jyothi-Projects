import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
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

const log = (msg: string): void => console.error(`[meta-ads] ${msg}`)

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

const server = new Server(
  { name: 'meta-ads', version: '1.0.0' },
  { capabilities: { tools: {} } },
)

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))

server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
  const { name, arguments: rawArgs } = request.params
  const args = (rawArgs ?? {}) as Record<string, unknown>

  try {
    if (name === 'search_ads_by_keyword') {
      log(`search_ads_by_keyword: ${JSON.stringify(args)}`)
      return asText(await searchAdsByKeyword(args as SearchArgs, log))
    }

    if (name === 'get_website_analytics') {
      log(`get_website_analytics: ${JSON.stringify(args)}`)
      return asText(await getWebsiteAnalytics(args as AnalyzeArgs, log))
    }

    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log(`ERROR in ${name}: ${message}`)
    return {
      content: [{ type: 'text', text: JSON.stringify({ status: 'error', error: message }, null, 2) }],
      isError: true,
    }
  }
})

const main = async (): Promise<void> => {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  log('server ready (stdio)')
}

main().catch((err) => {
  console.error('[meta-ads] fatal:', err)
  process.exit(1)
})
