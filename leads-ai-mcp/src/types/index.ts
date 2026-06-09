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
