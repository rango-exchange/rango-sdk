import type { CheckedResponse, Quote, QuotesResult } from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema } from '../../types.js'
import type { CachedQuote } from '../quote/mod.js'
import type { MultiRouteResponse } from 'rango-sdk'

import { withNewest } from '../../cache/mod.js'
import { NO_RESULT_MESSAGE, SdkError } from '../../errors/mod.js'
import { checkErrors, checkWarnings, omitErrorFields } from '../quote/mod.js'

import { MAX_CACHED_ROUTES } from './constants.js'

// The whole-response check: REQUEST_FAILED for a server error, NO_RESULT with the first diagnosis message for no results.
export function checkResponse(response: MultiRouteResponse): void {
  if (response.error) {
    throw new SdkError('REQUEST_FAILED', response.error, { cause: response })
  }

  if (!response.results?.length) {
    const diagnosisMessage = response.diagnosisMessages?.[0]
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, {
      metadata: diagnosisMessage === undefined ? {} : { diagnosisMessage },
    })
  }
}

// Each server result as the shape the per-quote checks run on, in the server's order.
export function toCachedQuotes(
  response: MultiRouteResponse,
  slippage: string | undefined,
): CachedQuote[] {
  return response.results.map((result) => ({
    data: {
      requestAmount: response.requestAmount,
      from: response.from,
      to: response.to,
      resultType: result.resultType,
      swaps: result.swaps,
      validationStatus: [],
      ...(slippage === undefined ? {} : { slippage }),
    },
    metadata: { traceId: response.traceId },
  }))
}

// Runs the per-quote checks on each entry. An entry's Error is kept, not thrown.
export function checkEntries(
  response: MultiRouteResponse,
  entries: CachedQuote[],
): CheckedResponse {
  return {
    response,
    errors: entries.map((entry) => {
      try {
        checkErrors(entry)
        return undefined
      } catch (error) {
        if (error instanceof SdkError) {
          return error
        }
        throw error
      }
    }),
    warnings: entries.map(checkWarnings),
  }
}

export function generateResult(slippage: string | undefined) {
  return ({ response, errors, warnings }: CheckedResponse): QuotesResult => {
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
