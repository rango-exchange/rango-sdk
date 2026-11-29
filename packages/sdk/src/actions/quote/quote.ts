import type { QuoteResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema, ClientState } from '../../types.js'
import type { QuotesOptions } from '../quotes/mod.js'
import type { Asset, BestRouteRequest } from 'rango-sdk'

import { throwRequestError, throwSdkError } from '../../errors/mod.js'

import {
  cacheQuote,
  checkErrors,
  checkResponse,
  generateResult,
  getCachedQuote,
  toCachedQuote,
} from './helpers.js'
import { validateSwapRequest } from './utils.js'

// `selectedWallets` is `{}` because the server still requires it; balances are checked only by a confirm.
export async function fetchQuote(
  state: ClientState,
  from: Asset,
  to: Asset,
  amount: string,
  options: QuotesOptions = {},
): Promise<QuoteResult> {
  const { httpClient, cache } = state
  const request: BestRouteRequest = {
    ...options.req,
    from,
    to,
    amount,
    selectedWallets: {},
  }
  validateSwapRequest(request)
  return httpClient
    .getBestRoute(request, { signal: options.signal })
    .then((response) => {
      checkResponse(response)
      const entry = toCachedQuote(response, request.slippage)
      checkErrors(entry)
      const result = generateResult(response.requestId, entry)
      cacheQuote(cache, response.requestId, entry)
      return result
    })
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}

/*
 * The cached Quote with this request ID, run through the per-quote checks again. Throws synchronously:
 * INVALID_INPUT `NOT_FOUND` for an unknown request ID, or the Error of a Quote whose checks fail.
 */
export function readQuote(
  cache: Cache<CacheSchema>,
  requestId: string,
): QuoteResult {
  try {
    const entry = getCachedQuote(cache, requestId)
    checkErrors(entry)
    return generateResult(requestId, entry)
  } catch (cause) {
    return throwSdkError(cause)
  }
}
