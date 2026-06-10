import type { Browser, BrowserContext, Page } from 'playwright'
import pLimit from 'p-limit'
import { createBrowser, createContext } from './browser.js'
import type { RawMetrics, WebsiteMetrics } from '../types/index.js'

/**
 * Tool C scraping engine — website traffic analytics.
 *
 * Two public, no-login sources are scraped IN PARALLEL, each in its own browser:
 *   • SimilarWeb (PRIORITY) — richer: ranks, engagement, firmographics, category
 *   • SemRush   (FALLBACK)  — authority score + traffic when SimilarWeb is empty
 *
 * Both pages render their numbers as plain text in a strict
 * `label-line → value-line` layout (verified from live DOM dumps), so the
 * extractor just splits innerText into lines and reads the line(s) after each
 * known label. No brittle CSS selectors. Values are parsed/normalised in Node
 * (not in the page) so the logic is easy to read and adjust.
 *
 * Merge rule: per field, take SimilarWeb's value, fall back to SemRush's. The
 * `primary_source` records who supplied the headline `monthly_visits` figure.
 */

// ───────────────────────────── tuning knobs ─────────────────────────────────

/** Pages opened at once WITHIN a single provider browser. */
const PER_PROVIDER_CONCURRENCY = 4
/** Per-page navigation budget. Analytics SPAs hydrate slowly. */
const NAV_TIMEOUT_MS = 45_000
/** Settle time after networkidle for client-rendered numbers to paint. */
const HYDRATE_MS = 2_800

type ProgressFn = (msg: string) => void

// ─────────────────────── in-page text extraction ────────────────────────────

/**
 * Runs inside the browser. Returns the page's innerText split into trimmed,
 * non-empty lines. All label→value logic happens in Node against this array.
 */
const readLines = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (document.body?.innerText ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  )

/** First line immediately after the first exact-match `label` line. */
const lineAfter = (lines: string[], label: string): string | null => {
  const i = lines.indexOf(label)
  return i >= 0 && i + 1 < lines.length ? lines[i + 1] : null
}

/** Line immediately BEFORE the first exact-match `label` line. */
const lineBefore = (lines: string[], label: string): string | null => {
  const i = lines.indexOf(label)
  return i > 0 ? lines[i - 1] : null
}

/** First line shaped like a breadcrumb category ("A > B"), if any. */
const breadcrumb = (lines: string[]): string | null =>
  lines.find((l) => / > /.test(l) && l.length < 120) ?? null

/**
 * First number-shaped token within `within` lines after `label`. Used when a
 * provider inserts a noise line between label and value (e.g. SemRush prints
 * "Global Rank:" → "Worldwide" → "7,667").
 */
const numberAfter = (lines: string[], label: string, within = 3): string | null => {
  const i = lines.indexOf(label)
  if (i < 0) return null
  for (let k = 1; k <= within && i + k < lines.length; k++) {
    if (/[\d.,]+\s*[KMB%]?$|^[\d:]+$/.test(lines[i + k])) return lines[i + k]
  }
  return null
}

/** First alphabetic (country-name-like) line within `within` lines after `label`. */
const nameAfter = (lines: string[], label: string, within = 4): string | null => {
  const i = lines.indexOf(label)
  if (i < 0) return null
  for (let k = 1; k <= within && i + k < lines.length; k++) {
    if (/^[A-Za-z][A-Za-z .'-]{1,40}$/.test(lines[i + k])) return lines[i + k]
  }
  return null
}

// ────────────────────────── value normalisers ───────────────────────────────

/** "#6,990" / "7,667" → 6990 / 7667. Null-safe. */
const toRank = (s: string | null): number | null => {
  if (!s) return null
  const n = Number(s.replace(/[#,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** "4.72" → 4.72. Null-safe. */
const toFloat = (s: string | null): number | null => {
  if (!s) return null
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

// ─────────────────────────── provider contracts ─────────────────────────────

interface Provider {
  name: 'similarweb' | 'semrush'
  url: (domain: string) => string
  /** Pull raw label→value strings from the line array. */
  extract: (lines: string[]) => RawMetrics
}

const SIMILARWEB: Provider = {
  name: 'similarweb',
  url: (d) => `https://www.similarweb.com/website/${d}/`,
  extract: (lines) => ({
    global_rank: lineAfter(lines, 'Global Rank'),
    country_rank: lineAfter(lines, 'Country Rank'),
    category_rank: lineAfter(lines, 'Category Rank'),
    monthly_visits: lineAfter(lines, 'Total Visits'),
    bounce_rate: lineAfter(lines, 'Bounce Rate'),
    pages_per_visit: lineAfter(lines, 'Pages per Visit'),
    avg_visit_duration: lineAfter(lines, 'Avg Visit Duration'),
    // country name sits a couple lines below the country-rank value
    top_country: nameAfter(lines, 'Country Rank'),
    // "Company" also appears in the nav menu, so anchor the real company name
    // off the unique "Year Founded" label — it's the line directly above it.
    company: lineBefore(lines, 'Year Founded'),
    year_founded: lineAfter(lines, 'Year Founded'),
    employees: lineAfter(lines, 'Employees'),
    annual_revenue: lineAfter(lines, 'Annual Revenue'),
    category: breadcrumb(lines),
  }),
}

const SEMRUSH: Provider = {
  name: 'semrush',
  url: (d) => `https://www.semrush.com/website/${d}/overview/`,
  extract: (lines) => ({
    // SemRush inserts "Worldwide" / "India" between label and number
    global_rank: numberAfter(lines, 'Global Rank:'),
    country_rank: numberAfter(lines, 'Country Rank:'),
    monthly_visits: lineAfter(lines, 'Visits'),
    bounce_rate: lineAfter(lines, 'Bounce Rate'),
    pages_per_visit: lineAfter(lines, 'Pages / Visit'),
    avg_visit_duration: lineAfter(lines, 'Avg. Visit Duration'),
    authority_score: lineAfter(lines, 'Authority Score'),
    top_country: nameAfter(lines, 'Country Rank:'),
  }),
}

// ──────────────────────── single-domain page scrape ─────────────────────────

/** Dismiss whatever consent/cookie modal the provider shows (best-effort). */
const dismissModal = async (page: Page): Promise<void> => {
  for (const sel of [
    'button:has-text("Allow all")',
    'button:has-text("Accept All")',
    'button:has-text("Accept all cookies")',
    '#onetrust-accept-btn-handler',
  ]) {
    try {
      const btn = page.locator(sel).first()
      if (await btn.isVisible({ timeout: 700 })) {
        await btn.click({ timeout: 2000 })
        return
      }
    } catch {
      /* try next */
    }
  }
}

/** Navigate one provider URL and return its raw extracted strings. */
const scrapeOne = async (
  ctx: BrowserContext,
  provider: Provider,
  domain: string,
): Promise<RawMetrics> => {
  const page = await ctx.newPage()
  // Block only font/media — keep images/CSS so the page looks "real" and
  // doesn't trip bot heuristics (same lesson learned on the Meta scraper).
  await page.route('**/*', (route) => {
    const t = route.request().resourceType()
    if (t === 'font' || t === 'media') route.abort()
    else route.continue()
  })

  await page.goto(provider.url(domain), { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS })
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await dismissModal(page)
  await page.waitForTimeout(HYDRATE_MS)

  const lines = await readLines(page)
  // Cheap block/captcha guard.
  if (lines.some((l) => /captcha|are you a robot|unusual traffic|access denied/i.test(l))) {
    throw new Error(`${provider.name}: blocked / captcha`)
  }
  return provider.extract(lines)
}

// ─────────────────── one browser → all domains (parallel) ───────────────────

/**
 * Open ONE browser for a provider and scrape every domain through it, with up
 * to {@link PER_PROVIDER_CONCURRENCY} pages in flight at once. Each domain gets
 * an isolated context so parallel pages can't leak state into each other.
 * Returns domain → raw strings (or { error } per domain that failed).
 */
const scrapeProvider = async (
  provider: Provider,
  domains: string[],
  onProgress?: ProgressFn,
): Promise<Map<string, RawMetrics & { error?: string }>> => {
  const out = new Map<string, RawMetrics & { error?: string }>()
  let browser: Browser | null = null
  try {
    browser = await createBrowser({ headless: true })
    const limit = pLimit(PER_PROVIDER_CONCURRENCY)
    await Promise.all(
      domains.map((domain) =>
        limit(async () => {
          const ctx = await createContext({ browser: browser! })
          try {
            onProgress?.(`[${provider.name}] ${domain} …`)
            out.set(domain, await scrapeOne(ctx, provider, domain))
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err)
            onProgress?.(`[${provider.name}] ${domain} FAILED: ${message}`)
            out.set(domain, { error: message })
          } finally {
            await ctx.close().catch(() => {})
          }
        }),
      ),
    )
  } finally {
    await browser?.close().catch(() => {})
  }
  return out
}

// ───────────────────────────── merge + normalise ────────────────────────────

const hasCore = (m?: RawMetrics & { error?: string }): boolean =>
  Boolean(m && !m.error && (m.monthly_visits || m.global_rank))

/**
 * Combine the two providers for one domain. SimilarWeb wins each field; SemRush
 * fills gaps (and is the sole source of authority_score). `primary_source` is
 * whoever supplied the headline monthly_visits figure.
 */
const merge = (
  domain: string,
  sw?: RawMetrics & { error?: string },
  sr?: RawMetrics & { error?: string },
): WebsiteMetrics => {
  // field-level SimilarWeb-first preference
  const pick = (key: string): string | null => (sw?.[key] ?? null) || (sr?.[key] ?? null)

  const swCore = hasCore(sw)
  const srCore = hasCore(sr)
  const sourcesUsed: string[] = []
  if (swCore) sourcesUsed.push('similarweb')
  if (srCore) sourcesUsed.push('semrush')

  const primary_source = swCore ? 'similarweb' : srCore ? 'semrush' : null

  // Surface an error only when BOTH providers gave us nothing usable.
  const error =
    primary_source === null
      ? sw?.error ?? sr?.error ?? 'no data from either provider'
      : null

  return {
    domain,
    primary_source,
    sources_used: sourcesUsed,
    global_rank: toRank(pick('global_rank')),
    country_rank: toRank(pick('country_rank')),
    category_rank: toRank(sw?.category_rank ?? null), // SimilarWeb-only
    monthly_visits: pick('monthly_visits'),
    bounce_rate: pick('bounce_rate'),
    pages_per_visit: toFloat(pick('pages_per_visit')),
    avg_visit_duration: pick('avg_visit_duration'),
    authority_score: toFloat(sr?.authority_score ?? null), // SemRush-only
    top_country: pick('top_country'),
    company: sw?.company ?? null,
    year_founded: sw?.year_founded ?? null,
    employees: sw?.employees ?? null,
    annual_revenue: sw?.annual_revenue ?? null,
    category: sw?.category ?? null,
    error,
  }
}

// ───────────────────────────── public entry point ───────────────────────────

/**
 * Scrape traffic analytics for many domains. Both provider browsers run fully
 * in parallel (SimilarWeb + SemRush at the same time), each fanning out across
 * the domain list. Results are merged per domain (SimilarWeb priority).
 */
export const scrapeWebsiteAnalytics = async (
  domains: string[],
  onProgress?: ProgressFn,
): Promise<WebsiteMetrics[]> => {
  if (domains.length === 0) return []

  onProgress?.(`Analytics: ${domains.length} domains across SimilarWeb + SemRush (parallel)`)

  // The two browsers race side by side — wall-clock ≈ the slower provider, not the sum.
  const [sw, sr] = await Promise.all([
    scrapeProvider(SIMILARWEB, domains, onProgress),
    scrapeProvider(SEMRUSH, domains, onProgress),
  ])

  return domains.map((d) => merge(d, sw.get(d), sr.get(d)))
}
