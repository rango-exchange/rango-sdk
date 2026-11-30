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
