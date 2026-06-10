import buildMetaAdUrl from '../utils/url.js'
import { scrapeSingle } from '../playwright/scrape.js'
import { scrapeWebsiteAnalytics } from '../playwright/analytics.js'
import {
  groupIntoAdvertisers,
  type BrandAdvertiser,
  type ActiveStatus,
} from './advertisers.js'
import { TtlCache } from './cache.js'
import type { ScrapeResult, WebsiteMetrics } from '../types/index.js'

const SOURCE = 'meta_ad_library_public'

// Scrape cap: fetch enough raw ad cards to surface many distinct brands.
// limit * 3 ensures a brand running 20 ads doesn't crowd out the rest.
const KEYWORD_SCRAPE_CAP = (limit: number) => clampInt(limit * 3, 60, 150)

type ProgressFn = (msg: string) => void

const keywordCache = new TtlCache<{ scrapedAt: string; advertisers: BrandAdvertiser[] }>()
const analyticsCache = new TtlCache<WebsiteMetrics>()

/** Max domains accepted in one get_website_analytics call (abuse guard). */
const MAX_ANALYTICS_DOMAINS = 25

const clampInt = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, Math.trunc(Number.isFinite(n) ? n : lo)))

const normaliseActiveStatus = (v: unknown): ActiveStatus => (v === 'all' ? 'all' : 'active')

const normaliseDomain = (d: string): string =>
  d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]

const isBlocked = (result: ScrapeResult): boolean => Boolean(result.error)

/* ─────────────────────── Tool A: search_ads_by_keyword ─────────────────── */

export interface SearchArgs {
  keyword?: string
  country?: string
  active_status?: string
  limit?: number
  media_type?: 'all' | 'image' | 'video'
}

export const searchAdsByKeyword = async (
  args: SearchArgs,
  onProgress?: ProgressFn,
): Promise<Record<string, unknown>> => {
  const keyword = (args.keyword ?? '').trim()
  const country = (args.country ?? 'IN').toUpperCase()
  const activeStatus = normaliseActiveStatus(args.active_status)
  const limit = clampInt(args.limit ?? 10, 1, 200)
  const mediaType = args.media_type ?? 'all'
  const query = { keyword, country, active_status: activeStatus }

  if (!keyword) {
    return { query, status: 'error', error: 'keyword is required', source: SOURCE }
  }

  const cacheKey = `kw:${keyword.toLowerCase()}:${country}:${activeStatus}:${mediaType}`
  const cached = keywordCache.get(cacheKey, Date.now())
  if (cached) {
    return {
      query,
      advertiser_count: Math.min(cached.advertisers.length, limit),
      advertisers: cached.advertisers.slice(0, limit),
      scraped_at: cached.scrapedAt,
      source: SOURCE,
      cached: true,
    }
  }

  const url = buildMetaAdUrl({
    job: { keyword, country, adType: 'all', activeStatus, maxAds: KEYWORD_SCRAPE_CAP(limit) },
    mediaType,
  })

  const result = await scrapeSingle({
    url,
    keyword,
    country,
    maxAds: KEYWORD_SCRAPE_CAP(limit),
    activeStatus,
    onProgress,
  })

  const scrapedAt = new Date().toISOString()

  if (isBlocked(result)) {
    return {
      query,
      status: 'rate_limited',
      advertiser_count: 0,
      advertisers: [],
      scraped_at: scrapedAt,
      source: SOURCE,
      note: result.error,
    }
  }

  const advertisers = groupIntoAdvertisers({ ads: result.ads, country, scrapedAt, activeStatus })
  keywordCache.set(cacheKey, { scrapedAt, advertisers }, Date.now())

  return {
    query,
    advertiser_count: Math.min(advertisers.length, limit),
    advertisers: advertisers.slice(0, limit),
    scraped_at: scrapedAt,
    source: SOURCE,
  }
}

/* ─────────────────────── Tool B: get_website_analytics ─────────────────────
 * Enrich a batch of domains (the landing_domains from Tool A) with public
 * traffic analytics. SimilarWeb is the priority source; SemRush fills gaps
 * and supplies authority_score. Both run in parallel under the hood.
 * Always pass ALL domains in ONE call — never loop domain by domain. */

export interface AnalyzeArgs {
  domains?: string[]
}

export const getWebsiteAnalytics = async (
  args: AnalyzeArgs,
  onProgress?: ProgressFn,
): Promise<Record<string, unknown>> => {
  const requested = Array.from(
    new Set((args.domains ?? []).map(normaliseDomain).filter(Boolean)),
  )

  if (requested.length === 0) {
    return { status: 'error', error: 'domains (non-empty array) is required', source: 'website_analytics' }
  }

  const capped = requested.slice(0, MAX_ANALYTICS_DOMAINS)
  const dropped = requested.length - capped.length

  // Serve cache hits immediately; only scrape misses.
  const now = Date.now()
  const cachedResults: WebsiteMetrics[] = []
  const toScrape: string[] = []
  for (const d of capped) {
    const hit = analyticsCache.get(`site:${d}`, now)
    if (hit) cachedResults.push(hit)
    else toScrape.push(d)
  }

  const fresh = toScrape.length ? await scrapeWebsiteAnalytics(toScrape, onProgress) : []
  for (const m of fresh) analyticsCache.set(`site:${m.domain}`, m, Date.now())

  const byDomain = new Map<string, WebsiteMetrics>()
  for (const m of [...cachedResults, ...fresh]) byDomain.set(m.domain, m)

  return {
    requested_count: requested.length,
    result_count: capped.length,
    ...(dropped > 0 ? { dropped, note: `capped at ${MAX_ANALYTICS_DOMAINS} domains` } : {}),
    results: capped.map((d) => byDomain.get(d)).filter(Boolean),
    scraped_at: new Date().toISOString(),
    source: 'website_analytics_public (similarweb priority, semrush fallback)',
  }
}
