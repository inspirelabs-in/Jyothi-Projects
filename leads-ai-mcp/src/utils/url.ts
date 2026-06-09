import type { ScrapeJob } from '../types/index.js'

/**
 * Build the Meta Ad Library search URL for a given job.
 *
 * @param options - {@link BuildUrlOptions}
 * @param options.job - The scrape job containing keyword, country, filters
 * @returns Fully qualified Facebook Ads Library URL
 */
const buildMetaAdUrl = (options: { job: ScrapeJob }): string => {
  const params = new URLSearchParams({
    active_status: options.job.activeStatus,
    ad_type: options.job.adType,
    country: options.job.country,
    q: options.job.keyword,
    search_type: 'keyword_unordered',
    media_type: 'all',
  })

  return `https://www.facebook.com/ads/library/?${params.toString()}`
}

export default buildMetaAdUrl
