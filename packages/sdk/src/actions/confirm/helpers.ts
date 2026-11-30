import type { CheckedResponse, ConfirmResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { RoutedQuote, SelectedWallets } from '../quote/mod.js'
import type { Quote } from '../quotes/mod.js'
import type { ConfirmRouteRequest, ConfirmRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import {
  buildSelectedWalletAddresses,
  checkRoutingResult,
  toQuote,
  toRoute,
} from '../quote/mod.js'

import { MAX_CACHED_CONFIRMED } from './constants.js'

export function getCachedQuote(
  cache: Cache<CacheSchema>,
  requestId: string,
): Quote {
  for (const quotes of cache.get('quotes')?.values() ?? []) {
    const quote = quotes.get(requestId)
    if (quote !== undefined) {
      return quote
    }
  }
  throw new SdkError(
    'INVALID_INPUT',
    "`requestId` isn't in the client's cache: pass the request ID of a Quote that one of this client's last 10 successful `quotes()` returned.",
    { metadata: { field: 'requestId', reason: 'NOT_FOUND' } },
  )
}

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
    response,
    route: { ...route, result: checkRoutingResult(route, route.result) },
  }
}

export function toConfirmedQuote(
  quote: Quote,
  selectedWallets: SelectedWallets,
) {
  return ({
    response,
    route,
  }: CheckedResponse): RoutedQuote<ConfirmRouteResponse> => {
    const { to, slippage } = quote
    return {
      data: toQuote(route.requestAmount, route.result),
      metadata: {
        traceId: response.traceId,
        to,
        slippage,
        validationStatus: route.validationStatus ?? [],
        originalData: toQuote(quote.requestAmount, quote),
      },
      route: toRoute(route, selectedWallets, slippage),
      response,
    }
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
