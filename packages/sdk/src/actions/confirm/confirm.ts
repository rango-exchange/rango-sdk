import type { ConfirmOptions } from './types.js'
import type { ClientState } from '../../types.js'
import type { QuoteResult, SelectedWallets } from '../quote/mod.js'

import { throwRequestError } from '../../errors/mod.js'
import {
  cacheQuote,
  checkErrors,
  generateResult,
  getBlockchainsAndValidateDestination,
  getCachedQuote,
  toRoute,
} from '../quote/mod.js'

import {
  buildConfirmRouteRequest,
  cacheConfirmedRoute,
  checkResponse,
  toCachedQuote,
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
  const cached = getCachedQuote(cache, requestId)
  const destination = options.req?.destination
  await getBlockchainsAndValidateDestination(
    httpClient,
    cache,
    destination,
    cached.data.to.blockchain,
    options.signal,
  )

  return httpClient
    .confirmRoute(
      buildConfirmRouteRequest(requestId, selectedWallets, destination),
      { signal: options.signal },
    )
    .then((response) => {
      const checked = checkResponse(response)
      const entry = toCachedQuote(cached, checked)
      checkErrors(entry)
      const result = generateResult(requestId, entry)
      cacheQuote(cache, requestId, entry)
      cacheConfirmedRoute(
        cache,
        requestId,
        toRoute(checked.route, selectedWallets, cached.data.slippage),
      )
      return result
    })
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}
