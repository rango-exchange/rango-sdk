import type { CheckedResponse, ConfirmResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { CachedQuote, SelectedWallets } from '../quote/mod.js'
import type { ConfirmRouteRequest, ConfirmRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import {
  buildSelectedWalletAddresses,
  checkResponse as checkRouteResponse,
  generateResult as generateRouteResult,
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
 * The confirm response as the shape the per-quote checks run on. `to` and `slippage` are the cached Quote's, and
 * its first-fetched fields are the original data.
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
      from: route.from,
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

export function generateResult(
  checked: CheckedResponse,
  warnings: SdkWarning[],
  selectedWallets: SelectedWallets,
  slippage: string | undefined,
): ConfirmResult {
  return {
    ...generateRouteResult(checked.route, warnings, selectedWallets, slippage),
    _response: checked.response,
  }
}

// A clone, so a later change to the returned result doesn't reach what `execute()` reads.
export function keepAndReturnResult(cache: Cache<CacheSchema>) {
  return (result: ConfirmResult): ConfirmResult => {
    cache.set(
      'confirmed',
      withNewest(
        cache.get('confirmed'),
        result.data.requestId,
        structuredClone(result),
        MAX_CACHED_CONFIRMED,
      ),
    )
    return result
  }
}
