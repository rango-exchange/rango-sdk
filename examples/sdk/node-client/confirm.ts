import type { QuotesResult, SelectedWallets } from '@rango-dev/sdk'

import { SdkError } from '@rango-dev/sdk'

import { describeInvalidInput } from './invalid-input.js'
import { client } from './rango.js'
import { printWarnings } from './warnings.js'

const TIMEOUT_MS = 30_000

// Set these to wallets you own; the server checks their balances.
const selectedWallets: SelectedWallets = {
  BSC: {
    address: '0x0000000000000000000000000000000000000001',
    walletId: 'metamask',
  },
  AVAX_CCHAIN: {
    address: '0x0000000000000000000000000000000000000001',
    walletId: 'metamask',
  },
}

export async function confirmFirstQuote(quotes: QuotesResult) {
  // confirm() doesn't check a Quote's error, so don't offer a Quote whose entry has one.
  const entry = quotes.data.find((candidate) => !candidate.metadata.error)
  if (!entry) {
    console.log('No Quote can be confirmed.')
    return
  }

  try {
    /*
     * confirm() reads the Quote by its request ID from the last 100 Quotes the client cached, and replaces it with the
     * confirmed one, so quote(requestId) now returns this same QuoteResult.
     */
    const {
      data: quote,
      metadata: { requestId, warnings },
    } = await client.confirm(entry.metadata.requestId, selectedWallets, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    const fromSymbol = quote.swaps[0]?.from.symbol ?? 'unknown'
    const toSymbol = quote.swaps.at(-1)?.to.symbol ?? 'unknown'
    const output = quote.swaps.at(-1)?.toAmount ?? 'unknown'
    console.log(
      `Confirmed Quote ${requestId}: ${quote.requestAmount} ${fromSymbol} -> ${output} ${toSymbol}`,
    )
    // The last warning, QUOTE_CONFIRMED, shows the Quote as first fetched next to the confirmed one.
    printWarnings(warnings, quote)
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
        console.log('The confirm request timed out.')
        break
      case 'NO_RESULT':
        console.log(
          `The route is no longer available${error.metadata.diagnosisMessage ? `: ${error.metadata.diagnosisMessage}` : '.'} Fetch the quotes again.`,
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
          `The confirm request failed: ${error.message}`,
          // The API response, or the transport error, with the error code and trace ID.
          error.cause,
        )
        break
    }
  }
}
