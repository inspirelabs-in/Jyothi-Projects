import { writeFileSync, mkdirSync, statSync } from 'fs'
import { resolve, dirname, extname } from 'path'
import batchScrape from './playwright/scrape.js'
import estimateDuration from './utils/estimate.js'
import aggregateAdvertisers from './utils/aggregate.js'
import { CATEGORIES, DEFAULTS } from './constants/index.js'
import type { ScrapeOptions } from './types/index.js'

const timestamp = (): string => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

const resolveOutputPath = (output?: string): string => {
  if (!output) return resolve(DEFAULTS.outputDir, `meta-ads_${timestamp()}.json`)

  const resolved = resolve(output)

  try {
    if (statSync(resolved).isDirectory()) {
      return resolve(resolved, `meta-ads_${timestamp()}.json`)
    }
  } catch {
    // path doesn't exist yet
  }

  if (extname(resolved)) return resolved

  return resolve(resolved, `meta-ads_${timestamp()}.json`)
}

const parseCliArgs = (): {
  keywords: string[]
  usedCategories: string[]
  headless: boolean
  maxAds: number
  concurrency: number
  output?: string
  estimateOnly: boolean
} => {
  const argv = process.argv.slice(2)

  // support both --flag value and --flag=value
  const get = (flag: string): string | undefined => {
    const eqIdx = argv.findIndex((a) => a.startsWith(`${flag}=`))
    if (eqIdx !== -1) return argv[eqIdx].slice(flag.length + 1)

    const idx = argv.indexOf(flag)
    return idx !== -1 ? argv[idx + 1] : undefined
  }
  const has = (flag: string) =>
    argv.includes(flag) || argv.some((a) => a.startsWith(`${flag}=`))

  const headless = !has('--headed')
  const perRun = parseInt(get('--per-run') ?? String(DEFAULTS.perRun), 10)
  const maxAds = parseInt(get('--max-ads') ?? String(DEFAULTS.maxAdsPerKeyword), 10)
  const concurrency = parseInt(get('--concurrency') ?? String(DEFAULTS.concurrency), 10)
  const output = get('--output')
  const estimateOnly = has('--estimate')
  const catsRaw = get('--cats')

  // filter categories
  const catsFilter = catsRaw
    ? catsRaw.split(',').map((c) => c.trim().toLowerCase())
    : null
  const entries = Object.entries(CATEGORIES).filter(
    ([name]) => !catsFilter || catsFilter.includes(name.toLowerCase()),
  )
  const usedCategories = entries.map(([name]) => name)

  const keywords: string[] = []
  for (const [, kwds] of entries) {
    keywords.push(...kwds.slice(0, perRun))
  }

  return { keywords, usedCategories, headless, maxAds, concurrency, output, estimateOnly }
}

const main = async (): Promise<void> => {
  const { keywords, usedCategories, headless, maxAds, concurrency, output, estimateOnly } =
    parseCliArgs()

  if (keywords.length === 0) {
    console.error(`No keywords found. Add them to src/constants/index.ts`)
    process.exit(1)
  }

  const catCount = usedCategories.length
  const kwPerCat = keywords.length / catCount

  const opts: ScrapeOptions = {
    country: 'IN',
    adType: 'all',
    activeStatus: 'all',
    maxAdsPerKeyword: maxAds,
    concurrency,
    headless,
    timeoutMs: 45000,
    scrollDelayMs: 1500,
  }

  const estimate = estimateDuration({ keywords, options: opts })

  console.error(`\nCategories  : ${usedCategories.join(', ')}`)
  console.error(`Keywords    : ${keywords.length} (${catCount} categories, ${kwPerCat}/category)`)
  console.error(`Max ads/kw  : ${maxAds}`)
  console.error(`Concurrency : ${concurrency}`)
  console.error(`Headless    : ${headless}`)
  console.error(`Estimate    : ${estimate.description}\n`)

  if (estimateOnly) {
    console.log(JSON.stringify({ estimate: estimate.description, ...estimate }, null, 2))
    return
  }

  const result = await batchScrape({
    keywords,
    options: opts,
    onProgress: (msg) => console.error(`  ${msg}`),
  })

  const output_ = aggregateAdvertisers({
    results: result.results,
    country: opts.country ?? 'IN',
    scrapedAt: new Date().toISOString(),
    durationSeconds: +(result.totalDurationMs / 1000).toFixed(1),
  })

  const json = JSON.stringify(output_, null, 2)
  const outPath = resolveOutputPath(output)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, json)

  console.error(`\nResults: ${outPath}`)
  console.error(
    `Done in ${output_.summary.durationSeconds}s \u2014 ${output_.advertiserCount} advertisers across ${result.totalAds} ads`,
  )
}

main().catch((err) => {
  console.error('Fatal:', err)
  process.exit(1)
})
