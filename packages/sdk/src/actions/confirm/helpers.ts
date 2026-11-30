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
 * The confirmed Quote: the confirm response's amount, swaps and validation status, with the `to` and `slippage` cached
 * for the Quote. It carries the Route, the confirmed result plus the selected wallets and the slippage.
 */
export function toConfirmedQuote(
  requestId: string,
  quote: CachedQuote,
  selectedWallets: SelectedWallets,
) {
  return ({ traceId, route }: CheckedResponse): ConfirmedQuote => {
    const { to, slippage, originalData } = quote.metadata
    return {
      requestId,
      data: toQuote(route.requestAmount, route.result),
      metadata: {
        traceId,
        to,
        slippage,
        validationStatus: route.validationStatus ?? [],
        // The first fetch stays the original data, even after a second confirm.
        originalData: originalData ?? quote.data,
      },
      route: toRoute(route, selectedWallets, slippage),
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
