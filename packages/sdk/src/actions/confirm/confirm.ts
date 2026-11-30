import type { ConfirmOptions, ConfirmResult } from './types.js'
import type { ClientState } from '../../types.js'
import type { SelectedWallets } from '../quote/mod.js'

import { throwRequestError } from '../../errors/mod.js'
import {
  checkQuoteError,
  checkQuoteWarnings,
  generateResult,
  getBlockchainsAndValidateDestination,
} from '../quote/mod.js'

import {
  buildConfirmRouteRequest,
  checkResponse,
  getCachedQuote,
  keepAndReturnResult,
  toConfirmedQuote,
} from './helpers.js'

// The cached Quote isn't checked first, so one that failed its checks can still be confirmed.
export async function confirmQuote(
  state: ClientState,
  requestId: string,
  selectedWallets: SelectedWallets,
  options: ConfirmOptions = {},
): Promise<ConfirmResult> {
  const { httpClient, cache } = state
  const quote = getCachedQuote(cache, requestId)
  const destination = options.req?.destination
  await getBlockchainsAndValidateDestination(
    httpClient,
    cache,
    destination,
    quote.to.blockchain,
    options.signal,
  )

  return httpClient
    .confirmRoute(
      buildConfirmRouteRequest(requestId, selectedWallets, destination),
      { signal: options.signal },
    )
    .then(checkResponse)
    .then(toConfirmedQuote(quote, selectedWallets))
    .then(checkQuoteError)
    .then(checkQuoteWarnings)
    .then(generateResult)
    .then(keepAndReturnResult(cache))
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}
