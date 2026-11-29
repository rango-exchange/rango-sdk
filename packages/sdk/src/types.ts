import type {
  CachedQuote,
  CachedRoute,
  ConfirmResult,
  ExecutionEngine,
} from './actions/mod.js'
import type { Cache } from './cache/mod.js'
import type {
  BlockchainMeta,
  RangoClient as LegacyRangoClient,
} from 'rango-sdk'

/**
 * The legacy `rango-sdk` client as the SDK sees it: only the methods it calls.
 * The actions take this, not the whole legacy class, so a fake needs only these methods.
 * `createTransaction`, `checkStatus` and `reportFailure` are for the execution tasks.
 * Internal: not exported from the package entry.
 */
export type LegacyClient = Pick<
  LegacyRangoClient,
  | 'getBestRoute'
  | 'getAllRoutes'
  | 'confirmRoute'
  | 'getBlockchains'
  | 'createTransaction'
  | 'checkStatus'
  | 'reportFailure'
>

/** What the quote methods return: the result in `data`, and what is known about the call in `metadata`. */
export type Result<T, M> = { data: T; metadata: M }

export type RequestOptions = {
  signal?: AbortSignal
}

// What a client caches, one value per slot. Private: read only through the SDK's methods, always as a copy.
export type CacheSchema = {
  // Quotes by request ID, for the last 100 cached.
  quotes: ReadonlyMap<string, CachedQuote>
  // `quotes()` calls by route ID, for the last 10.
  routes: ReadonlyMap<string, CachedRoute>
  // `confirm()`'s results by request ID, for the last 10 confirms, each dropped once `execute()` stores it.
  confirmed: ReadonlyMap<string, ConfirmResult>
  // The blockchain list a destination is checked against, fetched on first need and never refetched.
  blockchains: readonly BlockchainMeta[]
}

// The client's private fields, passed whole to every action as one argument.
export type ClientState = {
  httpClient: LegacyClient
  cache: Cache<CacheSchema>
  /*
   * The client's execution engine, built on the first call and shared by every later one, once its first load is done.
   * With no `execution` config it throws `INVALID_INPUT`.
   */
  executionEngine: () => Promise<ExecutionEngine>
}
