import type { Browser, BrowserContext, Page } from 'playwright'
import pLimit from 'p-limit'
import type {
  ScrapeJob,
  ScrapeResult,
  BatchScrapeResult,
  ScrapeOptions,
  ProgressCallback,
} from '../types/index.js'
import { COUNTRY, DEFAULTS, BLOCKED_RESOURCE_TYPES } from '../constants/index.js'
import { createBrowser, createContext } from './browser.js'
import buildMetaAdUrl from '../utils/url.js'
import {
  dismissCookie,
  findAndMarkAdCards,
  waitForHydration,
  expandAdDetails,
  scrollAndCollect,
  extractAdCards,
} from './extract.js'

const BASE_OPTS: Required<ScrapeOptions> = {
  country: COUNTRY,
  adType: 'all',
  activeStatus: 'all',
  maxAdsPerKeyword: DEFAULTS.maxAdsPerKeyword,
  concurrency: DEFAULTS.concurrency,
  headless: DEFAULTS.headless,
  timeoutMs: DEFAULTS.timeoutMs,
  scrollDelayMs: DEFAULTS.scrollDelayMs,
}

const batchScrape = async (options: {
  keywords: string[]
  options?: ScrapeOptions
  onProgress?: ProgressCallback
}): Promise<BatchScrapeResult> => {
  const opts = { ...BASE_OPTS, ...options.options }
  const batchStart = Date.now()

  if (options.keywords.length === 0) {
    return {
      results: [],
      totalAds: 0,
      totalDurationMs: 0,
      keywords: [],
      country: opts.country,
      errors: [],
    }
  }

  options.onProgress?.(
    `Starting batch: ${options.keywords.length} keywords, concurrency=${opts.concurrency}, country=${opts.country}`,
  )

  const browser: Browser = await createBrowser({ headless: opts.headless })
  const limit = pLimit(opts.concurrency)

  const jobs: ScrapeJob[] = options.keywords.map((keyword) => ({
    keyword: keyword.trim(),
    country: opts.country,
    adType: opts.adType,
    activeStatus: opts.activeStatus,
    maxAds: opts.maxAdsPerKeyword,
  }))

  const resultPromises = jobs.map((job) =>
    limit(async () => {
      const context = await createContext({ browser })
      try {
        return await scrapeOneKeyword({
          context,
          job,
          timeoutMs: opts.timeoutMs,
          scrollDelayMs: opts.scrollDelayMs,
          onProgress: options.onProgress,
        })
      } finally {
        await context.close().catch(() => {})
      }
    }),
  )

  const results = await Promise.all(resultPromises)
  await browser.close()

  const errors = results
    .filter((r) => r.error)
    .map((r) => ({ keyword: r.job.keyword, error: r.error! }))

  const totalAds = results.reduce((sum, r) => sum + r.ads.length, 0)

  options.onProgress?.(
    `Batch complete: ${totalAds} ads across ${options.keywords.length} keywords in ${((Date.now() - batchStart) / 1000).toFixed(1)}s`,
  )

  return {
    results,
    totalAds,
    totalDurationMs: Date.now() - batchStart,
    keywords: options.keywords,
    country: opts.country,
    errors,
  }
}

const setupPage = async (page: Page): Promise<void> => {
  await page.route('**/*', (route) => {
    if ((BLOCKED_RESOURCE_TYPES as readonly string[]).includes(route.request().resourceType())) {
      route.abort()
    } else {
      route.continue()
    }
  })
}

const scrapeOneKeyword = async (options: {
  context: BrowserContext
  job: ScrapeJob
  timeoutMs: number
  scrollDelayMs: number
  onProgress?: ProgressCallback
}): Promise<ScrapeResult> => {
  const startTime = Date.now()
  const page: Page = await options.context.newPage()
  await setupPage(page)

  const url = buildMetaAdUrl({ job: options.job })
  options.onProgress?.(`[${options.job.keyword}] Navigating...`)

  try {
    // domcontentloaded fires once HTML is parsed; networkidle then lets
    // React mount and make its API calls before we probe the DOM.
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: options.timeoutMs })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    await dismissCookie({ page })

    // Guard: check we haven't been bounced to a login page
    const currentUrl = page.url()
    if (!currentUrl.includes('ads/library')) {
      await page.close()
      return {
        job: options.job,
        ads: [],
        totalFound: 0,
        durationMs: Date.now() - startTime,
        error: `Redirected to ${currentUrl}`,
      }
    }

    // Wait for actual ad content — "Library ID" appears in every ad card.
    // The predicate must be null-safe: document.body is transiently null
    // during any SPA navigation Facebook triggers after initial load.
    options.onProgress?.(`[${options.job.keyword}] Waiting for ads to render...`)
    try {
      await page.waitForFunction(
        () => !!document.body && document.body.innerText.includes('Library ID'),
        { timeout: 25_000 },
      )
    } catch {
      // Timed out — distinguish no-results from a broken load.
      // Use optional chaining + .catch() so a mid-navigation evaluate
      // doesn't throw and escape this catch block.
      const noResults = await page.evaluate(
        () => {
          const text = document.body?.innerText ?? ''
          return (
            text.includes('No results found') ||
            text.includes('No ads match') ||
            text.includes('No ad')
          )
        },
      ).catch(() => false)

      if (noResults) {
        options.onProgress?.(`[${options.job.keyword}] No results found`)
        await page.close()
        return { job: options.job, ads: [], totalFound: 0, durationMs: Date.now() - startTime }
      }

      options.onProgress?.(`[${options.job.keyword}] Ad content did not load (login required?)`)
      await page.close()
      return {
        job: options.job,
        ads: [],
        totalFound: 0,
        durationMs: Date.now() - startTime,
        error: 'Ad content did not load — page may require login',
      }
    }

    // Mark initial visible cards
    const initialCards = await findAndMarkAdCards({ page })
    options.onProgress?.(`[${options.job.keyword}] ${initialCards} initial cards found`)

    if (initialCards === 0) {
      await page.close()
      return { job: options.job, ads: [], totalFound: 0, durationMs: Date.now() - startTime }
    }

    // Wait for card content to hydrate (>50 chars of text per card)
    await waitForHydration({ page, timeout: 10_000 })

    // Scroll and load more, re-marking after each scroll
    options.onProgress?.(`[${options.job.keyword}] Scrolling and collecting...`)
    const totalCards = await scrollAndCollect({
      page,
      maxAds: options.job.maxAds,
      scrollDelayMs: options.scrollDelayMs,
      onProgress: (count) =>
        options.onProgress?.(`[${options.job.keyword}] ${count} ads loaded...`),
      onScroll: async () => { await findAndMarkAdCards({ page }) },
    })

    if (totalCards === 0) {
      await page.close()
      return { job: options.job, ads: [], totalFound: 0, durationMs: Date.now() - startTime }
    }

    // Expand "See ad details" on all cards, then re-mark in case DOM shifted
    options.onProgress?.(`[${options.job.keyword}] Expanding ad details...`)
    await expandAdDetails({ page })
    await findAndMarkAdCards({ page })

    // Extract all cards in one evaluate pass
    const extractCount = Math.min(totalCards, options.job.maxAds)
    options.onProgress?.(`[${options.job.keyword}] Extracting ${extractCount} ads...`)

    const ads = await extractAdCards({
      page,
      job: options.job,
      count: extractCount,
      pageUrl: url,
    })

    await page.close()
    options.onProgress?.(`[${options.job.keyword}] Done — ${ads.length} ads extracted`)

    return { job: options.job, ads, totalFound: totalCards, durationMs: Date.now() - startTime }
  } catch (err) {
    await page.close().catch(() => {})
    const errorMsg = err instanceof Error ? err.message : String(err)
    options.onProgress?.(`[${options.job.keyword}] ERROR: ${errorMsg}`)
    return {
      job: options.job,
      ads: [],
      totalFound: 0,
      durationMs: Date.now() - startTime,
      error: errorMsg,
    }
  }
}

export default batchScrape
