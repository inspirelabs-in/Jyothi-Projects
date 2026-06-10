import type { ScrapeResult, MetaAd } from '../types/index.js'

/** One advertiser (Facebook page) with its ads rolled up. */
export interface Advertiser {
  pageName: string
  pageId: string | null
  pageUrl: string | null
  landingDomains: string[]
  activeAdCount: number
  earliestAdStart: string | null
  daysRunning: number | null
  platforms: string[]
  adStatus: 'Active' | 'Inactive' | 'Unknown'
  instagram: null
  matchedKeywords: string[]
  libraryUrl: string | null
  sampleAdIds: string[]
}

export interface PerKeywordSummary {
  keyword: string
  totalInLibrary: number
  advertisersFound: number
}

export interface AggregatedOutput {
  scrapedAt: string
  country: string
  keywords: string[]
  advertiserCount: number
  advertisers: Advertiser[]
  perKeyword: PerKeywordSummary[]
  summary: {
    totalKeywords: number
    successful: number
    failed: number
    advertiserCount: number
    durationSeconds: number
    errors: Array<{ keyword: string; error: string }>
  }
}

const SAMPLE_AD_IDS = 10

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

/**
 * Normalise a Meta-rendered date string to ISO `YYYY-MM-DD`.
 * Handles "13 May 2026" (India locale) and "May 13, 2026".
 * Returns null if unparseable.
 */
export const parseAdDate = (raw?: string): string | null => {
  if (!raw) return null
  const s = raw.trim().replace(/,/g, '')

  // "13 May 2026"
  let m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/)
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()]
    if (mon) return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`
  }

  // "May 13 2026"
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2})\s+(\d{4})$/)
  if (m) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()]
    if (mon) return `${m[3]}-${mon}-${m[2].padStart(2, '0')}`
  }

  return null
}

/** Whole days between an ISO date and a reference instant (>= 0). */
const daysBetween = (isoDate: string, reference: Date): number | null => {
  const [y, mo, d] = isoDate.split('-').map(Number)
  if (!y || !mo || !d) return null
  const startUtc = Date.UTC(y, mo - 1, d)
  const refUtc = Date.UTC(
    reference.getUTCFullYear(),
    reference.getUTCMonth(),
    reference.getUTCDate(),
  )
  return Math.max(0, Math.floor((refUtc - startUtc) / 86_400_000))
}

/** Stable grouping key: pageId when present, else the lower-cased page name. */
const advertiserKey = (ad: MetaAd): string =>
  ad.pageId ? `id:${ad.pageId}` : `name:${ad.pageName.trim().toLowerCase()}`

const buildAdvertiserLibraryUrl = (
  pageId: string | null,
  country: string,
): string | null =>
  pageId
    ? `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&view_all_page_id=${pageId}&search_type=page`
    : null

/**
 * Roll per-keyword scrape results up into per-advertiser records matching the
 * target output shape. Ads are grouped by advertiser across all keywords.
 */
const aggregateAdvertisers = (options: {
  results: ScrapeResult[]
  country: string
  scrapedAt: string
  durationSeconds: number
}): AggregatedOutput => {
  const { results, country, scrapedAt, durationSeconds } = options
  const reference = new Date(scrapedAt)

  // ── Group ads by advertiser (first occurrence wins for display fields) ──
  const groups = new Map<string, MetaAd[]>()
  for (const result of results) {
    for (const ad of result.ads) {
      const key = advertiserKey(ad)
      const bucket = groups.get(key)
      if (bucket) bucket.push(ad)
      else groups.set(key, [ad])
    }
  }

  const advertisers: Advertiser[] = []
  for (const ads of groups.values()) {
    const pageId = ads.find((a) => a.pageId)?.pageId ?? null
    const pageName = ads.find((a) => a.pageName && a.pageName !== 'Unknown Page')?.pageName
      ?? ads[0].pageName

    const platforms = [...new Set(ads.flatMap((a) => a.platforms))].sort()
    const landingDomains = [...new Set(ads.flatMap((a) => a.landingDomains))].sort()
    const matchedKeywords = [...new Set(ads.map((a) => a.keyword))].sort()

    const activeAdCount = ads.filter((a) => a.adStatus === 'Active').length
    const adStatus: Advertiser['adStatus'] =
      activeAdCount > 0
        ? 'Active'
        : ads.some((a) => a.adStatus === 'Inactive')
          ? 'Inactive'
          : 'Unknown'

    const startDates = ads
      .map((a) => parseAdDate(a.startDate))
      .filter((d): d is string => d !== null)
      .sort()
    const earliestAdStart = startDates[0] ?? null
    const daysRunning = earliestAdStart ? daysBetween(earliestAdStart, reference) : null

    const pageUrl = pageId
      ? `https://www.facebook.com/${pageId}/`
      : ads.find((a) => a.pageUrl)?.pageUrl ?? null

    advertisers.push({
      pageName,
      pageId,
      pageUrl,
      landingDomains,
      activeAdCount,
      earliestAdStart,
      daysRunning,
      platforms,
      adStatus,
      instagram: null,
      matchedKeywords,
      libraryUrl: buildAdvertiserLibraryUrl(pageId, country),
      sampleAdIds: ads.map((a) => a.adId).slice(0, SAMPLE_AD_IDS),
    })
  }

  // Most active advertisers first
  advertisers.sort((a, b) => b.activeAdCount - a.activeAdCount)

  // ── Per-keyword rollup (advertisers found *for that keyword*) ───────────
  const perKeyword: PerKeywordSummary[] = results.map((r) => ({
    keyword: r.job.keyword,
    totalInLibrary: r.totalFound,
    advertisersFound: new Set(r.ads.map(advertiserKey)).size,
  }))

  const errors = results
    .filter((r) => r.error)
    .map((r) => ({ keyword: r.job.keyword, error: r.error! }))

  return {
    scrapedAt,
    country,
    keywords: results.map((r) => r.job.keyword),
    advertiserCount: advertisers.length,
    advertisers,
    perKeyword,
    summary: {
      totalKeywords: results.length,
      successful: results.filter((r) => !r.error).length,
      failed: errors.length,
      advertiserCount: advertisers.length,
      durationSeconds,
      errors,
    },
  }
}

export default aggregateAdvertisers
