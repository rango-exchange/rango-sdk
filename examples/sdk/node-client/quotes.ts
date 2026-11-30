import type { Asset, QuotesReq, QuotesResult } from '@rango-dev/sdk'

import { SdkError } from '@rango-dev/sdk'

import { describeInvalidInput } from './invalid-input.js'
import { client } from './rango.js'
import { printWarnings } from './warnings.js'

const TIMEOUT_MS = 30_000

// Set these to your own referral code and fee wallets, or leave them out.
export const affiliate = {
  affiliateRef: 'YOUR_REFERRAL_CODE',
  affiliatePercent: 0.1,
  affiliateWallets: { BSC: '0x0000000000000000000000000000000000000002' },
}

const from: Asset = { blockchain: 'BSC', symbol: 'BNB', address: null }
const to: Asset = {
  blockchain: 'AVAX_CCHAIN',
  symbol: 'USDT.E',
  address: '0xc7198437980c041c805a1edcba50c1ce5db95118',
}

// The optional fields sent to the server.
const req: QuotesReq = { slippage: '1.0', ...affiliate }

export async function printQuotes(): Promise<QuotesResult | undefined> {
  try {
    // The client caches each returned Quote by its request ID, for confirm(), and the result by `metadata.routeId`.
    const result = await client.quotes(from, to, '0.1', {
      req,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    for (const entry of result.data) {
      const quote = entry.data
      if (quote.swaps.length > 0) {
        const swappers = quote.swaps.map((swap) => swap.swapperId).join(' -> ')
        const outputAmount = quote.swaps[quote.swaps.length - 1]?.toAmount
        const tags = entry.metadata.tags.map((tag) => tag.label).join(', ')
        console.log(
          `${quote.requestAmount} ${from.symbol} -> ${outputAmount} ${to.symbol} via ${swappers}${tags ? ` [${tags}]` : ''}`,
        )
      } else {
        console.log(`Quote ${entry.metadata.requestId} has no swaps.`)
      }
      printWarnings(entry.metadata.warnings)
      if (entry.metadata.error) {
        console.log(`  Can't be confirmed: ${entry.metadata.error.type}`)
      }
    }
    // A cached route ID reads the same result again, with no request.
    return client.quotes(result.metadata.routeId)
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
        console.log('The quotes request timed out.')
        break
      case 'NO_RESULT':
        console.log(
          `No route exists for this swap${error.metadata.diagnosisMessage ? `: ${error.metadata.diagnosisMessage}` : '.'}`,
        )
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
          `The quotes request failed: ${error.message}`,
          // The API response, or the transport error, with the error code and trace ID.
          error.cause,
        )
        break
      case 'BRIDGE_LIMIT':
      case 'UNKNOWN_SLIPPAGE':
        // quotes() attaches these to a Quote's entry instead of throwing them.
        throw error
    }
    return undefined
  }
}
