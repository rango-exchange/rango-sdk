import type { QuoteResult, QuotesOptions } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema, ClientState } from '../../types.js'
import type { Asset, BestRouteRequest } from 'rango-sdk'

import { throwRequestError, throwSdkError } from '../../errors/mod.js'

import {
  cacheQuote,
  checkQuoteError,
  checkQuoteWarnings,
  checkResponse,
  generateResult,
  getCachedQuote,
  toKeyedQuote,
} from './helpers.js'
import { validateSwapRequest } from './utils.js'

// `selectedWallets` is `{}` because the legacy sdk still requires it; balances are checked only by a confirm.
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
    .then(checkResponse)
    .then(toKeyedQuote(request.slippage))
    .then(checkQuoteError)
    .then(checkQuoteWarnings)
    .then(cacheQuote(cache))
    .then(generateResult)
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}

export function readQuote(
  cache: Cache<CacheSchema>,
  requestId: string,
): QuoteResult {
  try {
    const entry = { ...getCachedQuote(cache, requestId), requestId }
    return generateResult(checkQuoteWarnings(checkQuoteError(entry)))
  } catch (cause) {
    return throwSdkError(cause)
  }
}
