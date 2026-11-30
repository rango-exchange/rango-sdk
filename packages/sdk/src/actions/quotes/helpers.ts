import type {
  CheckedRouteEntry,
  QuotesResult,
  RouteEntry,
  WarnedRouteEntry,
} from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { CachedQuote } from '../quote/mod.js'
import type { MultiRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { SdkError } from '../../errors/mod.js'
import {
  checkQuoteError,
  checkQuoteWarnings,
  checkRoutingResult,
  MAX_CACHED_QUOTES,
  toQuote,
} from '../quote/mod.js'

import { MAX_CACHED_ROUTES } from './constants.js'

// The whole-response check: REQUEST_FAILED for a server error, NO_RESULT with the first diagnosis message for no results.
export function checkResponse(
  response: MultiRouteResponse,
): MultiRouteResponse {
  checkRoutingResult(
    response,
    response.results?.length ? response.results : undefined,
  )
  return response
}

/*
 * The call as the pipeline carries it: its `routes` value, with each entry's request ID, scores and tags in the
 * server's order, and each server result as the Quote the per-quote checks run on, by request ID.
 */
export function toRouteEntry(slippage: string | undefined) {
  return (response: MultiRouteResponse): RouteEntry => ({
    routeId: response.routeId,
    metadata: {
      traceId: response.traceId,
      entries: response.results.map(({ requestId, scores, tags }) => ({
        requestId,
        scores,
        tags,
      })),
    },
    quotes: new Map(
      response.results.map((result): [string, CachedQuote] => [
        result.requestId,
        {
          data: toQuote(response.requestAmount, result),
          metadata: {
            traceId: response.traceId,
            to: response.to,
            slippage,
            // Only a confirm checks balances.
            validationStatus: [],
          },
        },
      ]),
    ),
  })
}

/*
 * A copy of an earlier `quotes()` call from the cache, without the Quotes evicted since. INVALID_INPUT `NOT_FOUND`
 * for an unknown route ID, or one whose Quotes are all evicted.
 */
export function getCachedRouteEntry(
  cache: Cache<CacheSchema>,
  routeId: string,
): RouteEntry {
  const metadata = cache.get('routes')?.get(routeId)
  const quotes = new Map<string, CachedQuote>()
  for (const { requestId } of metadata?.entries ?? []) {
    const cached = cache.get('quotes')?.get(requestId)
    if (cached !== undefined) {
      quotes.set(requestId, structuredClone(cached))
    }
  }
  if (metadata === undefined || quotes.size === 0) {
    throw new SdkError(
      'INVALID_INPUT',
      "`routeId` isn't in the client's cache: pass the route ID of one of the last 10 `quotes()` calls this client made.",
      { metadata: { field: 'routeId', reason: 'NOT_FOUND' } },
    )
  }
  return { routeId, metadata: structuredClone(metadata), quotes }
}

export function checkQuotesError(value: RouteEntry): CheckedRouteEntry {
  const errors = new Map<string, SdkError>()
  for (const [requestId, quote] of value.quotes) {
    try {
      checkQuoteError(quote)
    } catch (error) {
      if (!(error instanceof SdkError)) {
        throw error
      }
      errors.set(requestId, error)
    }
  }
  return { ...value, errors }
}

export function checkQuotesWarnings(
  value: CheckedRouteEntry,
): WarnedRouteEntry {
  const warnings = new Map<string, SdkWarning[]>()
  for (const [requestId, quote] of value.quotes) {
    warnings.set(requestId, checkQuoteWarnings(quote).warnings)
  }
  return { ...value, warnings }
}

/*
 * Writes every Quote to `quotes`, failing ones included, then the call to `routes`, each as a clone, and passes the
 * call on unchanged.
 */
export function cacheQuotes(cache: Cache<CacheSchema>) {
  return (value: WarnedRouteEntry): WarnedRouteEntry => {
    for (const [requestId, cached] of value.quotes) {
      cache.set(
        'quotes',
        withNewest(
          cache.get('quotes'),
          requestId,
          structuredClone(cached),
          MAX_CACHED_QUOTES,
        ),
      )
    }
    cache.set(
      'routes',
      withNewest(
        cache.get('routes'),
        value.routeId,
        structuredClone(value.metadata),
        MAX_CACHED_ROUTES,
      ),
    )
    return value
  }
}

export function generateResult(value: WarnedRouteEntry): QuotesResult {
  const { routeId, metadata, quotes, errors, warnings } = value
  return {
    data: metadata.entries.flatMap(({ requestId, scores, tags }) => {
      const quote = quotes.get(requestId)
      const quoteWarnings = warnings.get(requestId)
      if (quote === undefined || quoteWarnings === undefined) {
        return []
      }
      const error = errors.get(requestId)
      return [
        {
          data: quote.data,
          metadata: {
            requestId,
            warnings: quoteWarnings,
            ...(error === undefined ? {} : { error }),
            scores,
            tags,
          },
        },
      ]
    }),
    metadata: { traceId: metadata.traceId, routeId },
  }
}
