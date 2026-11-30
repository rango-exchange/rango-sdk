import type { QuotesResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema, ClientState } from '../../types.js'
import type { QuotesOptions } from '../quote/mod.js'
import type { Asset, MultiRouteRequest } from 'rango-sdk'

import { throwRequestError, throwSdkError } from '../../errors/mod.js'
import { validateSwapRequest } from '../quote/mod.js'

import {
  cacheQuotes,
  checkQuotesError,
  checkQuotesWarnings,
  checkResponse,
  generateResult,
  getCachedRouteEntry,
  toRouteEntry,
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
    .then(checkResponse)
    .then(toRouteEntry(request.slippage))
    .then(checkQuotesError)
    .then(checkQuotesWarnings)
    .then(cacheQuotes(cache))
    .then(generateResult)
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
    return generateResult(
      checkQuotesWarnings(
        checkQuotesError(getCachedRouteEntry(cache, routeId)),
      ),
    )
  } catch (cause) {
    return throwSdkError(cause)
  }
}
