import type { SdkError } from '../../errors/mod.js'
import type { Result } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { CachedQuote, Quote } from '../quote/mod.js'
import type { MultiRouteSimulationResult } from 'rango-sdk'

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

// What the `routes` slot keeps of one entry: its request ID, and the server's scores and tags.
export type CachedEntry = Pick<
  MultiRouteSimulationResult,
  'requestId' | 'scores' | 'tags'
>

// What the `routes` slot keeps for one `quotes()` call, by its Route ID: its trace ID, and its entries in server order.
export type CachedQuotesCall = {
  traceId: number | null
  entries: CachedEntry[]
}

// One `quotes()` call on its way through the pipeline: its Route ID, its `routes` value and its Quotes by request ID.
export type QuotesCall = {
  routeId: string
  call: CachedQuotesCall
  quotes: ReadonlyMap<string, CachedQuote>
}

// A `quotes()` call whose entries went through the per-quote checks.
export type CheckedQuotesCall = QuotesCall & { checked: QuoteEntry[] }
