import type { SdkWarning } from '../../warnings/mod.js'
import type { Route } from '../quote/mod.js'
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

export type ConfirmResult = {
  data: Route
  warnings: SdkWarning[]
  _response: ConfirmRouteResponse
}

export type CheckedResponse = {
  response: ConfirmRouteResponse
  route: Omit<NonNullable<ConfirmRouteResponse['result']>, 'result'> & {
    result: SimulationResult
  }
}
