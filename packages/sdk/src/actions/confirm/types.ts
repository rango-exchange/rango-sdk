import type { CheckedResponse as CheckedRouteResponse } from '../quote/mod.js'
import type { ConfirmRouteRequest, ConfirmRouteResponse } from 'rango-sdk'

// `requestId` and `selectedWallets` are `confirm()` arguments, so they can't be given twice.
export type ConfirmReq = Omit<
  ConfirmRouteRequest,
  'requestId' | 'selectedWallets'
>

export type ConfirmOptions = {
  req?: ConfirmReq
  signal?: AbortSignal
}

// `route` is the confirm response's `result`, checked by quote's `checkResponse`.
export type CheckedResponse = {
  response: ConfirmRouteResponse
  route: CheckedRouteResponse
}
