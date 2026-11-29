import type { QuotesOptions, QuotesResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema, ClientState } from '../../types.js'
import type { CachedQuote } from '../quote/mod.js'
import type { Asset, MultiRouteRequest } from 'rango-sdk'

import { SdkError, throwRequestError, throwSdkError } from '../../errors/mod.js'
import { validateSwapRequest } from '../quote/mod.js'

import {
  cacheQuotes,
  checkResponse,
  generateResult,
  toCachedQuotes,
  toCachedRoute,
} from './helpers.js'

export async function fetchQuotes(
  state: ClientState,
  from: Asset,
  to: Asset,
  amount: string,
  options: QuotesOptions = {},
): Promise<QuotesResult> {
  const { httpClient, cache } = state
  const request: MultiRouteRequest = { ...options.req, from, to, amount }
  validateSwapRequest(request)
  return httpClient
    .getAllRoutes(request, { signal: options.signal })
    .then((response) => {
      checkResponse(response)
      const route = toCachedRoute(response)
      const quotes = toCachedQuotes(response, request.slippage)
      const result = generateResult(response.routeId, route, quotes)
      cacheQuotes(cache, response.routeId, route, quotes)
      return result
    })
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}

/*
 * The entries of an earlier `quotes()` call, rebuilt from the cache and run through the per-quote checks again.
 * Skips the Quotes evicted since. Throws synchronously: INVALID_INPUT `NOT_FOUND` for an unknown route ID, or one
 * whose Quotes are all evicted.
 */
export function readQuotes(
  cache: Cache<CacheSchema>,
  routeId: string,
): QuotesResult {
  try {
    const route = cache.get('routes')?.get(routeId)
    const quotes = new Map<string, CachedQuote>()
    for (const { requestId } of route?.quotes ?? []) {
      const cached = cache.get('quotes')?.get(requestId)
      if (cached !== undefined) {
        quotes.set(requestId, structuredClone(cached))
      }
    }
    if (route === undefined || quotes.size === 0) {
      throw new SdkError(
        'INVALID_INPUT',
        "`routeId` isn't in the client's cache: pass the route ID of one of the last 10 `quotes()` calls this client made.",
        { metadata: { field: 'routeId', reason: 'NOT_FOUND' } },
      )
    }
    return generateResult(routeId, structuredClone(route), quotes)
  } catch (cause) {
    return throwSdkError(cause)
  }
}
