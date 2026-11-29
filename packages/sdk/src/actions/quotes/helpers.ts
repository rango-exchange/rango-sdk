import type { CachedRoute, QuoteEntry, QuotesResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { CachedQuote } from '../quote/mod.js'
import type { MultiRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import { checkErrors, checkWarnings, MAX_CACHED_QUOTES } from '../quote/mod.js'

import { MAX_CACHED_ROUTES } from './constants.js'

// The whole-response check: REQUEST_FAILED for a server error, NO_RESULT with the first diagnosis message for no results.
export function checkResponse(response: MultiRouteResponse): void {
  if (response.error) {
    throw new SdkError('REQUEST_FAILED', response.error, { cause: response })
  }

  if (!response.results?.length) {
    const diagnosisMessage = response.diagnosisMessages?.[0]
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, {
      metadata: diagnosisMessage === undefined ? {} : { diagnosisMessage },
    })
  }
}

// Each server result as the shape the per-quote checks run on, by request ID, in the server's order.
export function toCachedQuotes(
  response: MultiRouteResponse,
  slippage: string | undefined,
): Map<string, CachedQuote> {
  return new Map(
    response.results.map((result): [string, CachedQuote] => [
      result.requestId,
      {
        data: {
          requestAmount: response.requestAmount,
          from: response.from,
          to: response.to,
          resultType: result.resultType,
          swaps: result.swaps,
          validationStatus: [],
          ...(slippage === undefined ? {} : { slippage }),
        },
        metadata: { traceId: response.traceId },
      },
    ]),
  )
}

// The response's trace ID, and each entry's request ID, scores and tags in the server's order.
export function toCachedRoute(response: MultiRouteResponse): CachedRoute {
  return {
    traceId: response.traceId,
    quotes: response.results.map(({ requestId, scores, tags }) => ({
      requestId,
      scores,
      tags,
    })),
  }
}

// One entry, after the per-quote checks. Its Error is kept, not thrown.
function toQuoteEntry(
  ids: CachedRoute['quotes'][number],
  cached: CachedQuote,
): QuoteEntry {
  const { requestId, scores, tags } = ids
  const error = checkEntryErrors(cached)
  return {
    data: cached.data,
    metadata: {
      requestId,
      warnings: checkWarnings(cached),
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

// The result for a route and its cached Quotes, each run through the per-quote checks.
export function generateResult(
  routeId: string,
  route: CachedRoute,
  quotes: ReadonlyMap<string, CachedQuote>,
): QuotesResult {
  return {
    data: route.quotes.flatMap((ids) => {
      const cached = quotes.get(ids.requestId)
      return cached === undefined ? [] : [toQuoteEntry(ids, cached)]
    }),
    metadata: { traceId: route.traceId, routeId },
  }
}

// Writes every Quote to `quotes`, failing ones included, then the route to `routes`. Each value is a clone.
export function cacheQuotes(
  cache: Cache<CacheSchema>,
  routeId: string,
  route: CachedRoute,
  quotes: ReadonlyMap<string, CachedQuote>,
): void {
  for (const [requestId, cached] of quotes) {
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
      routeId,
      structuredClone(route),
      MAX_CACHED_ROUTES,
    ),
  )
}
