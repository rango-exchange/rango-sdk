import type { SdkError } from '../../errors/mod.js'
import type { Result } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { Quote } from '../quote/mod.js'
import type { MultiRouteRequest, MultiRouteSimulationResult } from 'rango-sdk'

// `from`, `to` and `amount` are `quotes()` arguments, so they can't be given twice.
export type QuotesReq = Omit<MultiRouteRequest, 'from' | 'to' | 'amount'>

export type QuotesOptions = {
  req?: QuotesReq
  signal?: AbortSignal
}

/** One `quotes()` entry: its Quote, and its request ID, Warnings, any Error, and the server's scores and tags. */
export type QuoteEntry = Result<
  Quote,
  {
    requestId: string
    warnings: SdkWarning[]
    error?: SdkError
    scores: MultiRouteSimulationResult['scores']
    tags: MultiRouteSimulationResult['tags']
  }
>

/** What `quotes()` returns: an entry per server result, in the server's order, and the route ID and trace ID. */
export type QuotesResult = Result<
  QuoteEntry[],
  { traceId: number | null; routeId: string }
>

// What the `routes` slot keeps for one `quotes()` call: its trace ID, and each entry's IDs and labels in server order.
export type CachedRoute = {
  traceId: number | null
  quotes: Pick<MultiRouteSimulationResult, 'requestId' | 'scores' | 'tags'>[]
}
