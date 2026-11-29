import type { Result } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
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

// What `confirm()` resolves to, and what `execute()` takes.
export type Route = RouteResponse & {
  selectedWallets: SelectedWallets
  slippage?: string
}

/** What `quote()` returns: the Quote, and its request ID, trace ID and Warnings. */
export type QuoteResult = Result<
  Quote,
  { requestId: string; traceId: number | null; warnings: SdkWarning[] }
>

// A best-route response whose whole-response check passed: it has a result.
export type CheckedResponse = BestRouteResponse & { result: SimulationResult }

/**
 * A priced swap option: the `data` of a `quote()` result and of each `quotes()` entry, cached by its request ID.
 * The output amount is the last swap's `toAmount`.
 */
export type Quote = Pick<BestRouteResponse, 'requestAmount' | 'from' | 'to'> &
  Pick<SimulationResult, 'resultType' | 'swaps'> & {
    /** `[]` when the server sends none. */
    validationStatus: BlockchainValidationStatus[]
    slippage?: string
  }

// A Quote's first-fetched values, which a confirm keeps.
export type OriginalData = Pick<
  Quote,
  'requestAmount' | 'resultType' | 'swaps' | 'validationStatus'
>

export type CachedQuote = Result<
  Quote,
  { traceId: number | null; originalData?: OriginalData }
>
