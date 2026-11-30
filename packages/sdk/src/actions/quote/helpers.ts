import type {
  CachedQuote,
  CheckedResponse,
  QuoteShape,
  RoutedQuote,
  SelectedWallets,
  WarnedQuote,
} from './types.js'
import type { PricedQuote } from './warnings.js'
import type { BestRouteResponse } from 'rango-sdk'

import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'

import { checkRoutingResult, toQuote, toRoute, validateSwaps } from './utils.js'
import {
  getBalanceWarnings,
  getOutputChangeWarnings,
  getQuoteWarnings,
} from './warnings.js'

export function checkResponse(response: BestRouteResponse): CheckedResponse {
  const result = checkRoutingResult(response, response.result)
  return { response, route: { ...response, result } }
}

export function toRoutedQuote(
  selectedWallets: SelectedWallets,
  slippage: string | undefined,
) {
  return ({
    response,
    route,
  }: CheckedResponse): RoutedQuote<BestRouteResponse> => ({
    data: toQuote(route.requestAmount, route.result),
    metadata: {
      traceId: route.traceId,
      to: route.to,
      slippage,
      validationStatus: route.validationStatus ?? [],
    },
    route: toRoute(route, selectedWallets, slippage),
    response,
  })
}

export function checkQuoteError<T extends CachedQuote>(entry: T): T {
  const { swaps } = entry.data
  if (swaps.length === 0) {
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, { metadata: {} })
  }
  validateSwaps(swaps)
  return entry
}

export function checkQuoteWarnings<T extends CachedQuote>(
  entry: T,
): T & Pick<WarnedQuote<unknown>, 'warnings'> {
  const { data, metadata } = entry
  const { slippage, validationStatus, originalData } = metadata
  const isConfirmed = originalData !== undefined
  const priced = toPricedQuote(data)
  return {
    ...entry,
    warnings: [
      ...getQuoteWarnings(priced, slippage),
      ...getBalanceWarnings(validationStatus),
      ...(isConfirmed
        ? getOutputChangeWarnings(toPricedQuote(originalData), priced)
        : []),
    ],
  }
}

function toPricedQuote(
  quote: Pick<QuoteShape, 'requestAmount' | 'swaps'>,
): PricedQuote {
  const { requestAmount, swaps } = quote
  return {
    requestAmount,
    outputAmount: swaps[swaps.length - 1]?.toAmount ?? '',
    swaps,
  }
}

export function generateResult<T>({
  route,
  warnings,
  response,
}: WarnedQuote<T>) {
  return { data: route, warnings, _response: response }
}
