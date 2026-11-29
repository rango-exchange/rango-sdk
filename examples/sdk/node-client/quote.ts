import type { Asset, QuoteResult, QuotesReq } from '@rango-dev/sdk'

import { SdkError } from '@rango-dev/sdk'

import { describeInvalidInput } from './invalid-input.js'
import { affiliate } from './quotes.js'
import { client } from './rango.js'
import { printWarnings } from './warnings.js'

const TIMEOUT_MS = 30_000

const from: Asset = { blockchain: 'BSC', symbol: 'BNB', address: null }
const to: Asset = {
  blockchain: 'AVAX_CCHAIN',
  symbol: 'USDT.E',
  address: '0xc7198437980c041c805a1edcba50c1ce5db95118',
}

const req: QuotesReq = { slippage: '1.0', ...affiliate }

export async function printBestQuote(): Promise<QuoteResult | undefined> {
  try {
    // The client caches the Quote by its request ID, for confirm().
    const { data: quote, metadata } = await client.quote(from, to, '0.1', {
      req,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    const swappers = quote.swaps.map((swap) => swap.swapperId).join(' -> ')
    const outputAmount = quote.swaps[quote.swaps.length - 1]?.toAmount
    console.log(
      `Best quote: ${quote.requestAmount} ${quote.from.symbol} -> ${outputAmount} ${quote.to.symbol} via ${swappers}`,
    )
    printWarnings(metadata.warnings)
    // A cached request ID reads the same result again, with no request.
    return client.quote(metadata.requestId)
  } catch (error) {
    if (!(error instanceof SdkError)) {
      throw error
    }
    switch (error.type) {
      case 'INVALID_INPUT':
        console.log(
          `Invalid ${error.metadata.field}: ${describeInvalidInput(error.metadata)}`,
        )
        break
      case 'REQUEST_CANCELED':
        console.log('The quote request timed out.')
        break
      case 'NO_RESULT':
        console.log(
          `No route exists for this swap${error.metadata.diagnosisMessage ? `: ${error.metadata.diagnosisMessage}` : '.'}`,
        )
        break
      case 'BRIDGE_LIMIT': {
        const { swap, limit, limitValue, exclusive } = error.metadata
        const operator = (limit === 'MIN' ? '>' : '<') + (exclusive ? '' : '=')
        console.log(
          `The amount is outside the ${swap.swapperId} limits. Required: ${operator} ${limitValue} ${swap.from.symbol}.`,
        )
        break
      }
      case 'UNKNOWN_SLIPPAGE':
        console.log("Rango failed to compute a swap's slippage.")
        break
      case 'BAD_REQUEST':
      case 'UNAUTHORIZED':
      case 'FORBIDDEN':
      case 'NOT_FOUND':
      case 'TOO_MANY_REQUESTS':
      case 'SERVER_ERROR':
      case 'CLIENT_PAUSED':
      case 'REQUEST_FAILED':
        console.error(
          `The quote request failed: ${error.message}`,
          // The API response, or the transport error, with the error code and trace ID.
          error.cause,
        )
        break
    }
  }
}
