import type {
  CachedEntry,
  CheckedQuotesCall,
  QuoteEntry,
  QuotesCall,
  QuotesResult,
} from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { CachedQuote } from '../quote/mod.js'
import type { MultiRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { SdkError } from '../../errors/mod.js'
import {
  checkErrors,
  checkRoutingResult,
  checkWarnings,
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
export function toQuotesCall(slippage: string | undefined) {
  return (response: MultiRouteResponse): QuotesCall => ({
    routeId: response.routeId,
    call: {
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
          data: toQuote(response, result, [], slippage),
          metadata: { traceId: response.traceId },
        },
      ]),
    ),
  })
}

/*
 * A copy of an earlier `quotes()` call from the cache, without the Quotes evicted since. INVALID_INPUT `NOT_FOUND`
 * for an unknown route ID, or one whose Quotes are all evicted.
 */
export function getCachedQuotesCall(
  cache: Cache<CacheSchema>,
  routeId: string,
): QuotesCall {
  const call = cache.get('routes')?.get(routeId)
  const quotes = new Map<string, CachedQuote>()
  for (const { requestId } of call?.entries ?? []) {
    const cached = cache.get('quotes')?.get(requestId)
    if (cached !== undefined) {
      quotes.set(requestId, structuredClone(cached))
    }
  }
  if (call === undefined || quotes.size === 0) {
    throw new SdkError(
      'INVALID_INPUT',
      "`routeId` isn't in the client's cache: pass the route ID of one of the last 10 `quotes()` calls this client made.",
      { metadata: { field: 'routeId', reason: 'NOT_FOUND' } },
    )
  }
  return { routeId, call: structuredClone(call), quotes }
}

// Runs each entry with a Quote through the per-quote checks, in the server's order. An entry's Error is kept, not thrown.
export function checkEntries(value: QuotesCall): CheckedQuotesCall {
  return {
    ...value,
    checked: value.call.entries.flatMap((entry) => {
      const cached = value.quotes.get(entry.requestId)
      return cached === undefined ? [] : [toQuoteEntry(entry, cached)]
    }),
  }
}

function toQuoteEntry(entry: CachedEntry, cached: CachedQuote): QuoteEntry {
  const { requestId, scores, tags } = entry
  const error = checkEntryErrors(cached)
  return {
    data: cached.data,
    metadata: {
      requestId,
      warnings: checkWarnings(cached).warnings,
      ...(error === undefined ? {} : { error }),
      scores,
      tags,
    },
  }
}

function checkEntryErrors(cached: CachedQuote): SdkError | undefined {
  try {
    checkErrors(cached)
    return undefined
  } catch (error) {
    if (error instanceof SdkError) {
      return error
    }
    throw error
  }
}

/*
 * Writes every Quote to `quotes`, failing ones included, then the call to `routes`, each as a clone, and passes the
 * call on unchanged.
 */
export function cacheQuotes(cache: Cache<CacheSchema>) {
  return (value: CheckedQuotesCall): CheckedQuotesCall => {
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
        structuredClone(value.call),
        MAX_CACHED_ROUTES,
      ),
    )
    return value
  }
}

export function generateResult(value: CheckedQuotesCall): QuotesResult {
  return {
    data: value.checked,
    metadata: { traceId: value.call.traceId, routeId: value.routeId },
  }
}
