import type {
  CachedQuote,
  CheckedResponse,
  KeyedQuote,
  Quote,
  QuoteResult,
  WarnedQuote,
} from './types.js'
import type { PricedQuote } from './warnings.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { BestRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import { createWarning } from '../../warnings/mod.js'

import { MAX_CACHED_QUOTES } from './constants.js'
import { checkRoutingResult, toQuote, validateSwaps } from './utils.js'
import {
  getBalanceWarnings,
  getOutputChangeWarnings,
  getQuoteWarnings,
} from './warnings.js'

export function getCachedQuote(
  cache: Cache<CacheSchema>,
  requestId: string,
): CachedQuote {
  const cached = cache.get('quotes')?.get(requestId)
  if (cached === undefined) {
    throw new SdkError(
      'INVALID_INPUT',
      "`requestId` isn't in the client's cache: pass the request ID of one of the last 100 Quotes this client cached.",
      { metadata: { field: 'requestId', reason: 'NOT_FOUND' } },
    )
  }
  return structuredClone(cached)
}

export function checkResponse(response: BestRouteResponse): CheckedResponse {
  return { ...response, result: checkRoutingResult(response, response.result) }
}

export function toKeyedQuote(slippage: string | undefined) {
  return (response: CheckedResponse): KeyedQuote => ({
    requestId: response.requestId,
    data: toQuote(response.requestAmount, response.result),
    metadata: {
      traceId: response.traceId,
      to: response.to,
      slippage,
      // Only a confirm checks balances.
      validationStatus: [],
    },
  })
}

export function checkQuoteError<T extends CachedQuote>(entry: T): T {
  const { swaps } = entry.data
  if (swaps.length === 0) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  validateSwaps(swaps)
  return entry
}

export function checkQuoteWarnings<T extends CachedQuote>(
  entry: T,
): T & Pick<WarnedQuote, 'warnings'> {
  const { data, metadata } = entry
  const { slippage, validationStatus, originalData } = metadata
  const isConfirmed = originalData !== undefined
  const priced = toPricedQuote(data)
  return {
    ...entry,
    warnings: [
      ...getQuoteWarnings(priced, slippage),
      ...getBalanceWarnings(validationStatus),
      ...(isConfirmed
        ? [
            ...getOutputChangeWarnings(toPricedQuote(originalData), priced),
            createWarning('QUOTE_CONFIRMED', { originalData }),
          ]
        : []),
    ],
  }
}

function toPricedQuote(
  quote: Pick<Quote, 'requestAmount' | 'swaps'>,
): PricedQuote {
  const { requestAmount, swaps } = quote
  return {
    requestAmount,
    outputAmount: swaps[swaps.length - 1]?.toAmount ?? '',
    swaps,
  }
}

export function cacheQuote(cache: Cache<CacheSchema>) {
  return <T extends KeyedQuote>(entry: T): T => {
    const cached: CachedQuote = { data: entry.data, metadata: entry.metadata }
    cache.set(
      'quotes',
      withNewest(
        cache.get('quotes'),
        entry.requestId,
        structuredClone(cached),
        MAX_CACHED_QUOTES,
      ),
    )
    return entry
  }
}

export function generateResult(entry: WarnedQuote): QuoteResult {
  return {
    data: entry.data,
    metadata: {
      requestId: entry.requestId,
      traceId: entry.metadata.traceId,
      warnings: entry.warnings,
    },
  }
}
