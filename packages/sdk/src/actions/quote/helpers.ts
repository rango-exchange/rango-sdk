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

// A copy of the cached Quote with this request ID. INVALID_INPUT `NOT_FOUND` when none is cached.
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

// The whole-response check: REQUEST_FAILED for a server error, NO_RESULT with the first diagnosis message for no result.
export function checkResponse(response: BestRouteResponse): CheckedResponse {
  return { ...response, result: checkRoutingResult(response, response.result) }
}

// A checked best-route response as the Quote the per-quote checks run on, keyed by its request ID.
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

// The per-quote Errors: NO_RESULT, with no diagnosis message, for no swaps; then the swap checks.
export function checkQuoteError<T extends CachedQuote>(entry: T): T {
  const { swaps } = entry.data
  if (swaps.length === 0) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  validateSwaps(swaps)
  return entry
}

/*
 * The per-quote Warnings: the price, slippage, fee and duration Warnings, then INSUFFICIENT_BALANCE, then, for a
 * confirmed entry (one with original data), EXCESSIVE_OUTPUT_AMOUNT_CHANGE and QUOTE_CONFIRMED.
 */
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

// The output amount is the last swap's `toAmount`.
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

// Writes a clone of the Quote to `quotes`, under its request ID, and passes it on unchanged.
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

// A Quote whose per-quote checks passed, as a result with its Warnings.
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
