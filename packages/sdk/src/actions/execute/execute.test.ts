import type { EvmInfo, EvmNamespace } from '../../../tests/support.js'
import type * as Sdk from '../../mod.js'
import type { Transaction } from 'rango-sdk'
import type {
  APIErrorCode,
  TransactionPrerequisite,
  TransactionType,
} from 'rango-types'

import * as FakeIndexedDB from 'fake-indexeddb'
import * as LegacySdk from 'rango-sdk'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  test,
  vi,
} from 'vitest'

import {
  cacheQuote,
  createClient,
  createExecutionClient,
  DESTINATION,
  ETH,
  evmApproveTx,
  evmBlockchains,
  EXECUTION_OPTIONS,
  expectSdkError,
  hang,
  historyOf,
  httpClient,
  indexedDBPersistor,
  loadSdk,
  memoryPersistor,
  recordingNamespaces,
  resetHttpClient,
  scriptCreateTransaction,
  settle,
  stubWindow,
  succeeded,
  swap,
  USDC,
  validationStatus,
} from '../../../tests/support.js'

const SELECTED_WALLETS = {
  ETH: { address: '0xfrom', walletId: 'metamask' },
  BSC: { address: '0xto', walletId: 'trust' },
}

const routeResult = {
  requestId: 'request-1',
  requestAmount: '1',
  from: ETH,
  to: USDC,
  result: {
    outputAmount: '3000',
    resultType: LegacySdk.RoutingResultType.OK,
    swaps: [swap()],
  },
  validationStatus,
  diagnosisMessages: [],
  missingBlockchains: [],
  walletNotSupportingFromBlockchain: false,
}

// An `evm` namespace with only its required methods.
function minimalWallet() {
  return {
    signAndSend: vi.fn(async () => ({ hash: '0xhash' })),
    getAccount: vi.fn(async () => '0xfrom'),
    getChainId: vi.fn(async () => '0x1'),
    switchChain: vi.fn(async () => undefined),
    getAllowance: vi.fn(async () => null),
    buildTransaction: vi.fn(async () => evmApproveTx()),
    getTransactionInfo: vi.fn(async (): Promise<EvmInfo> => 'pending'),
    signTypedData: vi.fn(async () => '0xsignature'),
  } satisfies EvmNamespace
}

/*
 * A fresh fake IndexedDB, with the `IDB*` classes core's `idb` checks results against, as `fake-indexeddb/auto` sets
 * them: imported here, it would break the tests that check Node has no IndexedDB. `vi.unstubAllGlobals()` removes it.
 */
function stubIndexedDB(): void {
  vi.stubGlobal('indexedDB', new FakeIndexedDB.IDBFactory())
  for (const [name, value] of Object.entries(FakeIndexedDB)) {
    if (name.startsWith('IDB')) {
      vi.stubGlobal(name, value)
    }
  }
}

class ClassPersistor implements Sdk.ExecutionPersistor {
  readonly rows = new Map<string, Sdk.PersistedExecution>()

  async add(data: Sdk.PersistedExecution): Promise<void> {
    if (!this.rows.has(data.id)) {
      this.rows.set(data.id, structuredClone(data))
    }
  }

  async update(
    id: string,
    data: Partial<Sdk.PersistedExecution>,
  ): Promise<void> {
    const existing = this.rows.get(id)
    if (existing !== undefined) {
      this.rows.set(id, { ...existing, ...structuredClone(data) })
    }
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id)
  }

  async getAll(): Promise<Sdk.PersistedExecution[]> {
    return [...this.rows.values()].map((row) => structuredClone(row))
  }
}

// Each execution method, and what `history.get('request-1')` answers after it on a client with no wallet.
const calls: [
  string,
  (client: Sdk.RangoClient) => Promise<unknown>,
  Sdk.HistoryItem['_queue']['status'] | undefined,
][] = [
  [
    'execute() with options',
    async (client) => client.execute('request-1', EXECUTION_OPTIONS),
    'FAILED',
  ],
  ['cancel()', async (client) => client.cancel('request-1'), undefined],
  [
    'history.get()',
    async (client) => client.history.get('request-1'),
    undefined,
  ],
  ['history.getAll()', async (client) => client.history.getAll(), undefined],
  ['delete()', async (client) => client.delete('request-1'), undefined],
  ['pause()', async (client) => client.pause(), undefined],
  ['resume()', async (client) => client.resume(), undefined],
]

// A client whose `execution` has every key and a `getWallet` answering no wallet.
async function createClientWithoutWallet(): Promise<Sdk.RangoClient> {
  const { RangoClient } = await loadSdk()
  httpClient.getBlockchains.mockResolvedValue([...evmBlockchains])
  return new RangoClient({
    apiKey: 'test-key',
    execution: {
      getWallet: () => undefined,
      emitter: { emit: vi.fn() },
      pauseOnStart: false,
      persistor: indexedDBPersistor(),
    },
  })
}

describe('the execution keys', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    httpClient.confirmRoute.mockResolvedValue({
      ok: true,
      result: routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
    httpClient.getBestRoute.mockResolvedValue({
      ...routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'indexedDB')
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test.each(calls)(
    'without execution, %s throws INVALID_INPUT with execution MISSING',
    async (_, call) => {
      const client = await createClient(evmBlockchains)

      const error = await expectSdkError(call(client))

      expect(error).toMatchObject({
        type: 'INVALID_INPUT',
        metadata: { field: 'execution', reason: 'MISSING' },
      })
    },
  )

  test.each(calls)(
    'with a getWallet answering no wallet, %s throws nothing',
    async (_, call, status) => {
      stubIndexedDB()
      stubWindow()
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      scriptCreateTransaction()
      const client = await createClientWithoutWallet()
      await cacheQuote(client)
      await client.confirm('request-1', SELECTED_WALLETS)

      await call(client)
      await settle()

      expect((await client.history.get('request-1'))?._queue.status).toBe(
        status,
      )
    },
  )

  test('without execution, quote(), quotes() and confirm() work in Node, which has no IndexedDB', async () => {
    expect('indexedDB' in globalThis).toBe(false)
    const client = await createClient()

    const {
      metadata: { requestId },
    } = await cacheQuote(client)
    const confirmed = await client.confirm(requestId, SELECTED_WALLETS, {
      req: { destination: DESTINATION },
    })
    const quoted = await client.quote(ETH, USDC, '1')

    expect(confirmed.metadata.requestId).toBe('request-1')
    expect(quoted.metadata.requestId).toBe('request-1')
  })

  test('with a persistor whose add rejects, execute() throws REQUEST_FAILED with the rejection as cause, and quoting still works', async () => {
    const rejection = new Error('disk full')
    const memory = memoryPersistor()
    const persistor: Sdk.ExecutionPersistor = {
      ...memory,
      add: vi.fn(memory.add).mockRejectedValueOnce(rejection),
    }
    scriptCreateTransaction()
    httpClient.checkStatus.mockResolvedValue(succeeded)
    const { client, requests, events } = await createExecutionClient(
      undefined,
      evmBlockchains,
      { persistor },
    )
    await cacheQuote(client)
    await client.confirm('request-1', SELECTED_WALLETS)

    const error = await expectSdkError(
      client.execute('request-1', EXECUTION_OPTIONS),
    )

    expect(error).toMatchObject({
      type: 'REQUEST_FAILED',
      message: 'The request failed.',
    })
    expect(error).toHaveProperty('cause', rejection)
    expect(httpClient.createTransaction).not.toHaveBeenCalled()
    expect(requests).toEqual([])
    expect(await client.history.getAll()).toEqual([])
    expect(events).toEqual([])

    const retryWithoutOptions = await expectSdkError(
      client.execute('request-1'),
    )
    expect(retryWithoutOptions).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'options', reason: 'MISSING' },
    })

    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()

    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'SUCCESS',
    )
    expect(httpClient.createTransaction).toHaveBeenCalledTimes(1)

    const {
      metadata: { requestId },
    } = await cacheQuote(client)
    const confirmed = await client.confirm(requestId, SELECTED_WALLETS)
    const quoted = await client.quote(ETH, USDC, '1')
    expect(confirmed.metadata.requestId).toBe('request-1')
    expect(quoted.metadata.requestId).toBe('request-1')
  })

  test('builds with a port that has only the required methods of an evm namespace, calling no port method and touching no IndexedDB', async () => {
    const { RangoClient } = await loadSdk()
    const indexedDB = vi.fn(() => undefined)
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get: indexedDB,
    })
    const wallet = minimalWallet()

    const { client } = await createExecutionClient(
      { wallet: { evm: wallet }, requests: [] },
      evmBlockchains,
      {
        emitter: null,
      },
    )

    expect(client).toBeInstanceOf(RangoClient)
    expect(wallet.signAndSend).not.toHaveBeenCalled()
    expect(wallet.getAccount).not.toHaveBeenCalled()
    expect(wallet.getChainId).not.toHaveBeenCalled()
    expect(indexedDB).not.toHaveBeenCalled()
  })

  test('with an execution of getWallet, emitter and pauseOnStart, quote(), quotes() and confirm() still work, calling no port method and emitting nothing', async () => {
    const wallet = minimalWallet()
    const emitter = { emit: vi.fn() }
    const { client } = await createExecutionClient(
      { wallet: { evm: wallet }, requests: [] },
      [],
      {
        emitter,
        pauseOnStart: true,
      },
    )

    const {
      metadata: { requestId },
    } = await cacheQuote(client)
    const confirmed = await client.confirm(requestId, SELECTED_WALLETS)
    const quoted = await client.quote(ETH, USDC, '1')

    expect(confirmed.metadata.requestId).toBe('request-1')
    expect(quoted.metadata.requestId).toBe('request-1')
    expect(wallet.signAndSend).not.toHaveBeenCalled()
    expect(wallet.getAccount).not.toHaveBeenCalled()
    expect(wallet.getChainId).not.toHaveBeenCalled()
    expect(emitter.emit).not.toHaveBeenCalled()
  })

  test('types the execution methods', async () => {
    const client = await createClient()

    expectTypeOf(client.execute).parameters.toEqualTypeOf<
      [string, (Sdk.ExecutionOptions | undefined)?]
    >()
    expectTypeOf(client.execute).returns.toEqualTypeOf<Promise<void>>()
    expectTypeOf(client.cancel).toEqualTypeOf<
      (requestId: string) => Promise<void>
    >()
    expectTypeOf(client.delete).toEqualTypeOf<
      (requestId: string) => Promise<void>
    >()
    expectTypeOf(client.pause).toEqualTypeOf<() => Promise<void>>()
    expectTypeOf(client.resume).toEqualTypeOf<() => Promise<void>>()
    expectTypeOf(client).not.toHaveProperty('setActive')
    expectTypeOf(client.history).toEqualTypeOf<Sdk.ExecutionHistory>()
    expectTypeOf(client.history.get).returns.toEqualTypeOf<
      Promise<Sdk.HistoryItem | undefined>
    >()
    expectTypeOf(client.history.getAll).returns.toEqualTypeOf<
      Promise<Sdk.HistoryItem[]>
    >()
  })

  test('types ExecutionConfig, the client config’s execution key and ExecutionOptions, and exports no ExecuteOptions, UserOptions or CreateTransactionOptions', () => {
    expectTypeOf<Sdk.RangoClientConfig['execution']>().toEqualTypeOf<
      Sdk.ExecutionConfig | undefined
    >()
    expectTypeOf<Sdk.ExecutionConfig>().toEqualTypeOf<{
      getWallet: Sdk.GetWallet
      emitter?: Sdk.Emitter<Sdk.ExecutionEvents>
      pauseOnStart?: boolean
      persistor: Sdk.ExecutionPersistor
    }>()
    expectTypeOf<undefined>().not.toExtend<Sdk.ExecutionConfig['getWallet']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.ExecutionConfig['persistor']>()
    expectTypeOf<Sdk.ExecutionOptions>().toEqualTypeOf<{
      transactionOptions: {
        slippage: string
        infiniteApprove?: boolean
        validations: { balance: boolean; fee: boolean }
      }
      swapMode?: 'swap' | 'refuel'
      derivationPaths?: { [blockchain: string]: string }
    }>()
    expectTypeOf<
      Sdk.ExecutionRecord['options']
    >().toEqualTypeOf<Sdk.ExecutionOptions>()
    // @ts-expect-error ExecuteOptions is not exported
    expectTypeOf<Sdk.ExecuteOptions>().not.toBeNever()
    // @ts-expect-error UserOptions is not exported
    expectTypeOf<Sdk.UserOptions>().not.toBeNever()
    // @ts-expect-error CreateTransactionOptions is not exported
    expectTypeOf<Sdk.CreateTransactionOptions>().not.toBeNever()
  })

  test('exports the execution types and TransactionType as a value, and neither SignerError nor WalletPortError', async () => {
    const sdk = await loadSdk()

    expect(sdk.TransactionType.EVM).toBe('EVM')
    expect(sdk).not.toHaveProperty('SignerError')
    expect(sdk).not.toHaveProperty('SignerErrorCode')
    expect(sdk).not.toHaveProperty('WalletPortError')
    expectTypeOf<Sdk.Transaction>().toEqualTypeOf<Transaction>()
    expectTypeOf<Sdk.TransactionType>().toEqualTypeOf<TransactionType>()
    expectTypeOf<Sdk.TransactionPrerequisite>().toEqualTypeOf<TransactionPrerequisite>()
    expectTypeOf<Sdk.APIErrorCode>().toEqualTypeOf<APIErrorCode>()
    expectTypeOf<Sdk.HistoryItem>().toEqualTypeOf<{
      _storage: Sdk.ExecutionRecord
      _queue: {
        id: string
        createdAt: number
        status:
          | 'PENDING'
          | 'RUNNING'
          | 'BLOCKED'
          | 'SUCCESS'
          | 'FAILED'
          | 'CANCELED'
        blocked: Sdk.BlockReason | null
      }
    }>()
    // @ts-expect-error ExecutionView is not exported: HistoryItem replaces it
    expectTypeOf<Sdk.ExecutionView>().not.toBeNever()
    expectTypeOf<
      Sdk.ExecutionRecord['transactions'][string]
    >().toEqualTypeOf<Sdk.ExecutionTransaction>()
    expectTypeOf<
      Sdk.ExecutionRecord['failure']
    >().toEqualTypeOf<Sdk.ExecutionFailure | null>()
    expectTypeOf<keyof Sdk.ExecutionTransaction>().toEqualTypeOf<
      'data' | 'step' | 'execution'
    >()
    // @ts-expect-error: there is no stored activity, so no ExecutionActivity export.
    expectTypeOf<Sdk.ExecutionActivity>().toBeNever()
    expectTypeOf<Sdk.ExecutionEvents['routeEvent']>().toEqualTypeOf<{
      event: Sdk.RouteEvent
      view: Sdk.HistoryItem
    }>()
    expectTypeOf<Sdk.ExecutionEvents['stepEvent']>().toEqualTypeOf<{
      event: Sdk.StepEvent
      step: number
      transactionId: string | null
      view: Sdk.HistoryItem
    }>()
    expectTypeOf<
      Sdk.ExecutionEvents['changed']
    >().toEqualTypeOf<Sdk.HistoryItem>()
    expectTypeOf<
      Sdk.ExecutionEvents['stepEvent']['event']
    >().toEqualTypeOf<Sdk.StepEvent>()
    expectTypeOf<keyof Sdk.ExecutionEvents>().toEqualTypeOf<
      'routeEvent' | 'stepEvent' | 'changed' | 'loaded'
    >()
    expectTypeOf<Sdk.ExecutionEvents['loaded']>().toEqualTypeOf<undefined>()
  })

  test('types GetWallet as a query by namespace answering that namespace’s wallet or undefined, and a lookup object fitting it without a cast', () => {
    expectTypeOf<Sdk.Namespace>().toEqualTypeOf<keyof Sdk.WalletByNamespace>()
    expectTypeOf<Sdk.WalletQuery<'evm'>>().toEqualTypeOf<{
      namespace: 'evm'
      blockchain: string
      walletId: string
    }>()
    expectTypeOf<Sdk.GetWallet>().toEqualTypeOf<
      <N extends Sdk.Namespace>(
        query: Sdk.WalletQuery<N>,
      ) => Sdk.WalletByNamespace[N] | undefined
    >()
    const fromAll =
      (wallets: Sdk.WalletByNamespace): Sdk.GetWallet =>
      ({ namespace }) =>
        wallets[namespace]
    const wallets: Partial<Sdk.WalletByNamespace> = {}
    const getWallet: Sdk.GetWallet = ({ namespace }) => wallets[namespace]
    expectTypeOf(fromAll).returns.toEqualTypeOf<Sdk.GetWallet>()
    expectTypeOf(getWallet).toEqualTypeOf<Sdk.GetWallet>()
  })

  test('types WalletByNamespace as nine namespaces, evm and bip122 each one wallet, the Hyperliquid wallet an evm one, each with only the methods the SDK calls for it, no request carrying the blockchain, getTransactionInfo answering the Host judgement on evm and what the chain says elsewhere, and exports no WalletTarget', () => {
    type TxOf<T extends TransactionType> = Extract<Transaction, { type: T }>
    type PrerequisiteOf<T extends TransactionPrerequisite['type']> = Extract<
      TransactionPrerequisite,
      { type: T }
    >
    expectTypeOf<Sdk.WalletByNamespace>().toEqualTypeOf<{
      evm: Sdk.EvmWallet
      tron: Sdk.TronWallet
      xrpl: Sdk.XrplWallet
      stellar: Sdk.StellarWallet
      bip122: Sdk.Bip122Wallet
      solana: Sdk.SolanaWallet
      starknet: Sdk.StarknetWallet
      ton: Sdk.TonWallet
      sui: Sdk.SuiWallet
    }>()
    expectTypeOf<Sdk.SignAndSendResult>().toEqualTypeOf<{
      hash: string
      hashRequiringUpdate?: boolean
    }>()
    expectTypeOf<Sdk.EvmChainDescription>().toEqualTypeOf<{
      chainName: string
      nativeCurrency: { name: string; symbol: string; decimals: number }
      rpcUrls: string[]
      blockExplorerUrls: string[]
    }>()
    expectTypeOf<Sdk.EvmWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      getChainId(): Promise<string | null>
      switchChain(req: {
        chainId: string
        chain?: Sdk.EvmChainDescription
      }): Promise<void>
      signAndSend(req: {
        tx: TxOf<TransactionType.EVM>
      }): Promise<Sdk.SignAndSendResult>
      wait?(req: { hash: string; chainId?: string }): Promise<{ hash: string }>
      getAllowance(req: {
        prerequisite: PrerequisiteOf<'EVM_APPROVE'>
      }): Promise<string | null>
      buildTransaction(req: {
        prerequisite: PrerequisiteOf<'EVM_APPROVE'>
      }): Promise<TxOf<TransactionType.EVM>>
      getTransactionInfo(req: {
        hash: string
      }): Promise<'pending' | 'success' | 'failed'>
      signTypedData?(req: {
        typedData: unknown
        chainId: string
      }): Promise<string>
    }>()
    // @ts-expect-error HyperliquidWallet is not exported: an evm wallet signs Hyperliquid actions
    expectTypeOf<Sdk.HyperliquidWallet>().not.toBeNever()
    expectTypeOf<Sdk.TronWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.TRON>
      }): Promise<Sdk.SignAndSendResult>
      getAllowance(req: {
        prerequisite: PrerequisiteOf<'TRON_APPROVE'>
      }): Promise<string | null>
      buildTransaction(req: {
        prerequisite: PrerequisiteOf<'TRON_APPROVE'>
      }): Promise<TxOf<TransactionType.TRON>>
      getTransactionInfo(req: { hash: string }): Promise<{
        blockNumber?: number
        receipt?: { result?: string }
      }>
    }>()
    expectTypeOf<Sdk.XrplWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.XRPL>
      }): Promise<Sdk.SignAndSendResult>
      getTrustline(req: {
        prerequisite: PrerequisiteOf<'XRPL_CHANGE_TRUSTLINE'>
      }): Promise<string | null>
      buildTransaction(req: {
        prerequisite: PrerequisiteOf<'XRPL_CHANGE_TRUSTLINE'>
        limit: string
      }): Promise<TxOf<TransactionType.XRPL>>
      getTransactionInfo(req: { hash: string }): Promise<{
        validated: boolean
        meta?: { TransactionResult: string }
      }>
    }>()
    expectTypeOf<Sdk.StellarWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.STELLAR>
      }): Promise<Sdk.SignAndSendResult>
      getTrustline(req: {
        prerequisite: PrerequisiteOf<'STELLAR_CHANGE_TRUSTLINE'>
      }): Promise<string | null>
      buildTransaction(req: {
        prerequisite: PrerequisiteOf<'STELLAR_CHANGE_TRUSTLINE'>
        limit: string
      }): Promise<TxOf<TransactionType.STELLAR>>
    }>()
    expectTypeOf<Sdk.Bip122Wallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.TRANSFER>
      }): Promise<Sdk.SignAndSendResult>
    }>()
    expectTypeOf<Sdk.SolanaWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.SOLANA>
      }): Promise<Sdk.SignAndSendResult>
    }>()
    expectTypeOf<Sdk.StarknetWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.STARKNET>
      }): Promise<Sdk.SignAndSendResult>
    }>()
    expectTypeOf<Sdk.TonWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.TON>
      }): Promise<Sdk.SignAndSendResult>
    }>()
    expectTypeOf<Sdk.SuiWallet>().toEqualTypeOf<{
      getAccount(): Promise<string | null>
      signAndSend(req: {
        tx: TxOf<TransactionType.SUI>
      }): Promise<Sdk.SignAndSendResult>
    }>()
    // wait and signTypedData are optional: switchChain is required on evm.
    expectTypeOf<undefined>().toExtend<Sdk.EvmWallet['wait']>()
    expectTypeOf<undefined>().toExtend<Sdk.EvmWallet['signTypedData']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.EvmWallet['switchChain']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.EvmWallet['signAndSend']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.EvmWallet['getAllowance']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.EvmWallet['buildTransaction']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.TronWallet['buildTransaction']>()
    expectTypeOf<undefined>().not.toExtend<Sdk.XrplWallet['buildTransaction']>()
    // @ts-expect-error WalletTarget is not exported: no request carries an address
    expectTypeOf<Sdk.WalletTarget>().not.toBeNever()
    // @ts-expect-error there is no cosmos namespace
    expectTypeOf<Sdk.WalletByNamespace['cosmos']>().not.toBeNever()
  })

  test('narrows an INVALID_INPUT error on options to MISSING, on a client with no wallet', async () => {
    stubIndexedDB()
    const client = await createClientWithoutWallet()
    await cacheQuote(client)
    await client.confirm('request-1', SELECTED_WALLETS)

    const error = await client.execute('request-1').catch((e: unknown) => e)

    const { SdkError } = await loadSdk()
    if (!(error instanceof SdkError) || error.type !== 'INVALID_INPUT') {
      throw new Error('expected an INVALID_INPUT SdkError')
    }
    if (error.metadata.field === 'options') {
      expectTypeOf(error.metadata.reason).toEqualTypeOf<'MISSING'>()
    }
    expect(error.metadata.field).toBe('options')
  })
})

describe('the persistor', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    scriptCreateTransaction()
    httpClient.confirmRoute.mockResolvedValue({
      ok: true,
      result: routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
    httpClient.getBestRoute.mockResolvedValue({
      ...routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /*
   * A client over `persistor` whose Execution of `request-1` waits on a sign that never settles, so what the persistor
   * holds stops changing.
   */
  async function executeOver(persistor: Sdk.ExecutionPersistor) {
    const port = recordingNamespaces()
    port.wallet.evm.signAndSend.mockImplementation(hang)
    const { client } = await createExecutionClient(port, evmBlockchains, {
      persistor,
    })
    await cacheQuote(client)
    await client.confirm('request-1', SELECTED_WALLETS)
    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()
    return client
  }

  async function runToEnd(persistor: Sdk.ExecutionPersistor) {
    httpClient.checkStatus.mockResolvedValue(succeeded)
    const { client } = await createExecutionClient(undefined, evmBlockchains, {
      persistor,
    })
    await cacheQuote(client)
    await client.confirm('request-1', SELECTED_WALLETS)
    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()
    return client
  }

  test.each<[string, Sdk.ExecutionPersistor['update']]>([
    ['rejects', async () => Promise.reject(new Error('disk full'))],
    [
      'throws',
      () => {
        throw new Error('disk full')
      },
    ],
  ])(
    'with a persistor whose update %s, an Execution runs to SUCCESS with no unhandled rejection',
    async (_, failingUpdate) => {
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      try {
        const client = await runToEnd({
          ...memoryPersistor(),
          update: failingUpdate,
        })

        expect((await client.history.get('request-1'))?._queue.status).toBe(
          'SUCCESS',
        )
        expect(unhandled).not.toHaveBeenCalled()
      } finally {
        process.off('unhandledRejection', unhandled)
      }
    },
  )

  test('a class instance works as the persistor, its methods called on it', async () => {
    const persistor = new ClassPersistor()

    const client = await runToEnd(persistor)

    expect(persistor.rows.get('request-1')?.status).toBe('SUCCESS')
    await client.delete('request-1')
    expect(persistor.rows.size).toBe(0)
  })

  test('execute() saves the Execution through the Host’s persistor, with the Execution record as its storage', async () => {
    const persistor = memoryPersistor()

    const client = await executeOver(persistor)

    const stored = await client.history.get('request-1')
    const adds = persistor.calls.filter(([method]) => method === 'add')
    expect(adds).toEqual([
      [
        'add',
        expect.objectContaining({
          id: 'request-1',
          createdAt: stored?._queue.createdAt,
          storage: {
            data: stored?._storage.data,
            options: EXECUTION_OPTIONS,
            transactions: {},
            finishedSwapSteps: 0,
            failure: null,
            finishedAt: null,
          },
        }),
      ],
    ])
    expect(persistor.rows.get('request-1')?.storage).toEqual(stored?._storage)
    expectTypeOf(persistor.add)
      .parameter(0)
      .toEqualTypeOf<Sdk.PersistedExecution>()
    expectTypeOf<
      Sdk.PersistedExecution['storage']
    >().toEqualTypeOf<Sdk.ExecutionRecord>()
  })

  test('a new client over the same persistor loads its Executions through getAll, and history shows them', async () => {
    const persistor = memoryPersistor()
    const client = await executeOver(persistor)
    const before = await client.history.get('request-1')
    vi.resetModules()
    resetHttpClient()
    persistor.calls.length = 0

    // Built paused, so the loaded Execution doesn't run on and change.
    stubWindow()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { client: reloaded } = await createExecutionClient(
      undefined,
      evmBlockchains,
      { persistor, pauseOnStart: true },
    )
    const history = await reloaded.history.getAll()

    expect(persistor.calls).toContainEqual(['getAll'])
    expect(history).toHaveLength(1)
    expect(history[0]?._queue.id).toBe('request-1')
    expect(history[0]?._storage).toEqual(before?._storage)
  })
})

describe('derivationPaths', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    scriptCreateTransaction()
    httpClient.confirmRoute.mockResolvedValue({
      ok: true,
      result: routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
    httpClient.getBestRoute.mockResolvedValue({
      ...routeResult,
      error: null,
      errorCode: null,
      traceId: null,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  // A client over a memory persistor whose sign never settles, with `request-1` confirmed for SELECTED_WALLETS.
  async function confirmedOver(
    persistor: Sdk.ExecutionPersistor,
    options: { pauseOnStart?: boolean } = {},
  ) {
    const port = recordingNamespaces()
    port.wallet.evm.signAndSend.mockImplementation(hang)
    const execution = await createExecutionClient(port, evmBlockchains, {
      persistor,
      ...options,
    })
    await cacheQuote(execution.client)
    await execution.client.confirm('request-1', SELECTED_WALLETS)
    return execution
  }

  test('a key the confirmed Route has no selected wallet for throws INVALID_INPUT NOT_SELECTED with the key, storing and creating nothing and keeping the Route', async () => {
    const persistor = memoryPersistor()
    const { client, requests } = await confirmedOver(persistor)

    const error = await expectSdkError(
      client.execute('request-1', {
        ...EXECUTION_OPTIONS,
        derivationPaths: { ETH: "m/44'/60'/0'/0/1", SOLANA: "m/44'/501'/0'" },
      }),
    )
    await settle()

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      message:
        '`derivationPaths` has a key, `SOLANA`, that the confirmed route has no selected wallet for.',
      metadata: {
        field: 'derivationPaths',
        reason: 'NOT_SELECTED',
        key: 'SOLANA',
      },
    })
    expect(persistor.calls.filter(([method]) => method === 'add')).toEqual([])
    expect(await client.history.getAll()).toEqual([])
    expect(httpClient.createTransaction).not.toHaveBeenCalled()
    expect(requests).toEqual([])
    // The Route is still confirmed: the same request ID runs with valid options.
    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()
    expect((await historyOf(client))?._queue.status).toBe('RUNNING')
  })

  test('a subset of the selected wallets’ keys is accepted and stored on the record as given', async () => {
    const persistor = memoryPersistor()
    const { client } = await confirmedOver(persistor)
    const options: Sdk.ExecutionOptions = {
      ...EXECUTION_OPTIONS,
      derivationPaths: { BSC: "m/44'/60'/1'/0/0" },
    }

    await client.execute('request-1', options)
    await settle()

    const stored = await historyOf(client)
    expect(stored?._storage.options).toEqual(options)
    expect(persistor.rows.get('request-1')?.storage.options).toEqual(options)
  })

  test('is checked before CLIENT_PAUSED', async () => {
    stubWindow()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { client } = await confirmedOver(memoryPersistor(), {
      pauseOnStart: true,
    })

    const error = await expectSdkError(
      client.execute('request-1', {
        ...EXECUTION_OPTIONS,
        derivationPaths: { TRON: "m/44'/195'/0'/0/0" },
      }),
    )

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: {
        field: 'derivationPaths',
        reason: 'NOT_SELECTED',
        key: 'TRON',
      },
    })
  })
})
