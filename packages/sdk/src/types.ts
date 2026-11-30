import type {
  CachedQuote,
  ExecutionEngine,
  Route,
  RouteMetadata,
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

/**
 * The `{ data, metadata }` shape the quote methods return.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#methods
 */
export type Result<T, M> = { data: T; metadata: M }

// Private: read only through the SDK's methods, which never return a cached object itself.
export type CacheSchema = {
  quotes: ReadonlyMap<string, CachedQuote>
  routes: ReadonlyMap<string, RouteMetadata>
  // Each is dropped once execute() stores it.
  confirmed: ReadonlyMap<string, Route>
  // Never refetched.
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
