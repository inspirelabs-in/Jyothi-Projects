/** Country code for Meta Ad Library filtering */
export const COUNTRY = 'IN' as const

/** Default scrape options */
export const DEFAULTS = {
  maxAdsPerKeyword: 50,
  concurrency: 3,
  headless: true,
  timeoutMs: 45000,
  scrollDelayMs: 1500,
  perRun: 5,
  outputDir: 'outputs',
} as const

/** Keywords grouped by category */
export const CATEGORIES: Record<string, string[]> = {
  Flight: [
    'cheap flights India',
    'domestic flight booking',
    'international flight deals',
    'airline offers India',
    'budget air travel',
  ],
  Fashion: [
    'trendy clothing India',
    'ethnic wear online',
    'western wear shopping',
    'sustainable fashion brands',
    'seasonal fashion sale',
  ],
  Electronics: [
    'smartphones under 15000',
    'laptop deals India',
    'smart home devices',
    'gaming accessories',
    'wireless earphones',
  ],
  Beauty: [
    'skincare routine products',
    'makeup brands India',
    'organic beauty products',
    'hair care essentials',
    'beauty subscription boxes',
  ],
  Food: [
    'restaurant delivery offers',
    'healthy meal plans',
    'organic groceries India',
    'food catering services',
    'cloud kitchen brands',
  ],
  Footwear: [
    'sports shoes India',
    'casual footwear online',
    'formal shoes men',
    'women sandals sale',
    'running shoes budget',
  ],
  Furniture: [
    'sofa set online',
    'wooden bed designs',
    'office furniture India',
    'modular kitchen cabinets',
    'home decor items',
  ],
  Medicines: [
    'online pharmacy India',
    'health supplements',
    'ayurvedic medicines',
    'vitamin tablets online',
    'generic medicine store',
  ],
  Entertainment: [
    'OTT subscription offers',
    'gaming console deals',
    'movie tickets discount',
    'live event tickets',
    'streaming service plans',
  ],
}

/** Candidate selectors for finding ad cards (ordered by stability) */
export const CARD_SELECTORS = [
  '[data-testid="ad_library_main_container"] > div',
  '[role="article"]',
  '[role="feed"] > div',
  'div[class*="x78zum5"][class*="xdt5ytf"]',
  'div[data-pagelet] > div > div',
  'div[class*="x1yztbdb"]',
  'div[class*="x1n2onr6"]',
  'div[class*="x1qjc9v5"]',
  'div[class*="x1yztbdb"][class*="x78zum5"]',
  '[role="main"] > div > div > div > div',
] as const

/**
 * Text patterns used as a last-resort to identify ad cards by content.
 * An element matching enough of these is considered an ad card.
 */
export const AD_CONTENT_PATTERNS = [
  'Active',
  'Inactive',
  'Started running',
  'Impressions',
  'Amount spent',
  'Spent',
  'Library ID',
  'See more',
  'See More',
] as const

/** Minimum number of {@link AD_CONTENT_PATTERNS} a fallback element must contain */
export const AD_CONTENT_THRESHOLD = 4

/** Selectors for dismissing the cookie banner */
export const COOKIE_SELECTORS = [
  'button:has-text("Allow all cookies")',
  'button:has-text("Allow all")',
  'button:has-text("Accept all")',
  'button:has-text("Accept")',
  '[data-cookiebanner="accept_button"]',
] as const

/** Resource types to abort during page load (speeds up scraping).
 *  stylesheet and image MUST NOT be blocked — blocking them triggers
 *  Facebook's ad-blocker detection and breaks SPA rendering. */
export const BLOCKED_RESOURCE_TYPES = [
  'font',
  'media',
] as const

/** Selectors for the "See ad details" expand button per card */
export const EXPAND_SELECTORS = [
  'div[role="button"]:has-text("See ad details")',
  'div[role="button"]:has-text("See details")',
  'a:has-text("See ad details")',
] as const

/** Selector for the "no more results" end-of-feed indicator */
export const END_OF_RESULTS_SELECTOR =
  'div:has-text("You reached the end"), div:has-text("No more ads"), div[data-testid*="end"]'
