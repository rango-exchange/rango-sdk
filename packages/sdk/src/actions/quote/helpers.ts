import type {
  CachedQuote,
  CheckedResponse,
  Quote,
  QuoteResult,
} from './types.js'
import type { PricedRoute } from './warnings.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { BestRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import { createWarning } from '../../warnings/mod.js'

import { MAX_CACHED_QUOTES } from './constants.js'
import { validateSwaps } from './utils.js'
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
export function checkResponse<
  T extends Pick<BestRouteResponse, 'result' | 'diagnosisMessages'> &
    Partial<Pick<BestRouteResponse, 'error'>>,
>(response: T): asserts response is T & Pick<CheckedResponse, 'result'> {
  if (response.error) {
    throw new SdkError('REQUEST_FAILED', response.error, { cause: response })
  }
  if (!response.result) {
    const diagnosisMessage = response.diagnosisMessages?.[0]
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, {
      metadata: diagnosisMessage === undefined ? {} : { diagnosisMessage },
    })
  }
}

/*
 * A checked best-route response as the shape the per-quote checks run on. `validationStatus` is `[]`: `quote()` sends
 * no wallets, so only a confirm checks balances.
 */
export function toCachedQuote(
  response: CheckedResponse,
  slippage: string | undefined,
): CachedQuote {
  return {
    data: {
      requestAmount: response.requestAmount,
      from: response.from,
      to: response.to,
      resultType: response.result.resultType,
      swaps: response.result.swaps,
      validationStatus: [],
      ...(slippage === undefined ? {} : { slippage }),
    },
    metadata: { traceId: response.traceId },
  }
}

// The per-quote Errors: NO_RESULT, with no diagnosis message, for no swaps; then the swap checks.
export function checkErrors(entry: CachedQuote): void {
  const { swaps } = entry.data
  if (swaps.length === 0) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  validateSwaps(swaps)
}

/*
 * The per-quote Warnings: the price, slippage, fee and duration Warnings, then INSUFFICIENT_BALANCE, then, for a
 * confirmed entry (one with original data), EXCESSIVE_OUTPUT_AMOUNT_CHANGE and QUOTE_CONFIRMED.
 */
export function checkWarnings(entry: CachedQuote): SdkWarning[] {
  const { data, metadata } = entry
  const priced = toPricedRoute(data)
  return [
    ...getQuoteWarnings(priced, data.slippage),
    ...getBalanceWarnings(data.validationStatus),
    ...(metadata.originalData === undefined
      ? []
      : [
          ...getOutputChangeWarnings(
            toPricedRoute(metadata.originalData),
            priced,
          ),
          createWarning('QUOTE_CONFIRMED', {
            originalData: metadata.originalData,
          }),
        ]),
  ]
}

// The output amount is the last swap's `toAmount`.
function toPricedRoute(
  quote: Pick<Quote, 'requestAmount' | 'swaps'>,
): PricedRoute {
  const { requestAmount, swaps } = quote
  return {
    requestAmount,
    outputAmount: swaps[swaps.length - 1]?.toAmount ?? '',
    swaps,
  }
}

// A cached Quote whose per-quote Errors passed, as a result with its Warnings.
export function generateResult(
  requestId: string,
  entry: CachedQuote,
): QuoteResult {
  return {
    data: entry.data,
    metadata: {
      requestId,
      traceId: entry.metadata.traceId,
      warnings: checkWarnings(entry),
    },
  }
}

// Writes a clone of the Quote to `quotes`, under its request ID.
export function cacheQuote(
  cache: Cache<CacheSchema>,
  requestId: string,
  entry: CachedQuote,
): void {
  cache.set(
    'quotes',
    withNewest(
      cache.get('quotes'),
      requestId,
      structuredClone(entry),
      MAX_CACHED_QUOTES,
    ),
  )
}
