import type {
  ConfirmOptions,
  ExecutionEngine,
  ExecutionHistory,
  ExecutionOptions,
  QuoteResult,
  QuotesOptions,
  QuotesResult,
  SelectedWallets,
} from './actions/mod.js'
import type { RangoClientConfig, ResolvedConfig } from './configs.js'
import type { CacheSchema, ClientState, LegacyClient } from './types.js'
import type { Asset } from 'rango-sdk'

import { RangoClient as LegacyRangoClient } from 'rango-sdk'

import {
  cancelExecution,
  confirmQuote,
  createExecutionEngine,
  deleteExecution,
  fetchQuote,
  fetchQuotes,
  getAllExecutions,
  getExecution,
  pauseExecutions,
  readQuote,
  readQuotes,
  resumeExecutions,
  startOrUnblockExecution,
} from './actions/mod.js'
import { Cache } from './cache/mod.js'
import { resolveConfig } from './configs.js'
import { SdkError, throwSdkError } from './errors/mod.js'

export class RangoClient {
  /**
   * The Executions stored in this browser, each as a `HistoryItem`.
   *
   * @returns `get()`: the Execution's `HistoryItem`, or `undefined` for an unknown request ID. `getAll()`: one
   * `HistoryItem` per Execution the execution engine loaded.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * const item = await client.history.get(requestId) // a HistoryItem, or undefined
   * const items = await client.history.getAll()
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
   */
  readonly history: ExecutionHistory

  readonly #config: ResolvedConfig
  readonly #httpClient: LegacyClient
  readonly #cache: Cache<CacheSchema>
  /*
   * The execution engine's build, started by the first execution call. A failed build is not kept: the next execution
   * call builds again.
   */
  #executionEnginePromise: Promise<ExecutionEngine> | undefined

  /**
   * @param config - Your `apiKey`, a `baseUrl` that defaults to `https://api.rango.exchange`, and the optional
   * `execution` config that `execute()` and the other execution methods need: a `getWallet`, with an optional
   * `emitter` and `pauseOnStart`.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#usage
   */
  constructor(config: RangoClientConfig) {
    this.#config = resolveConfig(config)
    this.#httpClient = new LegacyRangoClient(
      this.#config.apiKey,
      this.#config.baseUrl,
    )
    this.#cache = new Cache()
    this.history = {
      get: async (requestId) => getExecution(this.#state(), requestId),
      getAll: async () => getAllExecutions(this.#state()),
    }
  }

  /**
   * A cached Quote, without a request.
   *
   * It finds a Quote cached by `quote()` or `quotes()`, and runs it through the same checks as a fresh call. The
   * client keeps the last 100 Quotes.
   *
   * @param requestId - The `metadata.requestId` of a `quote()` result or a `quotes()` entry.
   * @returns `data`: the Quote. `metadata`: its `requestId`, the `traceId` of the request that fetched it, and its
   * `warnings`.
   * @throws {@link SdkError} synchronously: `INVALID_INPUT` with `{ field: 'requestId', reason: 'NOT_FOUND' }` when
   * the request ID isn't cached, or the Error of a Quote whose checks fail.
   * @example
   * ```ts
   * const { metadata } = await client.quote(from, to, '1')
   * // Later, without a request:
   * const { data: quote, metadata: { warnings } } = client.quote(metadata.requestId)
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quote
   */
  quote(requestId: string): QuoteResult
  /**
   * The best Quote for a swap, without a wallet.
   *
   * It takes the same arguments as `quotes()`. It doesn't check balances: `INSUFFICIENT_BALANCE` appears only on a
   * confirmed Quote. A successful call caches its Quote by request ID, for `confirm()` and `quote(requestId)`.
   *
   * @returns `data`: the Quote. `metadata`: its `requestId`, the `/routing/best` `traceId` and the `warnings` that
   * apply.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * const { data: quote, metadata } = await client.quote(
   *   { blockchain: 'ETH', symbol: 'ETH', address: null },
   *   {
   *     blockchain: 'BSC',
   *     symbol: 'USDC',
   *     address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
   *   },
   *   '1',
   *   { req: { slippage: '1' } },
   * )
   * const { requestId, warnings } = metadata
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quote
   */
  quote(
    from: Asset,
    to: Asset,
    amount: string,
    options?: QuotesOptions,
  ): Promise<QuoteResult>
  quote(
    ...args:
      | [requestId: string]
      | [from: Asset, to: Asset, amount: string, options?: QuotesOptions]
  ): QuoteResult | Promise<QuoteResult> {
    if (args.length === 1) {
      return readQuote(this.#cache, args[0])
    }
    return fetchQuote(this.#state(), ...args)
  }

  /**
   * The entries of an earlier `quotes()` call, from the cache, without a request.
   *
   * Each entry shows its current cached Quote, run through the same checks as a fresh call. Quotes evicted since
   * are skipped. The client keeps the last 10 route IDs and the last 100 Quotes.
   *
   * @param routeId - The `metadata.routeId` of a result one of this client's `quotes()` calls returned.
   * @returns `data`: one entry per cached Quote, in the server's order. `metadata`: the route ID and the
   * `/routing/bests` trace ID.
   * @throws {@link SdkError} synchronously: `INVALID_INPUT` with `{ field: 'routeId', reason: 'NOT_FOUND' }` when the
   * route ID isn't cached, or none of its Quotes are.
   * @example
   * ```ts
   * const { metadata } = await client.quotes(from, to, '1')
   * // Later, without a request:
   * const { data: entries } = client.quotes(metadata.routeId)
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quotes
   */
  quotes(routeId: string): QuotesResult
  /**
   * Every available Quote for a swap, without a wallet.
   *
   * Each successful call caches its Quotes by request ID, for `confirm()`, and its route ID, for `quotes(routeId)`.
   *
   * @returns `data`: one entry per server result, in the server's order, each with its Quote in `data` and its
   * `requestId`, `warnings`, `scores`, `tags` and any `error` in `metadata`. An entry's `error` is attached, not
   * thrown. `metadata`: the `routeId` and `traceId`.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * const { data: entries, metadata } = await client.quotes(
   *   { blockchain: 'ETH', symbol: 'ETH', address: null },
   *   {
   *     blockchain: 'BSC',
   *     symbol: 'USDC',
   *     address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
   *   },
   *   '1',
   *   { req: { slippage: '1' } },
   * )
   * const usable = entries.filter((entry) => !entry.metadata.error)
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#quotes
   */
  quotes(
    from: Asset,
    to: Asset,
    amount: string,
    options?: QuotesOptions,
  ): Promise<QuotesResult>
  quotes(
    ...args:
      | [routeId: string]
      | [from: Asset, to: Asset, amount: string, options?: QuotesOptions]
  ): QuotesResult | Promise<QuotesResult> {
    if (args.length === 1) {
      return readQuotes(this.#cache, args[0])
    }
    return fetchQuotes(this.#state(), ...args)
  }

  /**
   * Confirms the cached Quote with this request ID for the user's wallets, and returns the confirmed Quote.
   *
   * A set `req.destination` is checked against the cached blockchain list, fetched on first need. The server is
   * called even when the cached Quote's own checks fail. A confirm whose checks pass replaces the cached Quote, so
   * `quote(requestId)` and `quotes(routeId)` show it, and keeps its Route for `execute()`, for the last 10 confirms;
   * confirming the same Quote again replaces both. A confirm that fails its checks stores nothing.
   *
   * @param requestId - The `metadata.requestId` of a `quote()` result or a `quotes()` entry. The client keeps the
   * last 100 Quotes.
   * @returns `data`: the confirmed Quote. `metadata`: its `requestId`, the confirm's `traceId` and the `warnings`
   * that apply, ending with `QUOTE_CONFIRMED`, whose `originalData` holds the first fetch's values.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * const chosen = entries.find((entry) => !entry.metadata.error)
   * const selectedWallets = {
   *   ETH: { address: '0x...', walletId: 'metamask' },
   *   BSC: { address: '0x...', walletId: 'metamask' },
   * }
   * const { data: quote, metadata: { requestId, warnings } } = await client.confirm(
   *   chosen.metadata.requestId,
   *   selectedWallets,
   * )
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#confirm
   */
  async confirm(
    requestId: string,
    selectedWallets: SelectedWallets,
    options?: ConfirmOptions,
  ): Promise<QuoteResult> {
    return confirmQuote(this.#state(), requestId, selectedWallets, options)
  }

  /**
   * Runs the latest confirm of a Quote to its end, or unblocks its stored Execution.
   *
   * @param requestId - The `metadata.requestId` of a `confirm()` result, or the request ID of a stored Execution.
   * @returns Once the Execution is stored and its first task has started.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * await client.execute(requestId, {
   *   transactionOptions: {
   *     slippage: '1',
   *     validations: { balance: true, fee: true },
   *   },
   * })
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#execute
   */
  async execute(requestId: string, options?: ExecutionOptions): Promise<void> {
    return startOrUnblockExecution(this.#state(), requestId, options)
  }

  /**
   * Ends a `PENDING`, `RUNNING` or `BLOCKED` Execution `CANCELED`, with a `USER_CANCEL` failure.
   *
   * @returns Once the cancel is stored.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * await client.cancel(requestId)
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#cancel
   */
  async cancel(requestId: string): Promise<void> {
    return cancelExecution(this.#state(), requestId)
  }

  /**
   * Removes an ended Execution (`SUCCESS`, `FAILED` or `CANCELED`) from storage.
   *
   * @returns Once it's gone from `history`.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * await client.delete(requestId)
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#delete
   */
  async delete(requestId: string): Promise<void> {
    return deleteExecution(this.#state(), requestId)
  }

  /**
   * Pauses this client's Executions, in a tab that isn't the active tab.
   *
   * @returns Once the execution engine is built and paused.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * await (isActiveTab ? client.resume() : client.pause()) // at mount
   * onElectionChange((isActive) => (isActive ? client.resume() : client.pause()))
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#pause-and-resume
   */
  async pause(): Promise<void> {
    return pauseExecutions(this.#state())
  }

  /**
   * Resumes this client's Executions, in the active tab.
   *
   * @returns Once the execution engine is built and resumed.
   * @throws {@link SdkError}
   * @example
   * ```ts
   * await (isActiveTab ? client.resume() : client.pause()) // at mount
   * onElectionChange((isActive) => (isActive ? client.resume() : client.pause()))
   * ```
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#pause-and-resume
   */
  async resume(): Promise<void> {
    return resumeExecutions(this.#state())
  }

  #state(): ClientState {
    return {
      httpClient: this.#httpClient,
      cache: this.#cache,
      executionEngine: this.#executionEngine.bind(this),
    }
  }

  /*
   * Built by the first execution call, with core loaded only then, and shared by the calls made while it is in
   * flight. A failed build is not kept: the calls waiting on it get its error, and the next execution call builds
   * again.
   */
  async #executionEngine(): Promise<ExecutionEngine> {
    if (this.#config.execution === undefined) {
      throw new SdkError(
        'INVALID_INPUT',
        'Execution needs an `execution` config.',
        {
          metadata: { field: 'execution', reason: 'MISSING' },
        },
      )
    }
    if (this.#executionEnginePromise) {
      return this.#executionEnginePromise
    }
    this.#executionEnginePromise = createExecutionEngine(
      this.#config.execution,
      this.#httpClient,
      this.#cache,
    ).catch((cause: unknown) => throwSdkError(cause))
    this.#executionEnginePromise.catch(() => {
      this.#executionEnginePromise = undefined
    })
    return this.#executionEnginePromise
  }
}
