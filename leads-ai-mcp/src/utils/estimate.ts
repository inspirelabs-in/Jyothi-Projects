import type { ScrapeOptions } from '../types/index.js'

const DEFAULTS: Required<ScrapeOptions> = {
  country: 'IN',
  adType: 'all',
  activeStatus: 'all',
  maxAdsPerKeyword: 50,
  concurrency: 3,
  headless: true,
  timeoutMs: 45000,
  scrollDelayMs: 1500,
}

export interface EstimateResult {
  estimatedSeconds: number
  estimatedSecondsPerKeyword: number
  concurrency: number
  description: string
}

/**
 * Rough timing estimate before running a batch scrape.
 * Based on empirical ~15s per keyword + ~5s per additional 50 ads.
 *
 * @param options - {@link EstimateOptions}
 * @param options.keywords - List of keywords to estimate for
 * @param options.options - Partial scrape options (concurrency, maxAdsPerKeyword)
 * @returns {@link EstimateResult} with human-readable description
 */
const estimateDuration = (options: {
  keywords: string[]
  options?: ScrapeOptions
}): EstimateResult => {
  const opts = { ...DEFAULTS, ...options.options }

  const scrollRounds = Math.ceil(opts.maxAdsPerKeyword / 50)
  const perKeyword = 15 + (scrollRounds - 1) * 5
  const batches = Math.ceil(options.keywords.length / opts.concurrency)
  const total = batches * perKeyword

  return {
    estimatedSeconds: total,
    estimatedSecondsPerKeyword: perKeyword,
    concurrency: opts.concurrency,
    description:
      `${options.keywords.length} keywords \u00d7 ~${perKeyword}s each, ` +
      `${opts.concurrency} in parallel \u2192 ~${total}s total (~${(total / 60).toFixed(1)} min)`,
  }
}

export default estimateDuration
