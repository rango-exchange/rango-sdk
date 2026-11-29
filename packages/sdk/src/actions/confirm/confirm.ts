import type { ConfirmOptions, ConfirmResult } from './types.js'
import type { ClientState } from '../../types.js'
import type { SelectedWallets } from '../quote/mod.js'

import { throwRequestError } from '../../errors/mod.js'
import {
  checkErrors,
  checkWarnings,
  getBlockchainsAndValidateDestination,
  getCachedQuote,
} from '../quote/mod.js'

import {
  buildConfirmRouteRequest,
  checkResponse,
  generateResult,
  keepAndReturnResult,
  toCachedQuote,
} from './helpers.js'

export async function confirmQuote(
  state: ClientState,
  requestId: string,
  selectedWallets: SelectedWallets,
  options: ConfirmOptions = {},
): Promise<ConfirmResult> {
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
      return generateResult(
        checked,
        checkWarnings(entry),
        selectedWallets,
        cached.data.slippage,
      )
    })
    .then(keepAndReturnResult(cache))
    .catch((cause: unknown) => throwRequestError(cause, options.signal))
}
