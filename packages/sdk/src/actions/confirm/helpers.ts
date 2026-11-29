import type { CheckedResponse, ConfirmedQuote } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { CachedQuote, SelectedWallets } from '../quote/mod.js'
import type { ConfirmRouteRequest, ConfirmRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import {
  buildSelectedWalletAddresses,
  cacheQuote,
  checkRoutingResult,
  toQuote,
  toRoute,
} from '../quote/mod.js'

import { MAX_CACHED_CONFIRMED } from './constants.js'

// The `destination` key is left out when the caller left it out.
export function buildConfirmRouteRequest(
  requestId: string,
  selectedWallets: SelectedWallets,
  destination: string | undefined,
): ConfirmRouteRequest {
  return {
    requestId,
    selectedWallets: buildSelectedWalletAddresses(selectedWallets),
    ...(destination === undefined ? {} : { destination }),
  }
}

/*
 * The whole-response check: REQUEST_FAILED for a failed confirm, NO_RESULT for no result, and NO_RESULT with the first
 * diagnosis message for no routing result.
 */
export function checkResponse(response: ConfirmRouteResponse): CheckedResponse {
  if (!response.ok || response.error) {
    throw new SdkError(
      'REQUEST_FAILED',
      response.error || 'The confirm request failed.',
      { cause: response },
    )
  }

  const route = response.result
  if (!route) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  return {
    traceId: response.traceId,
    route: { ...route, result: checkRoutingResult(route, route.result) },
  }
}

/*
 * The confirmed Quote: the confirm response's amount, swaps and validation status, with the cached Quote's `from`,
 * `to` and `slippage`. Its original data is the cached Quote's when it was confirmed before, else the cached Quote's
 * own fields, so the first fetch always wins. It carries the Route, the confirmed result plus the selected wallets.
 */
export function toConfirmedQuote(
  requestId: string,
  cached: CachedQuote,
  selectedWallets: SelectedWallets,
) {
  return ({ traceId, route }: CheckedResponse): ConfirmedQuote => {
    const quote = cached.data
    return {
      requestId,
      data: toQuote(
        {
          requestAmount: route.requestAmount,
          from: quote.from,
          to: quote.to,
        },
        route.result,
        route.validationStatus ?? [],
        quote.slippage,
      ),
      metadata: {
        traceId,
        originalData: cached.metadata.originalData ?? {
          requestAmount: quote.requestAmount,
          resultType: quote.resultType,
          swaps: quote.swaps,
          validationStatus: quote.validationStatus,
        },
      },
      route: toRoute(route, selectedWallets, quote.slippage),
    }
  }
}

/*
 * Writes a clone of the confirmed Quote to `quotes`, and a clone of its Route to `confirmed` for `execute()`, both
 * under its request ID, and passes it on unchanged.
 */
export function cacheConfirmedQuote(cache: Cache<CacheSchema>) {
  return <T extends ConfirmedQuote>(entry: T): T => {
    cacheQuote(cache)(entry)
    cache.set(
      'confirmed',
      withNewest(
        cache.get('confirmed'),
        entry.requestId,
        structuredClone(entry.route),
        MAX_CACHED_CONFIRMED,
      ),
    )
    return entry
  }
}
