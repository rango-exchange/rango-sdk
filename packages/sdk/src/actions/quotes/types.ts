import type { AnySdkError } from '../../errors/mod.js'
import type { Result } from '../../types.js'
import type { SdkWarning } from '../../warnings/mod.js'
import type { CachedQuote, Quote } from '../quote/mod.js'
import type { MultiRouteSimulationResult } from 'rango-sdk'

/**
 * One entry of a `quotes()` result.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quotes
 */
export type QuoteEntry = Result<
  Quote,
  {
    requestId: string
    warnings: SdkWarning[]
    error?: AnySdkError
    scores: MultiRouteSimulationResult['scores']
    tags: MultiRouteSimulationResult['tags']
  }
>

/**
 * What `quotes()` returns.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quotes
 */
export type QuotesResult = Result<
  QuoteEntry[],
  { traceId: number | null; routeId: string }
>

export type CachedEntry = Pick<
  MultiRouteSimulationResult,
  'requestId' | 'scores' | 'tags'
>

export type RouteMetadata = {
  traceId: number | null
  entries: CachedEntry[]
}

export type RouteEntry = {
  routeId: string
  metadata: RouteMetadata
  quotes: ReadonlyMap<string, CachedQuote>
}

export type CheckedRouteEntry = RouteEntry & {
  errors: ReadonlyMap<string, AnySdkError>
}

export type WarnedRouteEntry = CheckedRouteEntry & {
  warnings: ReadonlyMap<string, SdkWarning[]>
}
