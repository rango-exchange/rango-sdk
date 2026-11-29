import type { QuoteRequest, QuoteResult } from './types.js'
import type { ClientState, RequestOptions } from '../../types.js'

import { throwRequestError } from '../../errors/mod.js'

import {
  checkErrors,
  checkResponse,
  checkWarnings,
  generateResult,
  toCachedQuote,
} from './helpers.js'
import {
  buildSelectedWalletAddresses,
  getBlockchainsAndValidateDestination,
  validateSwapRequest,
} from './utils.js'

export async function fetchQuote(
  state: ClientState,
  request: QuoteRequest,
  opts: RequestOptions = {},
): Promise<QuoteResult> {
  const { httpClient, cache } = state
  validateSwapRequest(request)
  await getBlockchainsAndValidateDestination(
    httpClient,
    cache,
    request.destination,
    request.to.blockchain,
    opts.signal,
  )

  return httpClient
    .getBestRoute(
      {
        ...request,
        selectedWallets: buildSelectedWalletAddresses(request.selectedWallets),
        checkPrerequisites: request.checkPrerequisites ?? true,
      },
      { signal: opts.signal },
    )
    .then((response) => {
      checkResponse(response)
      const entry = toCachedQuote(response, request.slippage)
      checkErrors(entry)
      return generateResult(
        response,
        checkWarnings(entry),
        request.selectedWallets,
        request.slippage,
      )
    })
    .catch((cause: unknown) => throwRequestError(cause, opts.signal))
}
