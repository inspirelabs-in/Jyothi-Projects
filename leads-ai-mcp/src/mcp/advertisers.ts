import type { MetaAd } from '../types/index.js'
import { parseAdDate } from '../utils/aggregate.js'
import { buildPageViewUrl } from '../utils/url.js'

export type SpendLevel = 'HEAVY' | 'LIGHT' | 'DARK'
export type ActiveStatus = 'active' | 'all'

/** Advertiser object per the meta-ads MCP contract (§4 of the README). */
export interface BrandAdvertiser {
  page_name: string
  page_id: string | null
  landing_domains: string[]
  active_ad_count: number
  earliest_ad_start: string | null
  latest_ad_start: string | null
  days_running: number | null
  platforms: string[]
  /** Distinct delivery platforms used (reliable even when some names don't resolve). */
  platform_count: number
  is_active: boolean
  spend_level: SpendLevel
  sample_ad_captions: string[]
  ad_library_url: string | null
}

const SAMPLE_CAPTIONS = 3

const advertiserKey = (ad: MetaAd): string =>
  ad.pageId ? `id:${ad.pageId}` : `name:${ad.pageName.trim().toLowerCase()}`

/** Whole days between an ISO date and a reference instant (>= 0). */
const daysSince = (isoDate: string, reference: Date): number | null => {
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

/**
 * Bucket spend by volume × longevity × spread (README §5). Honest proxy — Meta
 * publishes no dollar figures for commercial ads, so this is the only signal.
 *
 *   HEAVY : >= 15 active ads AND >= 30 days running AND >= 2 platforms
 *   DARK  : not active now / 0 active ads (ran ads, none live)
 *   LIGHT : >= 1 active ad, below HEAVY
 */
export const computeSpendLevel = (input: {
  activeAdCount: number
  daysRunning: number | null
  platformCount: number
  isActive: boolean
}): SpendLevel => {
  if (!input.isActive || input.activeAdCount === 0) return 'DARK'
  if (
    input.activeAdCount >= 15 &&
    (input.daysRunning ?? 0) >= 30 &&
    input.platformCount >= 2
  ) {
    return 'HEAVY'
  }
  return 'LIGHT'
}

/**
 * Group a flat list of ads into advertiser-level records (the core contract:
 * never hand back the raw ad firehose). One object per page, counts computed.
 *
 * @param options.ads - All scraped ads (across keywords or one page view)
 * @param options.country - ISO-2 country (for the ad_library_url citation)
 * @param options.scrapedAt - ISO timestamp; the "now" for days_running
 * @param options.activeStatus - Echoed into the per-page ad_library_url
 * @returns Advertisers sorted by active_ad_count (most active first)
 */
export const groupIntoAdvertisers = (options: {
  ads: MetaAd[]
  country: string
  scrapedAt: string
  activeStatus: ActiveStatus
}): BrandAdvertiser[] => {
  const reference = new Date(options.scrapedAt)

  const groups = new Map<string, MetaAd[]>()
  for (const ad of options.ads) {
    const key = advertiserKey(ad)
    const bucket = groups.get(key)
    if (bucket) bucket.push(ad)
    else groups.set(key, [ad])
  }

  const advertisers: BrandAdvertiser[] = []
  for (const ads of groups.values()) {
    const pageId = ads.find((a) => a.pageId)?.pageId ?? null
    const pageName =
      ads.find((a) => a.pageName && a.pageName !== 'Unknown Page')?.pageName ??
      ads[0].pageName

    const platforms = [...new Set(ads.flatMap((a) => a.platforms))].sort()
    // Reliable platform breadth: the widest single ad's icon count, floored by
    // the number of distinct names we could resolve (never undercounts names).
    const platformCount = Math.max(
      0,
      ...ads.map((a) => a.platformCount ?? 0),
      platforms.length,
    )
    const landingDomains = [...new Set(ads.flatMap((a) => a.landingDomains))].sort()

    const activeAdCount = ads.filter((a) => a.adStatus === 'Active').length
    const isActive = activeAdCount > 0

    const startDates = ads
      .map((a) => parseAdDate(a.startDate))
      .filter((d): d is string => d !== null)
      .sort()
    const earliestAdStart = startDates[0] ?? null
    const latestAdStart = startDates[startDates.length - 1] ?? null
    const daysRunning = earliestAdStart ? daysSince(earliestAdStart, reference) : null

    const sampleAdCaptions = [
      ...new Set(
        ads
          .map((a) => a.creative.caption?.trim() || a.creative.body?.trim() || '')
          .filter((c) => c.length > 0),
      ),
    ].slice(0, SAMPLE_CAPTIONS)

    advertisers.push({
      page_name: pageName,
      page_id: pageId,
      landing_domains: landingDomains,
      active_ad_count: activeAdCount,
      earliest_ad_start: earliestAdStart,
      latest_ad_start: latestAdStart,
      days_running: daysRunning,
      platforms,
      platform_count: platformCount,
      is_active: isActive,
      spend_level: computeSpendLevel({
        activeAdCount,
        daysRunning,
        platformCount,
        isActive,
      }),
      sample_ad_captions: sampleAdCaptions,
      ad_library_url: pageId
        ? buildPageViewUrl({ pageId, country: options.country, activeStatus: options.activeStatus })
        : null,
    })
  }

  advertisers.sort((a, b) => b.active_ad_count - a.active_ad_count)
  return advertisers
}
