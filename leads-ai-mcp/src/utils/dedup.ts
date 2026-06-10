import type { ScrapeResult, MetaAd } from '../types/index.js'

export interface DedupResult {
  ads: MetaAd[]
  uniqueCount: number
  removedCount: number
}

/**
 * Deduplicate ads across keyword results by adId.
 * The same ad often appears for multiple related keywords.
 *
 * @param options - {@link DedupOptions}
 * @param options.results - Array of per-keyword scrape results
 * @returns {@link DedupResult} with unique ads and counts
 */
const deduplicateAds = (options: { results: ScrapeResult[] }): DedupResult => {
  const seen = new Set<string>()
  const ads: MetaAd[] = []

  for (const result of options.results) {
    for (const ad of result.ads) {
      if (!seen.has(ad.adId)) {
        seen.add(ad.adId)
        ads.push(ad)
      }
    }
  }

  const total = options.results.reduce((s, r) => s + r.ads.length, 0)

  return { ads, uniqueCount: ads.length, removedCount: total - ads.length }
}

export default deduplicateAds
