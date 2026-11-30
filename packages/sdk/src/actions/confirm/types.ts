import type { KeyedQuote, Route } from '../quote/mod.js'
import type {
  ConfirmRouteRequest,
  ConfirmRouteResponse,
  SimulationResult,
} from 'rango-sdk'

// `requestId` and `selectedWallets` are `confirm()` arguments, so they can't be given twice.
export type ConfirmReq = Omit<
  ConfirmRouteRequest,
  'requestId' | 'selectedWallets'
>

export type ConfirmOptions = {
  req?: ConfirmReq
  signal?: AbortSignal
}

export type CheckedResponse = {
  traceId: number | null
  route: Omit<NonNullable<ConfirmRouteResponse['result']>, 'result'> & {
    result: SimulationResult
  }
}

export type ConfirmedQuote = KeyedQuote & { route: Route }
