import type { Result } from '../../types.js'
import type {
  QuoteConfirmedWarningMetadata,
  SdkWarning,
} from '../../warnings/mod.js'
import type {
  Asset,
  BestRouteResponse,
  BlockchainValidationStatus,
  MultiRouteRequest,
  SimulationResult,
} from 'rango-sdk'

// `from`, `to` and `amount` are `quote()` and `quotes()` arguments, so they can't be given twice.
export type QuotesReq = Omit<MultiRouteRequest, 'from' | 'to' | 'amount'>

export type QuotesOptions = {
  req?: QuotesReq
  signal?: AbortSignal
}

/** A blockchain's selected wallet: its address, and the ID of the wallet that holds it, such as `metamask`. */
export type SelectedWallet = { address: string; walletId: string }

/** The selected wallet of each blockchain, keyed by blockchain. */
export type SelectedWallets = { [blockchain: string]: SelectedWallet }

export type ErrorFields = 'error' | 'errorCode' | 'traceId'

export type RouteResponse = Omit<
  BestRouteResponse,
  ErrorFields | 'diagnosisMessages' | 'result'
> & {
  result: SimulationResult
}

// A confirmed Quote plus the selected wallets, kept for `execute()`; the ExecutionRecord carries it.
export type Route = RouteResponse & {
  selectedWallets: SelectedWallets
  slippage?: string
}

/** What `quote()` and `confirm()` return: the Quote, and its request ID, trace ID and Warnings. */
export type QuoteResult = Result<
  Quote,
  { requestId: string; traceId: number | null; warnings: SdkWarning[] }
>

// A best-route response whose whole-response check passed: it has a result.
export type CheckedResponse = BestRouteResponse & { result: SimulationResult }

/**
 * A priced swap option; its output amount is the last swap's `toAmount`.
 * `requestAmount` can differ from the first swap's `fromAmount`, which the server truncates to the source token's decimals.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quotes
 */
export type Quote = Pick<BestRouteResponse, 'requestAmount'> &
  Pick<SimulationResult, 'resultType' | 'swaps'>

// `originalData` is set once the Quote is confirmed: its first-fetched values, which every later confirm keeps.
export type CachedQuote = Result<
  Quote,
  {
    traceId: number | null
    to: Asset
    slippage: string | undefined
    validationStatus: BlockchainValidationStatus[]
    originalData?: QuoteConfirmedWarningMetadata['originalData']
  }
>

// A cached Quote on its way through a method's pipeline, with the request ID it is cached under.
export type KeyedQuote = CachedQuote & { requestId: string }

// A keyed Quote whose per-quote checks passed, with its Warnings.
export type WarnedQuote = KeyedQuote & { warnings: SdkWarning[] }
