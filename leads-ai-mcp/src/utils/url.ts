import type { ScrapeJob } from '../types/index.js'

/**
 * Build the Meta Ad Library keyword-search URL for a given job.
 *
 * @param options.job - The scrape job containing keyword, country, filters
 * @param options.mediaType - all | image | video (default all)
 * @returns Fully qualified Facebook Ads Library URL
 */
const buildMetaAdUrl = (options: {
  job: ScrapeJob
  mediaType?: 'all' | 'image' | 'video'
}): string => {
  const params = new URLSearchParams({
    active_status: options.job.activeStatus,
    ad_type: options.job.adType,
    country: options.job.country,
    q: options.job.keyword,
    search_type: 'keyword_unordered',
    media_type: options.mediaType ?? 'all',
  })

  return `https://www.facebook.com/ads/library/?${params.toString()}`
}

/**
 * Build the Meta Ad Library page-view URL for a known advertiser page id.
 * This shows ALL of a page's ads (the deep-dive view for Tool B), independent
 * of any keyword.
 *
 * @param options.pageId - The advertiser's numeric page id
 * @param options.country - ISO-2 country
 * @param options.activeStatus - active | all | inactive (default active)
 * @returns Fully qualified Facebook Ads Library page URL
 */
export const buildPageViewUrl = (options: {
  pageId: string
  country: string
  activeStatus?: 'active' | 'all' | 'inactive'
}): string => {
  const params = new URLSearchParams({
    active_status: options.activeStatus ?? 'active',
    ad_type: 'all',
    country: options.country,
    view_all_page_id: options.pageId,
    search_type: 'page',
    media_type: 'all',
  })

  return `https://www.facebook.com/ads/library/?${params.toString()}`
}

export default buildMetaAdUrl
