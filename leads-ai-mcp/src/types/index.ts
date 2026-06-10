export interface AdCreative {
  body?: string
  title?: string
  caption?: string
  cta?: string
  imageUrl?: string
  videoUrl?: string
}

export interface MetaAd {
  adId: string
  pageName: string
  pageId?: string
  pageUrl?: string
  pageProfileImageUrl?: string
  adStatus: 'Active' | 'Inactive' | 'Unknown'
  startDate?: string
  endDate?: string
  platforms: string[]
  /** Reliable count of delivery-platform icons on the card (names may be fewer). */
  platformCount: number
  landingDomains: string[]
  creative: AdCreative
  impressions?: string
  spend?: string
  libraryUrl: string
  keyword: string
  country: string
  scrapedAt: string
}

export interface ScrapeJob {
  keyword: string
  country: string
  adType: AdType
  activeStatus: ActiveStatus
  maxAds: number
}

export interface ScrapeResult {
  job: ScrapeJob
  ads: MetaAd[]
  totalFound: number
  durationMs: number
  error?: string
}

export interface BatchScrapeResult {
  results: ScrapeResult[]
  totalAds: number
  totalDurationMs: number
  keywords: string[]
  country: string
  errors: Array<{ keyword: string; error: string }>
}

/**
 * Normalised website-traffic metrics for Tool C (`get_website_analytics`).
 * Sourced from SimilarWeb (priority) with SemRush as fallback / gap-filler.
 * Every field is nullable — a provider may block, lack data, or change layout;
 * we never fabricate a number, we return null and say which source we used.
 */
export interface WebsiteMetrics {
  domain: string
  /** Which provider supplied the core traffic figure: 'similarweb' | 'semrush' | null. */
  primary_source: 'similarweb' | 'semrush' | null
  /** Providers that returned at least one usable field (for transparency). */
  sources_used: string[]
  global_rank: number | null
  country_rank: number | null
  category_rank: number | null
  /** Human-readable monthly visits as shown (e.g. "7.2M"). */
  monthly_visits: string | null
  bounce_rate: string | null
  pages_per_visit: number | null
  avg_visit_duration: string | null
  /** SemRush-only domain authority (0–100). */
  authority_score: number | null
  top_country: string | null
  // ── Firmographics (SimilarWeb bonus panel) ──
  company: string | null
  year_founded: string | null
  employees: string | null
  annual_revenue: string | null
  category: string | null
  error: string | null
}

/** Raw label→value strings pulled from a provider page before normalisation. */
export type RawMetrics = Record<string, string | null>

export type AdType = 'all' | 'political_and_issue_ads'
export type ActiveStatus = 'all' | 'active' | 'inactive'
export type ProgressCallback = (msg: string) => void

export interface ScrapeOptions {
  country?: string
  adType?: AdType
  activeStatus?: ActiveStatus
  maxAdsPerKeyword?: number
  concurrency?: number
  headless?: boolean
  timeoutMs?: number
  scrollDelayMs?: number
}
