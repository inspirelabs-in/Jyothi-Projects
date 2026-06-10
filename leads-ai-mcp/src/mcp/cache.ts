/**
 * Tiny in-memory TTL cache. Public Ad Library scraping gets throttled, so we
 * cache by (keyword,country) / (page_id,country) for ~24h to avoid re-scraping
 * the same query and to reduce block risk (README §6).
 *
 * In-memory is sufficient for a single long-lived MCP server process; swap for
 * a disk/redis store later if the server becomes stateless.
 */
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

interface Entry<T> {
  value: T
  expiresAt: number
}

export class TtlCache<T> {
  private store = new Map<string, Entry<T>>()

  constructor(private ttlMs: number = DEFAULT_TTL_MS) {}

  get(key: string, now: number): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= now) {
      this.store.delete(key)
      return undefined
    }
    return entry.value
  }

  set(key: string, value: T, now: number): void {
    this.store.set(key, { value, expiresAt: now + this.ttlMs })
  }
}
