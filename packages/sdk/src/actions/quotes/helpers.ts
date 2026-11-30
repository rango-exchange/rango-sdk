import type {
  CheckedRouteEntry,
  Quote,
  QuotesResult,
  RouteEntry,
  WarnedRouteEntry,
} from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { MultiRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { SdkError } from '../../errors/mod.js'
import {
  checkQuoteError,
  checkQuoteWarnings,
  checkRoutingResult,
  omitErrorFields,
  toQuote,
} from '../quote/mod.js'

import { MAX_CACHED_ROUTES } from './constants.js'

export function checkResponse(
  response: MultiRouteResponse,
): MultiRouteResponse {
  checkRoutingResult(
    response,
    response.results?.length ? response.results : undefined,
  )
  return response
}

export function toRouteEntry(slippage: string | undefined) {
  return (response: MultiRouteResponse): RouteEntry => ({
    response,
    quotes: response.results.map((result) => ({
      data: toQuote(response.requestAmount, result),
      metadata: {
        traceId: response.traceId,
        to: response.to,
        slippage,
        validationStatus: [],
      },
    })),
  })
}

export function checkQuotesError(value: RouteEntry): CheckedRouteEntry {
  const errors = value.quotes.map((quote) => {
    try {
      checkQuoteError(quote)
      return undefined
    } catch (error) {
      if (!(error instanceof SdkError)) {
        throw error
      }
      return error
    }
  })
  return { ...value, errors }
}

export function checkQuotesWarnings(
  value: CheckedRouteEntry,
): WarnedRouteEntry {
  const warnings = value.quotes.map(
    (quote) => checkQuoteWarnings(quote).warnings,
  )
  return { ...value, warnings }
}

export function generateResult(slippage: string | undefined) {
  return ({ response, errors, warnings }: WarnedRouteEntry): QuotesResult => {
    const { results, ...rest } = omitErrorFields(response)
    return {
      data: {
        ...rest,
        quotes: results.map((result, index) => {
          const error = errors[index]
          return {
            data: {
              ...result,
              requestAmount: response.requestAmount,
              to: response.to,
              ...(slippage === undefined ? {} : { slippage }),
            },
            warnings: warnings[index],
            ...(error === undefined ? {} : { error }),
          }
        }),
      },
      _response: response,
    }
  }
}

export function cacheAndReturnResult(cache: Cache<CacheSchema>) {
  return (result: QuotesResult): QuotesResult => {
    const quotes = new Map<string, Quote>()
    for (const { data } of result.data.quotes) {
      quotes.set(data.requestId, structuredClone(data))
    }
    cache.set(
      'quotes',
      withNewest(
        cache.get('quotes'),
        result.data.routeId,
        quotes,
        MAX_CACHED_ROUTES,
      ),
    )
    return result
  }
}
