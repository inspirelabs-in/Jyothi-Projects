import type { Page } from 'playwright'
import type { MetaAd, AdCreative, ScrapeJob } from '../types/index.js'
import {
  COOKIE_SELECTORS,
  EXPAND_SELECTORS,
  END_OF_RESULTS_SELECTOR,
} from '../constants/index.js'
import sleep from '../utils/sleep.js'

/**
 * Find all ad cards on the page by locating "Library ID" text nodes, walking
 * up the DOM until the element's siblings also contain "Library ID" (that
 * sibling level is the card-grid level), then stamping each card element with
 * data-scrape-card="true". Re-running clears stale markers first.
 *
 * Returns the number of cards found and marked.
 */
export const findAndMarkAdCards = async (options: {
  page: Page
}): Promise<number> =>
  options.page.evaluate(() => {
    // Clear stale markers from prior call
    document.querySelectorAll('[data-scrape-card]').forEach((el) =>
      el.removeAttribute('data-scrape-card'),
    )

    // Collect parent elements of every text node containing "Library ID"
    const libraryIdParents: Element[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.textContent?.includes('Library ID')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
    })
    let n: Node | null
    while ((n = walker.nextNode())) {
      const p = (n as Text).parentElement
      if (p) libraryIdParents.push(p)
    }

    const marked = new Set<Element>()

    for (const startEl of libraryIdParents) {
      let el: Element | null = startEl

      // Walk up: stop at the first ancestor whose parent has OTHER children
      // also containing "Library ID" — those siblings are the other cards.
      // That ancestor IS the per-card container.
      while (el && el.parentElement && el.parentElement !== document.body) {
        const siblings = Array.from(el.parentElement.children)
        const librarySiblings = siblings.filter(
          (sib) => sib !== el && sib.textContent?.includes('Library ID'),
        )

        if (librarySiblings.length > 0) {
          for (const card of [el, ...librarySiblings]) {
            if (!marked.has(card)) {
              marked.add(card)
              card.setAttribute('data-scrape-card', 'true')
            }
          }
          break
        }

        el = el.parentElement
      }
    }

    // Fallback: only one card visible yet — walk up 7 levels from Library ID
    if (marked.size === 0 && libraryIdParents.length > 0) {
      let el: Element | null = libraryIdParents[0]
      for (let i = 0; i < 7 && el && el.parentElement !== document.body; i++) {
        el = el.parentElement
      }
      if (el && !marked.has(el)) {
        marked.add(el)
        el.setAttribute('data-scrape-card', 'true')
      }
    }

    return marked.size
  })

/**
 * Dismiss the Facebook cookie consent banner.
 */
export const dismissCookie = async (options: { page: Page }): Promise<void> => {
  for (const sel of COOKIE_SELECTORS) {
    try {
      const btn = options.page.locator(sel)
      if (await btn.isVisible({ timeout: 1000 })) {
        await btn.click({ timeout: 3000 })
        await sleep({ ms: 500 })
        return
      }
    } catch {
      continue
    }
  }
}

/**
 * Wait until at least one marked ad card has meaningful text (>50 chars),
 * indicating React hydration has finished.
 */
export const waitForHydration = async (options: {
  page: Page
  timeout?: number
}): Promise<void> => {
  const { page, timeout = 10_000 } = options
  const pollUntil = Date.now() + timeout

  while (Date.now() < pollUntil) {
    const hydrated = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-scrape-card="true"]'))
      return cards.some((card) => (card as HTMLElement).innerText.length > 50)
    })

    if (hydrated) return
    await sleep({ ms: 200 })
  }
}

/**
 * Expand "See ad details" on all cards so dates / hidden fields render.
 */
export const expandAdDetails = async (options: { page: Page }): Promise<void> => {
  for (const sel of EXPAND_SELECTORS) {
    try {
      const buttons = options.page.locator(sel)
      const count = await buttons.count()
      if (count === 0) continue

      await Promise.all(
        Array.from({ length: count }, (_, i) =>
          buttons.nth(i).click({ timeout: 2000 }).catch(() => {}),
        ),
      )

      await sleep({ ms: 1000 })
      return
    } catch {
      continue
    }
  }
}

/**
 * Scroll to trigger lazy-loading. Calls onScroll after each scroll so newly
 * loaded cards get marked. Stops when maxAds reached, end-of-results appears,
 * or 6 consecutive scrolls yield no new cards.
 */
export const scrollAndCollect = async (options: {
  page: Page
  maxAds: number
  scrollDelayMs: number
  onProgress?: (count: number) => void
  onScroll?: () => Promise<void>
}): Promise<number> => {
  let previousCount = 0
  let stuckRounds = 0
  const MAX_STUCK = 6

  for (let i = 0; i < 30; i++) {
    const currentCount = await options.page.evaluate(
      () => document.querySelectorAll('[data-scrape-card="true"]').length,
    )
    options.onProgress?.(currentCount)

    if (currentCount >= options.maxAds) break

    const atEnd = await options.page
      .evaluate((sel) => document.querySelector(sel) !== null, END_OF_RESULTS_SELECTOR)
      .catch(() => false)
    if (atEnd) break

    if (currentCount === previousCount) {
      stuckRounds++
      if (stuckRounds >= MAX_STUCK) break
    } else {
      stuckRounds = 0
    }

    previousCount = currentCount
    await options.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await sleep({ ms: options.scrollDelayMs })

    try {
      await options.page.waitForSelector('[role="progressbar"]', {
        state: 'detached',
        timeout: 3000,
      })
    } catch {
      // no spinner
    }

    await options.onScroll?.()
  }

  return options.page.evaluate(
    () => document.querySelectorAll('[data-scrape-card="true"]').length,
  )
}

/**
 * Extract structured data from all marked ad cards in a single evaluate pass.
 */
export const extractAdCards = async (options: {
  page: Page
  job: ScrapeJob
  count: number
  pageUrl: string
}): Promise<MetaAd[]> => {
  const result = await options.page.evaluate(
    ({
      count,
      kw,
      country,
      url,
    }: {
      count: number
      kw: string
      country: string
      url: string
    }) => {
      const results: Array<MetaAd | null> = []

      for (let idx = 0; idx < count; idx++) {
        try {
          const card = document.querySelectorAll('[data-scrape-card="true"]')[
            idx
          ] as HTMLElement | undefined
          if (!card) {
            results.push(null)
            continue
          }

          const allText = card.innerText ?? ''

          // ── Library ID — read directly from card text ──────────────────
          let adId = `${Date.now()}-${idx}`
          const libIdMatch = allText.match(/Library ID[:\s]+(\d+)/)
          if (libIdMatch) {
            adId = libIdMatch[1]
          } else {
            // Fallback: id= param in an ads/library anchor
            const detailsLinks = card.querySelectorAll<HTMLAnchorElement>(
              'a[href*="ads/library"]',
            )
            for (const link of detailsLinks) {
              try {
                const idParam = new URL(link.href).searchParams.get('id')
                if (idParam) { adId = idParam; break }
              } catch { /* bad URL */ }
            }
          }

          // ── Page name + id + link ──────────────────────────────────────
          let pageName = ''
          let pageId = ''
          let pageHref = ''
          let pageProfileImageUrl = ''

          const allFbLinks = Array.from(
            card.querySelectorAll<HTMLAnchorElement>('a[href*="facebook.com"]'),
          )

          // pageId: from any view_all_page_id link (most reliable identifier),
          // independent of whether that link carries the visible name text.
          for (const link of allFbLinks) {
            const m = link.href.match(/view_all_page_id=(\d+)/)
            if (m) { pageId = m[1]; break }
          }
          // Fallback: numeric facebook.com/<id> path
          if (!pageId) {
            for (const link of allFbLinks) {
              const m = link.href.match(/facebook\.com\/(\d{6,})(?:[/?]|$)/)
              if (m) { pageId = m[1]; break }
            }
          }

          // Priority 1: view_all_page_id links (per-advertiser library page)
          for (const link of allFbLinks) {
            if (!link.href.includes('view_all_page_id')) continue
            const text = link.innerText?.trim()
            if (text && text.length > 0 && text.length < 100) {
              pageName = text
              pageHref = link.href
              const img = link.querySelector('img')
              if (img) pageProfileImageUrl = (img as HTMLImageElement).src
              break
            }
          }

          // Priority 2: direct facebook.com page URL (not a search/library URL)
          if (!pageName) {
            for (const link of allFbLinks) {
              const href = link.href
              if (
                !href ||
                href.includes('search_type=') ||
                href.includes('active_status=') ||
                href.includes('/about') ||
                href.includes('facebook.com/help')
              ) continue
              const text = link.innerText?.trim()
              if (text && text.length > 1 && text.length < 100 && !text.startsWith('http')) {
                pageName = text
                pageHref = href
                const img = link.querySelector('img')
                if (img) pageProfileImageUrl = (img as HTMLImageElement).src
                break
              }
            }
          }

          // Fallback: first short span[dir='auto'] (usually the page name)
          if (!pageName) {
            const spans = card.querySelectorAll("span[dir='auto']")
            for (const span of spans) {
              const t = (span as HTMLElement).innerText?.trim()
              if (t && t.length > 2 && t.length < 80 && !t.startsWith('http')) {
                pageName = t
                break
              }
            }
          }

          // ── Status ─────────────────────────────────────────────────────
          const adStatus: 'Active' | 'Inactive' | 'Unknown' = allText.includes('Active')
            ? 'Active'
            : allText.includes('Inactive')
              ? 'Inactive'
              : 'Unknown'

          // ── Dates ──────────────────────────────────────────────────────
          // Captures both "13 May 2026" (India locale) and "May 13, 2026".
          // Stored raw; normalised to ISO during aggregation.
          const dateMatch = allText.match(/Started running on ([A-Za-z0-9, ]+?\d{4})/)
          const startDate = dateMatch?.[1]?.trim()
          const endDateMatch = allText.match(/Ended ([A-Za-z0-9, ]+?\d{4})/)
          const endDate = endDateMatch?.[1]?.trim()

          // ── Platforms ──────────────────────────────────────────────────
          // Platform icons are CSS sprite-mask <div>s — no text, no aria-label.
          // The "Platforms" label's next sibling is the icon row. The icon
          // COUNT is always reliable; NAMES come from a baked mask-position-Y
          // → name lookup, verified live by hovering each icon's tooltip.
          // An unknown Y is still counted (so platform_count never lies) but
          // left unnamed, degrading gracefully if Facebook reshuffles the sprite.
          const PLATFORM_BY_Y: Record<string, string> = {
            '-766px': 'FACEBOOK',
            '-805px': 'INSTAGRAM',
            '-753px': 'AUDIENCE_NETWORK',
            '-818px': 'MESSENGER',
            '-831px': 'THREADS',
          }
          let platformCount = 0
          const platformSet = new Set<string>()
          const platformLabel = Array.from(card.querySelectorAll<HTMLElement>('*')).find(
            (e) => e.childElementCount === 0 && e.textContent?.trim() === 'Platforms',
          )
          const iconRow = platformLabel?.nextElementSibling as HTMLElement | null
          if (iconRow) {
            const icons = Array.from(iconRow.querySelectorAll<HTMLElement>('*')).filter((e) => {
              const mi = getComputedStyle(e).maskImage
              return Boolean(mi) && mi !== 'none'
            })
            platformCount = icons.length
            for (const ic of icons) {
              const y = getComputedStyle(ic).maskPosition.split(' ')[1] ?? ''
              const name = PLATFORM_BY_Y[y]
              if (name) platformSet.add(name)
            }
          }
          const platforms = Array.from(platformSet)

          // Media is blocked to dodge FB's ad-blocker detector, so videos
          // render the placeholder "Sorry, we're having trouble playing this
          // video." — junk that must never leak into body/caption/samples.
          const VIDEO_ERR = /trouble (with )?playing this video/i

          // ── Creative body ──────────────────────────────────────────────
          let body: string | undefined

          // Try data-testid selectors first (most reliable when present)
          for (const sel of [
            '[data-testid="ad_library_preview_text"]',
            '[data-testid="ad_library_main_headline"]',
          ]) {
            const t = (card.querySelector(sel) as HTMLElement)?.innerText?.trim()
            if (t && t.length > 10 && !VIDEO_ERR.test(t)) { body = t; break }
          }

          // Fallback: longest dir='auto' text that isn't metadata
          if (!body) {
            let best = ''
            for (const s of card.querySelectorAll<HTMLElement>(
              "span[dir='auto'], div[dir='auto']",
            )) {
              const t = s.innerText?.trim() ?? ''
              if (
                t.length > best.length &&
                t.length > 15 &&
                !t.includes('Library ID') &&
                !t.includes('Started running') &&
                !VIDEO_ERR.test(t) &&
                t !== 'Sponsored'
              ) {
                best = t
              }
            }
            if (best) body = best
          }

          // ── Headline ───────────────────────────────────────────────────
          const headlineEl = card.querySelector('[data-testid="ad_library_main_headline"]')
          const title = (headlineEl as HTMLElement)?.innerText?.trim()

          // ── CTA ────────────────────────────────────────────────────────
          const ctaEl = card.querySelector('[data-testid="cta-button"]')
          const cta = (ctaEl as HTMLElement)?.innerText?.trim()

          // ── Media ──────────────────────────────────────────────────────
          const img = card.querySelector<HTMLImageElement>(
            'img[src*="fbcdn"]:not([src*="profile"])',
          )
          const imageUrl = img?.src
          const video = card.querySelector<HTMLVideoElement>('video')
          const videoUrl = video?.src

          const captionRaw = (card.querySelector('[data-testid="ad_library_preview_caption"]') as HTMLElement)?.innerText?.trim()
          const caption = captionRaw && !VIDEO_ERR.test(captionRaw) ? captionRaw : undefined

          // ── Landing domains (outbound destination) ─────────────────────
          // Prefer real outbound links from the card; Meta wraps them in
          // l.facebook.com/l.php?u=<encoded> redirects, so unwrap those.
          // Fall back to the caption's displayed domain when no link exists.
          const INTERNAL_HOST =
            /(^|\.)(facebook\.com|instagram\.com|fbcdn\.net|fb\.com|fbsbx\.com|whatsapp\.com|messenger\.com|threads\.net)$/
          const landingSet = new Set<string>()
          for (const a of card.querySelectorAll<HTMLAnchorElement>('a[href]')) {
            let href = a.href
            if (!href) continue
            try {
              const u = new URL(href)
              if (u.hostname.endsWith('facebook.com') && u.pathname.includes('l.php')) {
                const real = u.searchParams.get('u')
                if (real) href = real
              }
            } catch { continue }
            try {
              const host = new URL(href).hostname.replace(/^www\./, '').toLowerCase()
              if (host && !INTERNAL_HOST.test(host)) landingSet.add(host)
            } catch { /* not a parseable URL */ }
          }
          if (landingSet.size === 0 && caption) {
            const c = caption.split('\n')[0].trim().toLowerCase().replace(/^www\./, '')
            if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(c) && !INTERNAL_HOST.test(c)) {
              landingSet.add(c)
            }
          }
          const landingDomains = Array.from(landingSet)

          // ── Impressions & Spend ────────────────────────────────────────
          const impressionMatch =
            allText.match(/(\d[\d,.]*[KMB]?)–(\d[\d,.]*[KMB]?)\s+estimated/i) ||
            allText.match(/Impressions[:\s]+([\d,.]+[KMB]?\s*–\s*[\d,.]+[KMB]?)/i)
          const impressions = impressionMatch?.[0]?.replace(/estimated/i, '')?.trim()

          const spendMatch = allText.match(
            /Amount spent[:\s]+([\d,.]+[KMB]?\s*–\s*[\d,.]+[KMB]?)/i,
          )
          const spend = spendMatch?.[1]?.trim()

          const creative: AdCreative = {
            body: body || undefined,
            title: title || undefined,
            caption: caption || undefined,
            cta: cta || undefined,
            imageUrl: imageUrl || undefined,
            videoUrl: videoUrl || undefined,
          }

          results.push({
            adId,
            pageName: pageName || 'Unknown Page',
            pageId: pageId || undefined,
            pageUrl: pageHref || undefined,
            pageProfileImageUrl: pageProfileImageUrl || undefined,
            adStatus,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            platforms,
            platformCount,
            landingDomains,
            creative,
            impressions: impressions || undefined,
            spend: spend || undefined,
            libraryUrl: url,
            keyword: kw,
            country,
            scrapedAt: new Date().toISOString(),
          } satisfies MetaAd)
        } catch {
          results.push(null)
        }
      }

      return results
    },
    {
      count: options.count,
      kw: options.job.keyword,
      country: options.job.country,
      url: options.pageUrl,
    },
  )

  return result.filter((a): a is MetaAd => a !== null)
}
