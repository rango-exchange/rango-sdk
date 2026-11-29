import type { Result } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type {
  BestRouteRequest,
  BestRouteResponse,
  BlockchainValidationStatus,
  SimulationResult,
} from 'rango-sdk'

/** A blockchain's selected wallet: its address, and the ID of the wallet that holds it, such as `metamask`. */
export type SelectedWallet = { address: string; walletId: string }

/** The selected wallet of each blockchain, keyed by blockchain. */
export type SelectedWallets = { [blockchain: string]: SelectedWallet }

export type QuoteRequest = Omit<
  BestRouteRequest,
  'checkPrerequisites' | 'selectedWallets'
> & {
  /**
   * It should be false when client just likes to preview the route to user,
   * and true when user accepted to swap. If true, server will be slower to respond, but will check some pre-requisites including balance
   * of token X and required fees in user's wallets.
   *
   * @defaultValue true
   */
  checkPrerequisites?: boolean
  selectedWallets: SelectedWallets
}

export type ErrorFields = 'error' | 'errorCode' | 'traceId'

export type RouteResponse = Omit<
  BestRouteResponse,
  ErrorFields | 'diagnosisMessages' | 'result'
> & {
  result: SimulationResult
}

// What `quote()` and `confirm()` resolve to, and what `execute()` takes.
export type Route = RouteResponse & {
  selectedWallets: SelectedWallets
  slippage?: string
}

export type QuoteResult = {
  data: Route
  warnings: SdkWarning[]
  _response: BestRouteResponse
}

// A best-route response whose whole-response check passed: it has a result.
export type CheckedResponse = BestRouteResponse & { result: SimulationResult }

/**
 * A priced swap option: the `data` of each `quotes()` entry, cached by its request ID. The output amount is the
 * last swap's `toAmount`.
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
