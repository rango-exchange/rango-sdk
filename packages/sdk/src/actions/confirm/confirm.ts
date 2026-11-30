import type { ConfirmOptions } from './types.js'
import type { ClientState } from '../../types.js'
import type { QuoteResult, SelectedWallets } from '../quote/mod.js'

import { throwRequestError } from '../../errors/mod.js'
import {
  checkQuoteError,
  checkQuoteWarnings,
  generateResult,
  getBlockchainsAndValidateDestination,
  getCachedQuote,
} from '../quote/mod.js'

import {
  buildConfirmRouteRequest,
  cacheConfirmedQuote,
  checkResponse,
  toConfirmedQuote,
} from './helpers.js'

/*
 * The cached Quote's own checks aren't run before the request, so a Quote that failed them can still be confirmed.
 * Only a confirm whose checks pass is stored: its Quote replaces the cached one, and its Route is kept for `execute()`.
 */
export async function confirmQuote(
  state: ClientState,
  requestId: string,
  selectedWallets: SelectedWallets,
  options: ConfirmOptions = {},
): Promise<QuoteResult> {
  const { httpClient, cache } = state
  const quote = getCachedQuote(cache, requestId)
  const destination = options.req?.destination
  await getBlockchainsAndValidateDestination(
    httpClient,
    cache,
    destination,
    quote.metadata.to.blockchain,
    options.signal,
  )

  return httpClient
    .confirmRoute(
      buildConfirmRouteRequest(requestId, selectedWallets, destination),
      { signal: options.signal },
    )
    .then(checkResponse)
    .then(toConfirmedQuote(requestId, quote, selectedWallets))
    .then(checkQuoteError)
    .then(checkQuoteWarnings)
    .then(cacheConfirmedQuote(cache))
    .then(generateResult)
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}
