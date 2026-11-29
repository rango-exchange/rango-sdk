import type { Result } from '../../types.js'
import type {
  QuoteConfirmedWarningMetadata,
  SdkWarning,
} from '../../warnings/mod.js'
import type {
  BestRouteResponse,
  BlockchainValidationStatus,
  SimulationResult,
} from 'rango-sdk'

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
 * A priced swap option: the `data` of a `quote()` or `confirm()` result and of each `quotes()` entry, cached by its
 * request ID. A confirm replaces the cached Quote with the confirmed one.
 * The output amount is the last swap's `toAmount`.
 */
export type Quote = Pick<BestRouteResponse, 'requestAmount' | 'from' | 'to'> &
  Pick<SimulationResult, 'resultType' | 'swaps'> & {
    /** `[]` when the server sends none. */
    validationStatus: BlockchainValidationStatus[]
    slippage?: string
  }

// `originalData` is set once the Quote is confirmed: its first-fetched values, which every later confirm keeps.
export type CachedQuote = Result<
  Quote,
  {
    traceId: number | null
    originalData?: QuoteConfirmedWarningMetadata['originalData']
  }
>
