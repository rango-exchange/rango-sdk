import type { CheckedResponse } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { CachedQuote, Route, SelectedWallets } from '../quote/mod.js'
import type { ConfirmRouteRequest, ConfirmRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import {
  buildSelectedWalletAddresses,
  checkResponse as checkRouteResponse,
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

// The whole-response check: REQUEST_FAILED for a failed confirm, NO_RESULT for no result or no routing result.
export function checkResponse(response: ConfirmRouteResponse): CheckedResponse {
  if (!response.ok || response.error) {
    throw new SdkError(
      'REQUEST_FAILED',
      response.error || 'The confirm request failed.',
      { cause: response },
    )
  }

  if (!response.result) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  // The confirm `result` has no error fields of its own, so they are set to null for quote's check.
  const route = {
    ...response.result,
    error: null,
    errorCode: null,
    traceId: null,
  }
  checkRouteResponse(route)
  return { response, route }
}

/*
 * The confirmed Quote: the confirm response's amount, swaps and validation status, with the cached Quote's `from`,
 * `to` and `slippage`. Its original data is the cached Quote's when it was confirmed before, else the cached Quote's
 * own fields, so the first fetch always wins.
 */
export function toCachedQuote(
  cached: CachedQuote,
  checked: CheckedResponse,
): CachedQuote {
  const { response, route } = checked
  const quote = cached.data
  return {
    data: {
      requestAmount: route.requestAmount,
      from: quote.from,
      to: quote.to,
      resultType: route.result.resultType,
      swaps: route.result.swaps,
      validationStatus: route.validationStatus ?? [],
      ...(quote.slippage === undefined ? {} : { slippage: quote.slippage }),
    },
    metadata: {
      traceId: response.traceId,
      originalData: cached.metadata.originalData ?? {
        requestAmount: quote.requestAmount,
        resultType: quote.resultType,
        swaps: quote.swaps,
        validationStatus: quote.validationStatus,
      },
    },
  }
}

// Writes a clone of the confirm's Route to `confirmed`, under its request ID, for `execute()`.
export function cacheConfirmedRoute(
  cache: Cache<CacheSchema>,
  requestId: string,
  route: Route,
): void {
  cache.set(
    'confirmed',
    withNewest(
      cache.get('confirmed'),
      requestId,
      structuredClone(route),
      MAX_CACHED_CONFIRMED,
    ),
  )
}
