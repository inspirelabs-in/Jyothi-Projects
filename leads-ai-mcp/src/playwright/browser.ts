import { chromium, type Browser, type BrowserContext } from 'playwright'

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

/**
 * Launch a Playwright Chromium browser instance.
 * Includes anti-detection flags and randomised window size.
 *
 * @param options - {@link CreateBrowserOptions}
 * @param options.headless - Run headlessly (default true)
 * @returns {@link Browser} instance
 */
export const createBrowser = async (options: {
  headless: boolean
}): Promise<Browser> =>
  chromium.launch({
    headless: options.headless,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--lang=en-US,en',
      `--window-size=${1280 + Math.floor(Math.random() * 100)},${800 + Math.floor(Math.random() * 60)}`,
    ],
  })

/**
 * Create an isolated browser context with Indian timezone, randomised
 * viewport, and webdriver detection evasion.
 *
 * @param options - {@link CreateContextOptions}
 * @param options.browser - The parent Browser instance
 * @returns {@link BrowserContext} with isolated storage
 */
export const createContext = async (options: {
  browser: Browser
}): Promise<BrowserContext> => {
  const ctx = await options.browser.newContext({
    locale: 'en-US',
    timezoneId: 'Asia/Kolkata',
    viewport: {
      width: 1280 + Math.floor(Math.random() * 80),
      height: 800 + Math.floor(Math.random() * 60),
    },
    userAgent: USER_AGENT,
    extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9' },
  })

  // tsx compiles via esbuild with `keepNames`, which wraps named functions in
  // a `__name(fn, "name")` helper to preserve `fn.name`. That helper is defined
  // in the Node module scope — but page.evaluate() and addInitScript() ship only
  // the function SOURCE to the browser, where `__name` doesn't exist, throwing
  // "ReferenceError: __name is not defined". This surfaced the moment nested
  // callbacks were added inside evaluate() blocks for brand capture.
  //
  // Register a passthrough shim FIRST so every later init script and every
  // page.evaluate body can resolve `__name`. It only sets `.name`, so a no-op
  // passthrough is fully semantically safe. (Member-assigned arrows below are
  // not themselves name-wrapped by esbuild, so this script stays clean.)
  await ctx.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    if (typeof w.__name !== 'function') {
      w.__name = (target: unknown) => target
    }
  })

  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false })
  })

  return ctx
}
