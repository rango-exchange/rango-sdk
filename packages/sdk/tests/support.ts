// Shared support for the SDK's tests: the hoisted `httpClient` mock, `loadSdk()`, fixture builders and the SdkError assertion. Test-only: not published.
import type * as Sdk from '../src/mod.js'
import type { LegacyClient } from '../src/types.js'
import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'
import type { Mock } from 'vitest'

import { WalletPortError } from '@rango-dev/sdk-wallet-port-error'
import * as FakeIndexedDB from 'fake-indexeddb'
import { openDB } from 'idb'
import * as LegacySdk from 'rango-sdk'
import { expect, vi } from 'vitest'

/*
 * One fake per method of the legacy seam, and each legacy client built, with its constructor arguments, in build order.
 * A plain const, not `vi.hoisted`: a module can't export a hoisted variable, and the mock below reads it only when a legacy client is built.
 */
const clients: unknown[] = []
const constructorArgs: unknown[][] = []
const methods = {
  getBestRoute: vi.fn(),
  getAllRoutes: vi.fn(),
  confirmRoute: vi.fn(),
  getBlockchains: vi.fn(),
  createTransaction: vi.fn(),
  checkStatus: vi.fn(),
  reportFailure: vi.fn(),
} satisfies Record<keyof LegacyClient, Mock>
export const httpClient = { clients, constructorArgs, ...methods }

vi.mock('rango-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof LegacySdk>()),
  RangoClient: class {
    getBestRoute = httpClient.getBestRoute
    getAllRoutes = httpClient.getAllRoutes
    confirmRoute = httpClient.confirmRoute
    getBlockchains = httpClient.getBlockchains
    createTransaction = httpClient.createTransaction
    checkStatus = httpClient.checkStatus
    reportFailure = httpClient.reportFailure
    constructor(...args: unknown[]) {
      httpClient.clients.push(this)
      httpClient.constructorArgs.push(args)
    }
  },
}))

// Resets every fake and forgets the legacy clients built so far.
export function resetHttpClient(): void {
  httpClient.clients.length = 0
  httpClient.constructorArgs.length = 0
  httpClient.getBestRoute.mockReset()
  httpClient.getAllRoutes.mockReset()
  httpClient.confirmRoute.mockReset()
  httpClient.getBlockchains.mockReset()
  httpClient.createTransaction.mockReset()
  httpClient.checkStatus.mockReset()
  httpClient.reportFailure.mockReset()
}

// The constructor arguments of the legacy client each call of `method` was made on, in call order.
export function clientArgsOf(method: Mock): (unknown[] | undefined)[] {
  return method.mock.contexts.map(
    (client) => httpClient.constructorArgs[httpClient.clients.indexOf(client)],
  )
}

export async function loadSdk(): Promise<typeof Sdk> {
  return import('../src/mod.js')
}

export const ETH = { blockchain: 'ETH', symbol: 'ETH', address: null }
export const USDC = {
  blockchain: 'BSC',
  symbol: 'USDC',
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
}

export const DESTINATION = '0x000000000000000000000000000000000000dead'

export function swap(overrides: Partial<Sdk.SwapResult> = {}): Sdk.SwapResult {
  const asset = {
    blockchain: 'ETH',
    address: null,
    symbol: 'ETH',
    logo: '',
    blockchainLogo: '',
    decimals: 18,
    usdPrice: 3000,
  }
  return {
    swapperId: 'Across',
    swapperLogo: '',
    swapperType: 'BRIDGE',
    swapChainType: 'INTER_CHAIN',
    from: asset,
    to: { ...asset, blockchain: 'BSC', symbol: 'USDC', usdPrice: 1 },
    toAmount: '3000',
    fromAmount: '1',
    fromAmountMaxValue: '10',
    fromAmountMinValue: '0.1',
    fromAmountPrecision: null,
    fromAmountRestrictionType: 'EXCLUSIVE',
    routes: null,
    internalSwaps: null,
    fee: [],
    estimatedTimeInSeconds: 60,
    timeStat: null,
    includesDestinationTx: false,
    maxRequiredSign: 1,
    recommendedSlippage: { error: false, slippage: '0.5' },
    warnings: [],
    ...overrides,
  }
}

export const validationStatus: Sdk.BlockchainValidationStatus[] = [
  {
    blockchain: 'ETH',
    wallets: [
      {
        address: '0xfrom',
        addressIsValid: true,
        requiredAssets: [],
        validResult: true,
      },
    ],
  },
]

export function chain(
  name: string,
  addressPatterns: string[],
): LegacySdk.BlockchainMeta {
  return {
    type: LegacySdk.TransactionType.TRANSFER,
    name,
    shortName: name,
    displayName: name,
    defaultDecimals: 18,
    feeAssets: [],
    addressPatterns,
    logo: '',
    color: '',
    sort: 0,
    enabled: true,
    chainId: null,
    info: {
      infoType: 'TransferMetaInfo',
      blockExplorerUrls: [],
      addressUrl: '',
      transactionUrl: '',
      tokenUrl: null,
    },
  }
}

export const blockchains = [
  chain('ETH', ['^(0x)[0-9A-Fa-f]{40}$']),
  chain('BSC', ['^(0x)[0-9A-Fa-f]{40}$']),
  chain('ARBITRUM', ['^(0x)[0-9A-Fa-f]{40}$']),
]

// A client whose blockchain list, once fetched, holds these blockchains.
export async function createClient(
  chains: readonly LegacySdk.BlockchainMeta[] = blockchains,
): Promise<Sdk.RangoClient> {
  const { RangoClient } = await loadSdk()
  httpClient.getBlockchains.mockResolvedValue([...chains])
  return new RangoClient({ apiKey: 'test-key' })
}

export type QuoteOverrides = Partial<
  Pick<
    LegacySdk.MultiRouteSimulationResult,
    'requestId' | 'outputAmount' | 'swaps'
  > &
    Pick<LegacySdk.MultiRouteResponse, 'requestAmount' | 'to' | 'routeId'>
>

// A `getAllRoutes` response holding one Quote.
export function quotesResponse(
  overrides: QuoteOverrides = {},
): LegacySdk.MultiRouteResponse {
  return {
    from: ETH,
    to: overrides.to ?? USDC,
    requestAmount: overrides.requestAmount ?? '1',
    routeId: overrides.routeId ?? 'route-1',
    results: [
      {
        requestId: overrides.requestId ?? 'request-1',
        outputAmount: overrides.outputAmount ?? '3000',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: overrides.swaps ?? [swap()],
        scores: [],
        tags: [],
        missingBlockchains: [],
        walletNotSupportingFromBlockchain: false,
      },
    ],
    diagnosisMessages: [],
    error: null,
    errorCode: null,
    traceId: null,
  }
}

// Caches one Quote through `quotes()` and returns its entry; a `null` slippage requests it without one.
export async function cacheQuote(
  client: Sdk.RangoClient,
  overrides: QuoteOverrides = {},
  slippage: string | null = '1.5',
): Promise<Sdk.QuoteEntry> {
  httpClient.getAllRoutes.mockResolvedValueOnce(quotesResponse(overrides))
  const { data } = await client.quotes(
    ETH,
    USDC,
    '1',
    slippage === null ? {} : { req: { slippage } },
  )
  const [entry] = data
  if (!entry) {
    throw new Error('quotes() returned no Quote')
  }
  return entry
}

export const BAD_REQUEST = 400
export const UNAUTHORIZED = 401
export const TOO_MANY_REQUESTS = 429
export const SERVER_ERROR = 500

// What the legacy client rejects with for an HTTP error answer.
export function httpError(status: number, data: unknown) {
  return Object.assign(new Error(`Request failed with ${status}`), {
    response: { status, data },
  })
}

// Awaits a call that should reject, checks the rejection is an SdkError, and returns it.
export async function expectSdkError(promise: Promise<unknown>) {
  const { SdkError } = await loadSdk()
  const error = await promise.catch((e: unknown) => e)
  expect(error).toBeInstanceOf(SdkError)
  expect(error).toBeInstanceOf(Error)
  expect(error).toHaveProperty('name', 'SdkError')
  return error
}

// The execution harness: an EVM chain, scripted transactions and status answers, a recording port and emitter.

export function evmChain(
  name: string,
  chainId: string,
): LegacySdk.BlockchainMeta {
  return {
    ...chain(name, ['^(0x)[0-9A-Fa-f]{40}$']),
    type: LegacySdk.TransactionType.EVM,
    chainId,
    info: {
      infoType: 'EvmMetaInfo',
      chainName: name,
      nativeCurrency: { name, symbol: name, decimals: 18 },
      rpcUrls: [],
      enableGasV2: false,
      blockExplorerUrls: [],
      addressUrl: '',
      transactionUrl: '',
      tokenUrl: null,
    },
  }
}

export function evmTx(
  overrides: Partial<LegacySdk.EvmTransaction> = {},
): LegacySdk.EvmTransaction {
  return {
    type: LegacySdk.TransactionType.EVM,
    blockChain: 'ETH',
    prerequisites: [],
    isApprovalTx: false,
    from: '0xfrom',
    to: '0xcontract',
    data: '0xdata',
    value: null,
    nonce: null,
    gasLimit: null,
    gasPrice: null,
    maxPriorityFeePerGas: null,
    maxFeePerGas: null,
    ...overrides,
  }
}

// A `/tx/create` answer holding this transaction.
export function createTxResponse(
  transaction: LegacySdk.Transaction = evmTx(),
): LegacySdk.CreateTransactionResponse {
  return { ok: true, error: null, transaction }
}

// A `checkStatus` answer, `running` with nothing set unless overridden.
export function statusResponse(
  overrides: Partial<LegacySdk.TransactionStatusResponse> = {},
): LegacySdk.TransactionStatusResponse {
  return {
    status: LegacySdk.TransactionStatus.RUNNING,
    timestamp: null,
    extraMessage: null,
    outputAmount: null,
    outputToken: null,
    outputType: null,
    newTx: null,
    diagnosisUrl: null,
    explorerUrl: null,
    referrals: null,
    steps: null,
    bridgeExtra: null,
    error: null,
    errorCode: null,
    traceId: null,
    ...overrides,
  }
}

export type EvmApprove = Extract<
  Sdk.TransactionPrerequisite,
  { type: 'EVM_APPROVE' }
>

// An EVM approve of USDT on ETH from the selected wallet, for 1000000.
export function evmApprove(overrides: Partial<EvmApprove> = {}): EvmApprove {
  return {
    type: 'EVM_APPROVE',
    blockChain: 'ETH',
    wallet: '0xfrom',
    token: '0xtoken',
    spender: '0xspender',
    amount: '1000000',
    ...overrides,
  }
}

// The approve the fake port builds: an approval transaction on `to`, the token, from the selected wallet.
export function evmApproveTx(
  overrides: Partial<LegacySdk.EvmTransaction> = {},
): LegacySdk.EvmTransaction {
  return evmTx({
    to: '0xtoken',
    data: '0xapprove',
    isApprovalTx: true,
    ...overrides,
  })
}

// A TRANSFER of BTC from `bc1from` to `bc1to`.
export function transferTx(
  overrides: Partial<LegacySdk.Transfer> = {},
): LegacySdk.Transfer {
  return {
    type: LegacySdk.TransactionType.TRANSFER,
    blockChain: 'BTC',
    prerequisites: [],
    method: 'transfer',
    asset: { blockchain: 'BTC', symbol: 'BTC', address: null, ticker: 'BTC' },
    amount: '100000',
    decimals: 8,
    fromWalletAddress: 'bc1from',
    recipientAddress: 'bc1to',
    memo: null,
    psbt: null,
    ...overrides,
  }
}

// An allowance far above any approve amount.
export const UNLIMITED = '1000000000000000000000000000000000000000'

// A scripted answer that rejects with `reason`, for a rejection that is not an Error.
export class Rejection {
  constructor(readonly reason: unknown) {}
}

// Answers each call with the next of `answers`, then the last one: an Error or a `Rejection` rejects.
function scripted<T>(
  answers: readonly (T | Error | Rejection)[],
): () => Promise<T> {
  const queue = [...answers]
  return async () => {
    const answer = queue.length > 1 ? queue.shift() : queue[0]
    if (answer === undefined) {
      throw new Error('No scripted answer')
    }
    if (answer instanceof Error) {
      throw answer
    }
    if (answer instanceof Rejection) {
      throw answer.reason
    }
    return answer
  }
}

// What a Prerequisite is for: an approve's token, or a trustline's currency or asset code.
function assetOf(prerequisite: Sdk.TransactionPrerequisite): string {
  switch (prerequisite.type) {
    case 'XRPL_CHANGE_TRUSTLINE':
      return prerequisite.currency
    case 'STELLAR_CHANGE_TRUSTLINE':
      return prerequisite.code
    case 'EVM_APPROVE':
    case 'TRON_APPROVE':
      return prerequisite.token
  }
}

// A readable name for a signed transaction: an XRPL one by its `TransactionType`, a Stellar one by its first operation.
function txOf(tx: LegacySdk.Transaction): string {
  if (tx.type === LegacySdk.TransactionType.XRPL) {
    return `signAndSend:${tx.data.TransactionType}`
  }
  if (tx.type === LegacySdk.TransactionType.STELLAR) {
    return `signAndSend:${tx.data.operationsXdrBase64[0] ?? ''}`
  }
  if ('to' in tx) {
    return `signAndSend:${tx.to}`
  }
  return 'txID' in tx ? `signAndSend:${tx.txID}` : 'sign'
}

/*
 * A readable name for a namespace request: the token or trustline asset read or built for, the transaction signed
 * (`txOf`), or the hash whose info is read (`info:`).
 */
export function callOf(request: NamespaceRequest): string {
  switch (request[1]) {
    case 'signAndSend':
      return txOf(request[2].tx)
    case 'getAllowance':
    case 'getTrustline':
      return `read:${assetOf(request[2].prerequisite)}`
    case 'buildTransaction':
      return `build:${assetOf(request[2].prerequisite)}`
    case 'getTransactionInfo':
      return `info:${request[2].hash}`
    case 'getAccount':
    case 'getChainId':
    case 'switchChain':
    case 'wait':
    case 'signTypedData':
      return request[1]
  }
}

// The `signAndSend` requests, in call order.
export function signsOf(
  requests: NamespaceRequest[],
): Extract<NamespaceRequest, [RecordedLabel, 'signAndSend', unknown]>[2][] {
  return requests.flatMap((request) =>
    request[1] === 'signAndSend' ? [request[2]] : [],
  )
}

// What a WalletPort method rejects with: a real `WalletPortError` of `type`, with `message` and `metadata.detail`.
export function walletPortError(
  type: WalletPortErrorType,
  message = 'Wallet said no',
  detail?: string,
): WalletPortError {
  return new WalletPortError(
    type,
    message,
    detail === undefined ? {} : { metadata: { detail } },
  )
}

/*
 * What a Prerequisite's read or build rejects with, and the failure stored for it: whatever it is, it fails
 * `CLIENT_UNEXPECTED_BEHAVIOUR` with the path's `fixed` message and no detail, reported.
 */
export function portRejections(
  fixed: string,
): [string, Error | Rejection, PrerequisiteFailure][] {
  const failure: PrerequisiteFailure = {
    reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
    message: fixed,
    detail: null,
  }
  return [
    ['a WalletPortError', walletPortError('SIGN_TX_ERROR'), failure],
    ['a plain Error', new Error('RPC down'), failure],
    ['null', new Rejection(null), failure],
  ]
}

// A recorded event that carries a `HistoryItem`: every one but `loaded`.
export type RecordedEvent =
  | ['routeEvent', Sdk.ExecutionEvents['routeEvent']]
  | ['stepEvent', Sdk.ExecutionEvents['stepEvent']]
  | ['changed', Sdk.ExecutionEvents['changed']]

/*
 * An emitter that records every event, copied when emitted, so each keeps the `HistoryItem` it was sent with.
 * `events` holds the events with a `HistoryItem`; `all` holds every event in order, `loaded` included.
 */
export function recordingEmitter() {
  const events: RecordedEvent[] = []
  const all: (RecordedEvent | ['loaded', undefined])[] = []
  const record = (event: RecordedEvent): void => {
    events.push(event)
    all.push(event)
  }
  const sinks: {
    [K in keyof Sdk.ExecutionEvents]: (event: Sdk.ExecutionEvents[K]) => void
  } = {
    routeEvent: (event) => record(['routeEvent', event]),
    stepEvent: (event) => record(['stepEvent', event]),
    changed: (event) => record(['changed', event]),
    loaded: (event) => all.push(['loaded', event]),
  }
  const emitter: Sdk.Emitter<Sdk.ExecutionEvents> = {
    emit(type, event) {
      sinks[type](structuredClone(event))
    },
  }
  return { emitter, events, all }
}

const SETTLE_ROUNDS = 50

// Lets IndexedDB and the queue run every pending step, without moving the fake clock.
export async function settle(rounds = SETTLE_ROUNDS): Promise<void> {
  for (let round = 0; round < rounds; round += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve)
    })
  }
}

// Moves the fake clock and runs every step it releases.
export async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  await settle()
}

export const evmBlockchains = [evmChain('ETH', '0x1'), evmChain('BSC', '0x38')]

// The ETH chain description an EVM switch carries, from the default Blockchain list.
export const DEFAULT_ETH_CHAIN_DESCRIPTION: Sdk.EvmChainDescription = {
  chainName: 'ETH',
  nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
  rpcUrls: [],
  blockExplorerUrls: [],
}
// What a Blockchain list may describe beyond the default ETH.
export const MAINNET_ETH_CHAIN_DESCRIPTION = {
  chainName: 'Ethereum Mainnet',
  rpcUrls: ['https://rpc.example'],
  blockExplorerUrls: ['https://explorer.example'],
}

// `meta` with an explorer: this `info.transactionUrl`, the template a stored hash's link is built from.
export function linkedChain(
  meta: LegacySdk.BlockchainMeta,
  transactionUrl: string,
): LegacySdk.BlockchainMeta {
  const linked = structuredClone(meta)
  if (linked.info !== null) {
    linked.info.transactionUrl = transactionUrl
  }
  return linked
}

// `meta` whose EVM chain info holds this `description`, the chain an EVM switch describes.
export function describedChain(
  meta: LegacySdk.BlockchainMeta,
  description: Partial<Sdk.EvmChainDescription>,
): LegacySdk.BlockchainMeta {
  const described = structuredClone(meta)
  if (described.type === LegacySdk.TransactionType.EVM) {
    described.info = { ...described.info, ...description }
  }
  return described
}

// A promise that never settles: a port or legacy call left hanging, so its client writes nothing more.
export async function hang<T>(): Promise<T> {
  return new Promise<T>(() => undefined)
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

// Resolves an IndexedDB request.
export async function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Opens a factory's `queues-manager` database as core creates it.
export async function openQueues(on: IDBFactory): Promise<IDBDatabase> {
  const request = on.open('queues-manager', 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore('queues', { keyPath: 'id' })
  }
  return done(request)
}

/*
 * idb checks its values against the IDB* classes on `globalThis`, which Node lacks. Only the classes are set: a test
 * still picks the database with `globalThis.indexedDB`, and Node still has no `indexedDB` until one does.
 */
for (const [name, value] of Object.entries(FakeIndexedDB)) {
  if (name.startsWith('IDB') && !(name in globalThis)) {
    Reflect.set(globalThis, name, value)
  }
}

/*
 * The Host's persistor over IndexedDB, keeping each Execution in the `queues` store of the `queues-manager` database
 * that `openQueues` reads. It opens `globalThis.indexedDB` on its first call, so a test can set the factory after
 * building the client.
 */
export function indexedDBPersistor(): Sdk.ExecutionPersistor {
  type Schema = {
    queues: { key: string; value: Sdk.PersistedExecution }
  }
  let opened: ReturnType<typeof openDB<Schema>> | undefined
  const db = async () => {
    opened ??= openDB<Schema>('queues-manager', 1, {
      upgrade(database) {
        database.createObjectStore('queues', { keyPath: 'id' })
      },
    })
    return opened
  }
  return {
    async add(_id, data) {
      await (await db()).add('queues', data)
    },
    async update(id, data) {
      const database = await db()
      const existing = await database.get('queues', id)
      if (existing !== undefined) {
        await database.put('queues', { ...existing, ...data })
      }
    },
    async delete(id) {
      await (await db()).delete('queues', id)
    },
    async getAll() {
      return (await db()).getAll('queues')
    },
  }
}

/*
 * The Host's persistor in memory, with the Executions it holds in `rows` and every call it got, its arguments cloned,
 * in `calls`.
 */
export function memoryPersistor(): Sdk.ExecutionPersistor & {
  rows: Map<string, Sdk.PersistedExecution>
  calls: [keyof Sdk.ExecutionPersistor, ...unknown[]][]
} {
  const rows = new Map<string, Sdk.PersistedExecution>()
  const calls: [keyof Sdk.ExecutionPersistor, ...unknown[]][] = []
  return {
    rows,
    calls,
    async add(id, data) {
      calls.push(['add', id, structuredClone(data)])
      if (!rows.has(id)) {
        rows.set(id, structuredClone(data))
      }
    },
    async update(id, data) {
      calls.push(['update', id, structuredClone(data)])
      const existing = rows.get(id)
      if (existing !== undefined) {
        rows.set(id, { ...existing, ...structuredClone(data) })
      }
    },
    async delete(id) {
      calls.push(['delete', id])
      rows.delete(id)
    },
    async getAll() {
      calls.push(['getAll'])
      return [...rows.values()].map((row) => structuredClone(row))
    },
  }
}

// A page reload: a fresh module graph and `httpClient` mock on this database, so the next client loads what the last stored.
export function reloadOn(on: IDBFactory): void {
  vi.resetModules()
  resetHttpClient()
  globalThis.indexedDB = on
}

/*
 * The client built again after a reload, with a recording port and emitter, resumed as an app does at mount, so
 * every `RUNNING` Execution resumes; then every pending step runs.
 */
export async function resumeExecutions(
  port?: undefined,
  chains?: readonly LegacySdk.BlockchainMeta[],
): Promise<ExecutionClient<ReturnType<typeof recordingNamespaces>>>
export async function resumeExecutions<P extends NamespacePort>(
  port: P,
  chains?: readonly LegacySdk.BlockchainMeta[],
): Promise<ExecutionClient<P>>
export async function resumeExecutions(
  port: NamespacePort = recordingNamespaces(),
  chains: readonly LegacySdk.BlockchainMeta[] = evmBlockchains,
) {
  const execution = await createExecutionClient(port, chains)
  await execution.client.resume()
  await settle()
  return execution
}

// Core's paused Manager syncs storage on `window.setInterval`, which Node lacks: this `window` uses the global timer.
export function stubWindow(): void {
  vi.stubGlobal('window', {
    setInterval: (handler: () => void, ms: number) => setInterval(handler, ms),
  })
}

// The TRON mainnet chain ID, as the Blockchain list writes it.
export const TRON_CHAIN_ID = '0x2b6653dc'

export function tronChain(chainId = TRON_CHAIN_ID): LegacySdk.BlockchainMeta {
  return {
    ...chain('TRON', ['^T[1-9A-HJ-NP-Za-km-z]{33}$']),
    type: LegacySdk.TransactionType.TRON,
    chainId,
    info: {
      infoType: 'EvmMetaInfo',
      chainName: 'TRON',
      nativeCurrency: { name: 'TRX', symbol: 'TRX', decimals: 6 },
      rpcUrls: [],
      enableGasV2: false,
      blockExplorerUrls: [],
      addressUrl: '',
      transactionUrl: '',
      tokenUrl: null,
    },
  }
}

// A TRON transaction from the selected TRON wallet, its ID `main-tx` unless overridden.
export function tronTx(
  overrides: Partial<LegacySdk.TronTransaction> = {},
): LegacySdk.TronTransaction {
  return {
    type: LegacySdk.TransactionType.TRON,
    blockChain: 'TRON',
    prerequisites: [],
    isApprovalTx: false,
    raw_data: null,
    raw_data_hex: '0a02',
    txID: 'main-tx',
    visible: false,
    __payload__: {},
    ...overrides,
  }
}

export type TronApprove = Extract<
  Sdk.TransactionPrerequisite,
  { type: 'TRON_APPROVE' }
>

// A TRON approve of USDT from the selected TRON wallet, for 1000000.
export function tronApprove(overrides: Partial<TronApprove> = {}): TronApprove {
  return {
    type: 'TRON_APPROVE',
    blockChain: 'TRON',
    wallet: 'TXfrom',
    token: '0xtrc20',
    spender: '0xspender',
    amount: '1000000',
    ...overrides,
  }
}

export type XrplTx = Extract<
  LegacySdk.Transaction,
  { type: LegacySdk.TransactionType.XRPL }
>

export function xrplChain(chainId = ''): LegacySdk.BlockchainMeta {
  return {
    ...chain('XRPL', ['^r[1-9A-HJ-NP-Za-km-z]{24,34}$']),
    type: LegacySdk.TransactionType.XRPL,
    chainId,
    info: {
      infoType: 'XRPLMetaInfo',
      blockExplorerUrls: [],
      addressUrl: '',
      transactionUrl: '',
      tokenUrl: null,
    },
  }
}

// An XRPL `Payment` from the selected XRPL wallet.
export function xrplTx(overrides: Partial<XrplTx> = {}): XrplTx {
  return {
    type: LegacySdk.TransactionType.XRPL,
    blockChain: 'XRPL',
    prerequisites: [],
    data: {
      TransactionType: 'Payment',
      Account: 'rXRPLfrom',
      Destination: 'rDestination',
      Amount: '1000000',
    },
    ...overrides,
  }
}

// The `TrustSet` the fake port builds, from the selected XRPL wallet.
export function xrplTrustSetTx(overrides: Partial<XrplTx> = {}): XrplTx {
  return {
    type: LegacySdk.TransactionType.XRPL,
    blockChain: 'XRPL',
    prerequisites: [],
    data: {
      TransactionType: 'TrustSet',
      Account: 'rXRPLfrom',
      LimitAmount: {
        currency: 'USD',
        issuer: 'rIssuer',
        value: '10000000000000',
      },
    },
    ...overrides,
  }
}

export type XrplTrustline = Extract<
  Sdk.TransactionPrerequisite,
  { type: 'XRPL_CHANGE_TRUSTLINE' }
>

// An XRPL trustline to USD from `rIssuer`, for the selected XRPL wallet.
export function xrplTrustline(
  overrides: Partial<XrplTrustline> = {},
): XrplTrustline {
  return {
    type: 'XRPL_CHANGE_TRUSTLINE',
    blockChain: 'XRPL',
    currency: 'USD',
    issuer: 'rIssuer',
    value: '1000',
    wallet: 'rXRPLfrom',
    ...overrides,
  }
}

export type StellarTx = Extract<
  LegacySdk.Transaction,
  { type: LegacySdk.TransactionType.STELLAR }
>

export function stellarChain(): LegacySdk.BlockchainMeta {
  return {
    ...chain('STELLAR', ['^G[A-Z2-7]{55}$']),
    type: LegacySdk.TransactionType.STELLAR,
    chainId: null,
    info: {
      infoType: 'StellarMetaInfo',
      blockExplorerUrls: [],
      addressUrl: '',
      transactionUrl: '',
      tokenUrl: null,
    },
  }
}

// A Stellar transaction from the selected Stellar wallet, with one operation, `payment-op` unless overridden.
export function stellarTx(
  operation = 'payment-op',
  overrides: Partial<StellarTx> = {},
): StellarTx {
  return {
    type: LegacySdk.TransactionType.STELLAR,
    blockChain: 'STELLAR',
    prerequisites: [],
    data: {
      baseFee: '100',
      preconditions: {
        timeBounds: { minTime: 0, maxTime: 0 },
        ledgerBounds: { minLedger: 0, maxLedger: 0 },
        minSeqNumber: null,
        minSeqAge: null,
        minSeqLedgerGap: null,
        extraSigners: null,
      },
      operationsXdrBase64: [operation],
      memoXdrBase64: null,
    },
    ...overrides,
  }
}

export type StellarTrustline = Extract<
  Sdk.TransactionPrerequisite,
  { type: 'STELLAR_CHANGE_TRUSTLINE' }
>

// A Stellar trustline to USDC from `GISSUER`, for the selected Stellar wallet.
export function stellarTrustline(
  overrides: Partial<StellarTrustline> = {},
): StellarTrustline {
  return {
    type: 'STELLAR_CHANGE_TRUSTLINE',
    blockChain: 'STELLAR',
    code: 'USDC',
    issuer: 'GISSUER',
    value: '11.50',
    wallet: 'GSTELLARFROM',
    ...overrides,
  }
}

// A `confirmRoute` answer for this request, with these swaps and this validation status.
export function confirmResponse(
  requestId: string,
  swaps: Sdk.SwapResult[] = [swap()],
  status: Sdk.BlockchainValidationStatus[] = validationStatus,
): LegacySdk.ConfirmRouteResponse {
  return {
    ok: true,
    result: {
      requestId,
      requestAmount: '1',
      from: ETH,
      to: USDC,
      result: {
        outputAmount: '3000',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps,
      },
      validationStatus: status,
      diagnosisMessages: [],
      missingBlockchains: [],
      walletNotSupportingFromBlockchain: false,
    },
    error: null,
    errorCode: null,
    traceId: null,
  }
}

// The execution client's options: the only place most tests name the keys of the client config's `execution`.
export type ExecutionClientOptions = {
  // The emitter in place of the recording one, or `null` to build with no emitter.
  emitter?: Sdk.Emitter<Sdk.ExecutionEvents> | null
  pauseOnStart?: boolean
  // The persistor in place of a fresh `indexedDBPersistor()`.
  persistor?: Sdk.ExecutionPersistor
}

type ExecutionClient<P extends NamespacePort> = {
  client: Sdk.RangoClient
  events: RecordedEvent[]
  all: (RecordedEvent | ['loaded', undefined])[]
  // Every query `getWallet` got, copied, in call order.
  queries: Sdk.WalletQuery<Sdk.Namespace>[]
} & P

// A namespace's wallet for a blockchain: a map answers its entry, else its `default`.
function onBlockchain<W extends { getAccount: unknown }>(
  wallet: W | WalletsByBlockchain<W> | undefined,
  blockchain: string,
): W | undefined {
  if (wallet === undefined || isSingleWallet(wallet)) {
    return wallet
  }
  return wallet[blockchain] ?? wallet.default
}

function isSingleWallet<W extends { getAccount: unknown }>(
  wallet: W | WalletsByBlockchain<W>,
): wallet is W {
  return typeof wallet.getAccount === 'function'
}

// The distinct queries `getWallet` got, as `namespace:blockchain:walletId`.
export function distinctQueries(
  queries: readonly Sdk.WalletQuery<Sdk.Namespace>[],
): string[] {
  return [
    ...new Set(
      queries.map(
        ({ namespace, blockchain, walletId }) =>
          `${namespace}:${blockchain}:${walletId}`,
      ),
    ),
  ]
}

/*
 * The host's `getWallet` over `port`: it reads `port.wallet` on each call, so a test swaps the wallet by setting it, and
 * answers `evm` and `bip122` by the queried blockchain when they are maps. Records each query in `queries`.
 */
function getWalletOf(
  port: NamespacePort,
  queries: Sdk.WalletQuery<Sdk.Namespace>[],
): Sdk.GetWallet {
  return (query) => {
    queries.push({ ...query })
    const wallets: Partial<Sdk.WalletByNamespace> = {
      ...port.wallet,
      evm: onBlockchain(port.wallet.evm, query.blockchain),
      bip122: onBlockchain(port.wallet.bip122, query.blockchain),
    }
    return wallets[query.namespace]
  }
}

/*
 * A client with `execution.getWallet` answering from this namespace port, by default a recording one, and a
 * recording emitter and an `indexedDBPersistor()` unless `options` replaces them, with these `options` (such as
 * `pauseOnStart`), whose blockchain list holds these blockchains. The port is returned as given, so its mocks keep their types; `events` and `all` stay empty
 * when the emitter is replaced. The only way the tests build a client with a wallet.
 */
export async function createExecutionClient(
  port?: undefined,
  chains?: readonly LegacySdk.BlockchainMeta[],
  options?: ExecutionClientOptions,
): Promise<ExecutionClient<ReturnType<typeof recordingNamespaces>>>
export async function createExecutionClient<P extends NamespacePort>(
  port: P,
  chains?: readonly LegacySdk.BlockchainMeta[],
  options?: ExecutionClientOptions,
): Promise<ExecutionClient<P>>
export async function createExecutionClient(
  port: NamespacePort = recordingNamespaces(),
  chains: readonly LegacySdk.BlockchainMeta[] = evmBlockchains,
  { emitter, persistor, ...options }: ExecutionClientOptions = {},
) {
  const { RangoClient } = await loadSdk()
  httpClient.getBlockchains.mockResolvedValue([...chains])
  const recording = recordingEmitter()
  const queries: Sdk.WalletQuery<Sdk.Namespace>[] = []
  const client = new RangoClient({
    apiKey: 'test-key',
    execution: {
      getWallet: getWalletOf(port, queries),
      ...(emitter === null ? {} : { emitter: emitter ?? recording.emitter }),
      persistor: persistor ?? indexedDBPersistor(),
      ...options,
    },
  })
  return {
    client,
    events: recording.events,
    all: recording.all,
    queries,
    ...port,
  }
}

// The stored Execution, as `history` answers it.
export async function historyOf(
  client: Sdk.RangoClient,
): Promise<Sdk.HistoryItem | undefined> {
  return client.history.get('request-1')
}

// The parts of a failed Prerequisite's stored failure a test checks: its code and message, and its detail if given.
export type PrerequisiteFailure = Pick<
  Sdk.ExecutionFailure,
  'reasonCode' | 'message'
> &
  Partial<Pick<Sdk.ExecutionFailure, 'detail'>>

/*
 * What every failed Prerequisite leaves: the Execution `FAILED` with this failure, its main entry not started and step 1
 * reported with the failure's reason code. Answers the `HistoryItem`, for a caller's own checks.
 */
export async function expectPrerequisiteFailed(
  client: Sdk.RangoClient,
  failure: PrerequisiteFailure,
): Promise<Sdk.HistoryItem | undefined> {
  const view = await historyOf(client)
  expect(view?._queue.status).toBe('FAILED')
  expect(view?._storage.failure).toMatchObject(failure)
  expect(view?._storage.transactions.s1?.execution.status).toBe('not_started')
  expect(httpClient.reportFailure).toHaveBeenCalledWith(
    expect.objectContaining({ step: 1, eventType: failure.reasonCode }),
  )
  return view
}

// A distinct Wallet ID per blockchain, so a report tag with the wrong one shows.
export const SELECTED_WALLETS = {
  ETH: { address: '0xfrom', walletId: 'metamask' },
  BSC: { address: '0xto', walletId: 'trust' },
  TRON: { address: 'TXfrom', walletId: 'tronlink' },
  XRPL: { address: 'rXRPLfrom', walletId: 'xaman' },
  STELLAR: { address: 'GSTELLARFROM', walletId: 'freighter' },
  HYPERLIQUID: { address: '0xhyperliquid', walletId: 'rabby' },
  BTC: { address: 'bc1from', walletId: 'xverse' },
  LTC: { address: 'ltc1from', walletId: 'xverse' },
}
/*
 * What `getAccount` answers by default: each selected wallet's address. A fresh map per call, so a test can change
 * it.
 */
export function activeAccounts(): Record<string, string | null> {
  return {
    ...Object.fromEntries(
      Object.entries(SELECTED_WALLETS).map(([blockchain, { address }]) => [
        blockchain,
        address,
      ]),
    ),
  }
}

export const EXECUTION_OPTIONS: Sdk.ExecutionOptions = {
  transactionOptions: {
    slippage: '1',
    validations: { balance: true, fee: true },
  },
  swapMode: 'refuel',
}
export const BSC_ASSET = { ...swap().to, blockchain: 'BSC' }

// A `checkStatus` answer for a step that succeeded.
export const succeeded = statusResponse({
  status: LegacySdk.TransactionStatus.SUCCESS,
  outputAmount: '2990',
})

// Each Step's transaction: step 1 on ETH, step 2 on BSC.
export function scriptCreateTransaction(): void {
  httpClient.createTransaction.mockImplementation(
    async ({ step }: { step: number }) =>
      createTxResponse(
        step === 1
          ? evmTx()
          : evmTx({ blockChain: 'BSC', from: '0xto', data: '0xdata2' }),
      ),
  )
}

// Caches and confirms a Quote, with the confirm answer for these swaps.
export async function confirmQuote(
  client: Sdk.RangoClient,
  requestId = 'request-1',
  swaps: Sdk.SwapResult[] = [swap()],
  options: Sdk.ConfirmOptions = {},
): Promise<Sdk.QuoteResult> {
  httpClient.confirmRoute.mockResolvedValueOnce(
    confirmResponse(requestId, swaps),
  )
  await cacheQuote(client, { requestId, swaps })
  return client.confirm(requestId, SELECTED_WALLETS, options)
}

// The Route confirmQuote keeps, and so the ExecutionRecord's data.
export function buildExpectedRoute(
  requestId = 'request-1',
  swaps: Sdk.SwapResult[] = [swap()],
  slippage = '1.5',
): Sdk.Route {
  return {
    requestId,
    requestAmount: '1',
    from: ETH,
    to: USDC,
    result: {
      outputAmount: '3000',
      resultType: LegacySdk.RoutingResultType.OK,
      swaps,
    },
    validationStatus,
    missingBlockchains: [],
    walletNotSupportingFromBlockchain: false,
    selectedWallets: SELECTED_WALLETS,
    slippage,
  }
}

// A readable name for an event: its type, then the step event's type or `tx_execution` status.
export function nameOf([type, event]:
  | RecordedEvent
  | ['loaded', undefined]): string {
  if (type === 'changed' || type === 'loaded') {
    return type
  }
  if (type === 'routeEvent') {
    return `route:${event.event.type}`
  }
  return `step${event.step}:${'status' in event.event ? event.event.status : event.event.type}`
}

// What a failure Rango isn't told of still leaves, besides its stored failure: `failed` for `step` and the route.
export function expectNotReported(events: RecordedEvent[], step = 1): void {
  expect(events.map(nameOf)).toEqual(
    expect.arrayContaining([`step${step}:failed`, 'route:failed']),
  )
  expect(httpClient.reportFailure).not.toHaveBeenCalled()
}

export function viewOf([type, event]: RecordedEvent): Sdk.HistoryItem {
  return type === 'changed' ? event : event.view
}

export type HyperliquidTx = Extract<
  LegacySdk.Transaction,
  { type: LegacySdk.TransactionType.HYPERLIQUID }
>

// The hex digits of one 32-byte word.
const WORD_HEX = 64

// The chain a Hyperliquid action is signed on, and its nonce, which is also its action's time.
export const SIGNATURE_CHAIN_ID = '0xa4b1'
export const HYPERLIQUID_NONCE = 1_700_000_000_000

// The EIP-712 typed data of a Hyperliquid action of this primary type, as its message carries it.
export function hyperliquidTypedData(primaryType: string) {
  return {
    domain: {
      name: 'HyperliquidSignTransaction',
      version: '1',
      chainId: 42161,
      verifyingContract: '0x0000000000000000000000000000000000000000',
    },
    types: {
      EIP712Domain: [{ name: 'name', type: 'string' }],
      [primaryType]: [
        { name: 'hyperliquidChain', type: 'string' },
        { name: 'destination', type: 'string' },
        { name: 'amount', type: 'string' },
        { name: 'time', type: 'uint64' },
      ],
    },
    primaryType,
    message: {
      hyperliquidChain: 'Mainnet',
      destination: DESTINATION,
      amount: '10',
      time: HYPERLIQUID_NONCE,
    },
  }
}

const PRIMARY_TYPES = {
  withdraw3: 'HyperliquidTransaction:Withdraw',
  usdSend: 'HyperliquidTransaction:UsdSend',
}

// A Hyperliquid action of this type at HYPERLIQUID_NONCE, with its typed data as its message.
export function hyperliquidTx(
  type: HyperliquidTx['action']['type'] = 'withdraw3',
  overrides: Partial<HyperliquidTx> = {},
): HyperliquidTx {
  return {
    type: LegacySdk.TransactionType.HYPERLIQUID,
    blockChain: 'HYPERLIQUID',
    action: {
      type,
      signatureChainId: SIGNATURE_CHAIN_ID,
      hyperliquidChain: 'Mainnet',
      destination: DESTINATION,
      amount: '10',
      time: HYPERLIQUID_NONCE,
    },
    message: JSON.stringify(hyperliquidTypedData(PRIMARY_TYPES[type])),
    nonce: HYPERLIQUID_NONCE,
    prerequisites: [],
    expectedOutput: '10',
    ...overrides,
  }
}

// The `r` and `s` of every scripted Hyperliquid signature.
export const SIGNATURE_R = `0x${'a'.repeat(WORD_HEX)}`
export const SIGNATURE_S = `0x${'b'.repeat(WORD_HEX)}`

// A 65-byte `0x` signature whose `v` byte is `v`.
export function signatureWith(v: string): string {
  return `${SIGNATURE_R}${SIGNATURE_S.slice(2)}${v}`
}

export const HYPERLIQUID_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange'
export const HYPERLIQUID_EXPLORER_URL = 'https://rpc.hyperliquid.xyz/explorer'

// An explorer `userDetails` answer holding one action of this type, time and hash.
export function explorerAnswer(
  hash: string,
  type = 'withdraw3',
  time = HYPERLIQUID_NONCE,
) {
  return {
    type: 'userDetails',
    txs: [{ action: { type, time }, hash, user: '0xhyperliquid', time }],
  }
}

/*
 * Stubs the global `fetch` for Hyperliquid: the exchange answers `exchange`, and the explorer answers from `explorer`
 * in order, repeating the last answer; an Error rejects. Every request is recorded with its URL and parsed body.
 */
export function stubHyperliquid({
  exchange = { status: 'ok', response: { type: 'default' } },
  explorer = [explorerAnswer('0xhyperhash')],
}: {
  exchange?: unknown
  explorer?: readonly unknown[]
} = {}) {
  const posts: { url: string; body: unknown }[] = []
  const nextExplorer = scripted(explorer)
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : null
    posts.push({ url, body })
    const answer =
      url === HYPERLIQUID_EXCHANGE_URL ? exchange : await nextExplorer()
    return new Response(JSON.stringify(answer))
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, posts }
}

/*
 * Per-namespace fakes: the wallets by namespace. Each namespace takes the port's requests and has its method names;
 * every call but `getAccount` is recorded, copied, in call order, as `[namespace, method, request]`.
 * `createExecutionClient` hands one to the SDK as it is, so a test asserts what the port receives.
 */

type SignAndSendResult = {
  hash: string
  response?: unknown
  hashRequiringUpdate?: boolean
}
type WaitResult = { hash: string; response?: unknown }
type TxOf<T extends LegacySdk.TransactionType> = Extract<
  LegacySdk.Transaction,
  { type: T }
>
type EvmTx = TxOf<LegacySdk.TransactionType.EVM>
type TronTx = TxOf<LegacySdk.TransactionType.TRON>

// What `getTransactionInfo` answers on each namespace: the Host's judgement on `evm`, else the chain's raw answer.
export type EvmInfo = 'pending' | 'success' | 'failed'
export type TronInfo = { blockNumber?: number; receipt?: { result?: string } }
export type XrplInfo = {
  validated: boolean
  meta?: { TransactionResult: string }
}

// How the SDK judges each raw info, and the Host on `evm`.
type Status = 'pending' | 'success' | 'failed'

// The answer for each status, per namespace: a fake answers the success by default.
export const EVM_INFO = {
  pending: 'pending',
  success: 'success',
  failed: 'failed',
} satisfies Record<Status, EvmInfo>
export const TRON_INFO = {
  pending: {},
  success: { blockNumber: 1, receipt: { result: 'SUCCESS' } },
  failed: { blockNumber: 1, receipt: { result: 'REVERT' } },
} satisfies Record<Status, TronInfo>
export const XRPL_INFO = {
  pending: { validated: false },
  success: { validated: true, meta: { TransactionResult: 'tesSUCCESS' } },
  failed: { validated: true, meta: { TransactionResult: 'tecPATH_DRY' } },
} satisfies Record<Status, XrplInfo>

// v20's namespace ports, as the tests fake them, matching the source's. Only `wait` and `signTypedData` are optional, as there.
export type EvmNamespace = {
  getAccount(): Promise<string | null>
  getChainId(): Promise<string | null>
  switchChain(req: { chainId: string }): Promise<void>
  signAndSend(req: { tx: EvmTx }): Promise<SignAndSendResult>
  wait?(req: { hash: string; response?: unknown }): Promise<WaitResult>
  getAllowance(req: { prerequisite: EvmApprove }): Promise<string | null>
  buildTransaction(req: { prerequisite: EvmApprove }): Promise<EvmTx>
  getTransactionInfo(req: { hash: string }): Promise<EvmInfo>
  signTypedData?(req: { typedData: unknown; chainId: string }): Promise<string>
}
export type TronNamespace = {
  getAccount(): Promise<string | null>
  signAndSend(req: { tx: TronTx }): Promise<SignAndSendResult>
  getAllowance(req: { prerequisite: TronApprove }): Promise<string | null>
  buildTransaction(req: { prerequisite: TronApprove }): Promise<TronTx>
  getTransactionInfo(req: { hash: string }): Promise<TronInfo>
}
export type XrplNamespace = {
  getAccount(): Promise<string | null>
  signAndSend(req: { tx: XrplTx }): Promise<SignAndSendResult>
  getTrustline(req: { prerequisite: XrplTrustline }): Promise<string | null>
  buildTransaction(req: {
    prerequisite: XrplTrustline
    limit: string
  }): Promise<XrplTx>
  getTransactionInfo(req: { hash: string }): Promise<XrplInfo>
}
export type StellarNamespace = {
  getAccount(): Promise<string | null>
  signAndSend(req: { tx: StellarTx }): Promise<SignAndSendResult>
  getTrustline(req: { prerequisite: StellarTrustline }): Promise<string | null>
  buildTransaction(req: {
    prerequisite: StellarTrustline
    limit: string
  }): Promise<StellarTx>
}
export type Bip122Namespace = {
  getAccount(): Promise<string | null>
  signAndSend(req: {
    tx: TxOf<LegacySdk.TransactionType.TRANSFER>
  }): Promise<SignAndSendResult>
}
type SingleChainNamespace<T extends LegacySdk.TransactionType> = {
  getAccount(): Promise<string | null>
  signAndSend(req: { tx: TxOf<T> }): Promise<SignAndSendResult>
}
// Each wallet the fakes record, by the namespace they record it under.
type RecordedWallets = {
  evm: EvmNamespace
  tron: TronNamespace
  xrpl: XrplNamespace
  stellar: StellarNamespace
  bip122: Bip122Namespace
  solana: SingleChainNamespace<LegacySdk.TransactionType.SOLANA>
  starknet: SingleChainNamespace<LegacySdk.TransactionType.STARKNET>
  ton: SingleChainNamespace<LegacySdk.TransactionType.TON>
  sui: SingleChainNamespace<LegacySdk.TransactionType.SUI>
}
// A wallet by blockchain, as the fake `getWallet` answers `evm` and `bip122` from it.
type WalletsByBlockchain<W> = {
  [blockchain: string]: W | undefined
  default?: W
}
export type Namespaces = {
  [F in Exclude<RecordedLabel, 'evm' | 'bip122'>]?: RecordedWallets[F]
} & {
  evm?: EvmNamespace | WalletsByBlockchain<EvmNamespace>
  bip122?: Bip122Namespace | WalletsByBlockchain<Bip122Namespace>
}
type RecordedLabel = keyof RecordedWallets

// Every `[label, method, request]` the wallet recorded as `F`, with the methods `M`, can record.
type Recorded<F extends RecordedLabel, M> = {
  [K in keyof M & string]-?: [
    F,
    K,
    NonNullable<M[K]> extends (...args: infer A) => unknown ? A[0] : never,
  ]
}[keyof M & string]

export type NamespaceRequest = {
  [F in RecordedLabel]-?: Recorded<F, RecordedWallets[F]>
}[RecordedLabel]

// A namespace port as a test holds it: the namespaces, and the requests they record.
export type NamespacePort = { wallet: Namespaces; requests: NamespaceRequest[] }

/*
 * The recording namespace port: every namespace, with every method but `wait`. `signAndSend` answers `0xhash1`,
 * `0xhash2`, ... across namespaces, `getAccount` its blockchain's entry in `accounts` (`ETH` on `evm`, `BTC` on
 * `bip122`, the namespace's own otherwise, such as `TRON`), `getChainId` its blockchain's entry in `chainIds` (`ETH`'s on `evm`,
 * `HYPERLIQUID`'s on `hyperliquid`), `switchChain` records the request and leaves the chain where it was, so the next read decides, the
 * reads `null`, `getTransactionInfo` its namespace's success, `signTypedData` a signature, and `buildTransaction` an
 * approve on the requested token on `evm` and a `TrustSet` on `xrpl`, but rejects on `tron` and `stellar`, as no build
 * is scripted. Both maps are read on each call, so a test can change them; each mock is replaceable per test.
 * `hyperliquid` is an `evm` wallet on `HYPERLIQUID`, left out of `wallet` until `withHyperliquid` puts it in `evm`'s map.
 * `evmOn` and `bip122On` build another such wallet on a blockchain, sharing the requests and the hashes, for a map.
 */
export function recordingNamespaces(
  chainIds: Record<string, string | null> = { ETH: '0x1', BSC: '0x38' },
  accounts: Record<string, string | null> = activeAccounts(),
) {
  const requests: NamespaceRequest[] = []
  let signed = 0
  const nextHash = (): SignAndSendResult => {
    signed += 1
    return { hash: `0xhash${signed}` }
  }
  const accountOn = (blockchain: string) => async (): Promise<string | null> =>
    accounts[blockchain] ?? null
  const unscripted = new Error('No build scripted for this namespace')
  const evmOn = (blockchain: string) => ({
    getAccount: vi.fn(accountOn(blockchain)),
    getChainId: vi.fn(async (): Promise<string | null> => {
      requests.push(['evm', 'getChainId', undefined])
      return chainIds[blockchain] ?? null
    }),
    switchChain: vi.fn(async (req: { chainId: string }): Promise<void> => {
      requests.push(['evm', 'switchChain', structuredClone(req)])
    }),
    signAndSend: vi.fn(async (req: { tx: EvmTx }) => {
      requests.push(['evm', 'signAndSend', structuredClone(req)])
      return nextHash()
    }),
    getAllowance: vi.fn(
      async (req: { prerequisite: EvmApprove }): Promise<string | null> => {
        requests.push(['evm', 'getAllowance', structuredClone(req)])
        return null
      },
    ),
    buildTransaction: vi.fn(
      async (req: { prerequisite: EvmApprove }): Promise<EvmTx> => {
        requests.push(['evm', 'buildTransaction', structuredClone(req)])
        return evmApproveTx({ to: req.prerequisite.token })
      },
    ),
    getTransactionInfo: vi.fn(
      async (req: { hash: string }): Promise<EvmInfo> => {
        requests.push(['evm', 'getTransactionInfo', structuredClone(req)])
        return EVM_INFO.success
      },
    ),
    signTypedData: vi.fn(
      async (req: { typedData: unknown; chainId: string }) => {
        requests.push(['evm', 'signTypedData', structuredClone(req)])
        return signatureWith('1b')
      },
    ),
  })
  const bip122On = (blockchain: string) => ({
    getAccount: vi.fn(accountOn(blockchain)),
    signAndSend: vi.fn(
      async (req: { tx: TxOf<LegacySdk.TransactionType.TRANSFER> }) => {
        requests.push(['bip122', 'signAndSend', structuredClone(req)])
        return nextHash()
      },
    ),
  })
  const hyperliquid = evmOn('HYPERLIQUID')
  const wallet = {
    evm: evmOn('ETH'),
    tron: {
      getAccount: vi.fn(accountOn('TRON')),
      signAndSend: vi.fn(
        async (req: Parameters<TronNamespace['signAndSend']>[0]) => {
          requests.push(['tron', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
      getAllowance: vi.fn(
        async (
          req: Parameters<TronNamespace['getAllowance']>[0],
        ): Promise<string | null> => {
          requests.push(['tron', 'getAllowance', structuredClone(req)])
          return null
        },
      ),
      buildTransaction: vi.fn(
        async (req: { prerequisite: TronApprove }): Promise<TronTx> => {
          requests.push(['tron', 'buildTransaction', structuredClone(req)])
          throw unscripted
        },
      ),
      getTransactionInfo: vi.fn(
        async (req: { hash: string }): Promise<TronInfo> => {
          requests.push(['tron', 'getTransactionInfo', structuredClone(req)])
          return TRON_INFO.success
        },
      ),
    },
    xrpl: {
      getAccount: vi.fn(accountOn('XRPL')),
      signAndSend: vi.fn(
        async (req: Parameters<XrplNamespace['signAndSend']>[0]) => {
          requests.push(['xrpl', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
      getTrustline: vi.fn(
        async (
          req: Parameters<XrplNamespace['getTrustline']>[0],
        ): Promise<string | null> => {
          requests.push(['xrpl', 'getTrustline', structuredClone(req)])
          return null
        },
      ),
      buildTransaction: vi.fn(
        async (req: {
          prerequisite: XrplTrustline
          limit: string
        }): Promise<XrplTx> => {
          requests.push(['xrpl', 'buildTransaction', structuredClone(req)])
          return xrplTrustSetTx()
        },
      ),
      getTransactionInfo: vi.fn(
        async (req: { hash: string }): Promise<XrplInfo> => {
          requests.push(['xrpl', 'getTransactionInfo', structuredClone(req)])
          return XRPL_INFO.success
        },
      ),
    },
    stellar: {
      getAccount: vi.fn(accountOn('STELLAR')),
      signAndSend: vi.fn(
        async (req: Parameters<StellarNamespace['signAndSend']>[0]) => {
          requests.push(['stellar', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
      getTrustline: vi.fn(
        async (
          req: Parameters<StellarNamespace['getTrustline']>[0],
        ): Promise<string | null> => {
          requests.push(['stellar', 'getTrustline', structuredClone(req)])
          return null
        },
      ),
      buildTransaction: vi.fn(
        async (req: {
          prerequisite: StellarTrustline
          limit: string
        }): Promise<StellarTx> => {
          requests.push(['stellar', 'buildTransaction', structuredClone(req)])
          throw unscripted
        },
      ),
    },
    bip122: bip122On('BTC'),
    solana: {
      getAccount: vi.fn(accountOn('SOLANA')),
      signAndSend: vi.fn(
        async (req: { tx: TxOf<LegacySdk.TransactionType.SOLANA> }) => {
          requests.push(['solana', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
    },
    starknet: {
      getAccount: vi.fn(accountOn('STARKNET')),
      signAndSend: vi.fn(
        async (req: { tx: TxOf<LegacySdk.TransactionType.STARKNET> }) => {
          requests.push(['starknet', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
    },
    ton: {
      getAccount: vi.fn(accountOn('TON')),
      signAndSend: vi.fn(
        async (req: { tx: TxOf<LegacySdk.TransactionType.TON> }) => {
          requests.push(['ton', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
    },
    sui: {
      getAccount: vi.fn(accountOn('SUI')),
      signAndSend: vi.fn(
        async (req: { tx: TxOf<LegacySdk.TransactionType.SUI> }) => {
          requests.push(['sui', 'signAndSend', structuredClone(req)])
          return nextHash()
        },
      ),
    },
  } satisfies Namespaces
  return { wallet, hyperliquid, requests, evmOn, bip122On }
}

type RecordingNamespaces = ReturnType<typeof recordingNamespaces>['wallet']

/*
 * `port` with `evm` as a map: its own wallet as `default`, and its `hyperliquid` wallet on `HYPERLIQUID`, so a
 * Hyperliquid action is served by the second. Applied last, as the other decorators take a one-wallet `evm`.
 */
export function withHyperliquid<
  Port extends {
    wallet: RecordingNamespaces
    hyperliquid: RecordingNamespaces['evm']
  },
>(port: Port) {
  return {
    ...port,
    wallet: {
      ...port.wallet,
      evm: { default: port.wallet.evm, HYPERLIQUID: port.hyperliquid },
    },
  }
}

/*
 * `port` with `evm` as a map: its own wallet on `ETH`, and another from `evmOn` on `BSC`, for a Route that crosses
 * both, as each answers its own blockchain's account and chain. Both are returned too, so a test can script either.
 */
export function onEthAndBsc<
  Port extends {
    wallet: RecordingNamespaces
    evmOn: (blockchain: string) => RecordingNamespaces['evm']
  },
>(port: Port) {
  const eth = port.wallet.evm
  const bsc = port.evmOn('BSC')
  return {
    ...port,
    eth,
    bsc,
    wallet: { ...port.wallet, evm: { ETH: eth, BSC: bsc } },
  }
}

/*
 * `recordingNamespaces` with a `switchChain` on `evm` and `hyperliquid` that records the request and also moves its
 * blockchain (`ETH` on `evm`, `HYPERLIQUID` on `hyperliquid`) to `chainId`, so `getChainId` answers it next.
 * Replaceable per test.
 */
export function switchingNamespaces(
  chainIds: Record<string, string | null> = { ETH: '0x1', BSC: '0x38' },
  accounts: Record<string, string | null> = activeAccounts(),
) {
  const port = recordingNamespaces(chainIds, accounts)
  const { wallet, requests } = port
  const evmSwitch = vi.fn(async (req: { chainId: string }): Promise<void> => {
    requests.push(['evm', 'switchChain', structuredClone(req)])
    chainIds.ETH = req.chainId
  })
  const hyperliquidSwitch = vi.fn(
    async (req: { chainId: string }): Promise<void> => {
      requests.push(['evm', 'switchChain', structuredClone(req)])
      chainIds.HYPERLIQUID = req.chainId
    },
  )
  return {
    ...port,
    wallet: { ...wallet, evm: { ...wallet.evm, switchChain: evmSwitch } },
    hyperliquid: { ...port.hyperliquid, switchChain: hyperliquidSwitch },
  }
}

/*
 * `recordingNamespaces` with a `wait` on `evm`, the only namespace that has it, that records the request too, copied, and
 * resolves with the hash it got, as a port with no signer for it would. Replaceable per test.
 */
export function waitingNamespaces(
  chainIds: Record<string, string | null> = { ETH: '0x1', BSC: '0x38' },
  accounts: Record<string, string | null> = activeAccounts(),
) {
  const port = recordingNamespaces(chainIds, accounts)
  const { wallet, requests } = port
  const wait = vi.fn(
    async (
      req: Parameters<NonNullable<EvmNamespace['wait']>>[0],
    ): Promise<WaitResult> => {
      requests.push(['evm', 'wait', structuredClone(req)])
      return { hash: req.hash }
    },
  )
  return { ...port, wallet: { ...wallet, evm: { ...wallet.evm, wait } } }
}

/*
 * `port` with `getAllowance` (`evm`, `tron`) and `getTrustline` (`xrpl`, `stellar`) answering from one `granted`
 * script, and a `getTransactionInfo` (`evm`, `tron`, `xrpl`) answering its namespace's info (the Host's judgement on
 * `evm`, else the chain's raw answer) from its `infos` script, each in order and repeating the last answer; an Error
 * rejects. Every request is recorded too, copied. By default nothing is granted before the approve and UNLIMITED after
 * it, and the approve succeeds at once. Replaceable per test.
 */
export function approvingNamespaces<
  Port extends { wallet: RecordingNamespaces; requests: NamespaceRequest[] },
>(
  port: Port,
  {
    granted = [null, UNLIMITED],
    infos = {},
  }: {
    granted?: readonly (string | null | Error | Rejection)[]
    infos?: {
      evm?: readonly (EvmInfo | Error)[]
      tron?: readonly (TronInfo | Error)[]
      xrpl?: readonly (XrplInfo | Error)[]
    }
  } = {},
) {
  const { wallet, requests } = port
  const nextGranted = scripted(granted)
  const nextEvmInfo = scripted(infos.evm ?? [EVM_INFO.success])
  const nextTronInfo = scripted(infos.tron ?? [TRON_INFO.success])
  const nextXrplInfo = scripted(infos.xrpl ?? [XRPL_INFO.success])
  return {
    ...port,
    wallet: {
      ...wallet,
      evm: {
        ...wallet.evm,
        getAllowance: vi.fn(
          async (req: Parameters<EvmNamespace['getAllowance']>[0]) => {
            requests.push(['evm', 'getAllowance', structuredClone(req)])
            return nextGranted()
          },
        ),
        getTransactionInfo: vi.fn(async (req: { hash: string }) => {
          requests.push(['evm', 'getTransactionInfo', structuredClone(req)])
          return nextEvmInfo()
        }),
      },
      tron: {
        ...wallet.tron,
        getAllowance: vi.fn(
          async (req: Parameters<TronNamespace['getAllowance']>[0]) => {
            requests.push(['tron', 'getAllowance', structuredClone(req)])
            return nextGranted()
          },
        ),
        getTransactionInfo: vi.fn(async (req: { hash: string }) => {
          requests.push(['tron', 'getTransactionInfo', structuredClone(req)])
          return nextTronInfo()
        }),
      },
      xrpl: {
        ...wallet.xrpl,
        getTrustline: vi.fn(
          async (req: Parameters<XrplNamespace['getTrustline']>[0]) => {
            requests.push(['xrpl', 'getTrustline', structuredClone(req)])
            return nextGranted()
          },
        ),
        getTransactionInfo: vi.fn(async (req: { hash: string }) => {
          requests.push(['xrpl', 'getTransactionInfo', structuredClone(req)])
          return nextXrplInfo()
        }),
      },
      stellar: {
        ...wallet.stellar,
        getTrustline: vi.fn(
          async (req: Parameters<StellarNamespace['getTrustline']>[0]) => {
            requests.push(['stellar', 'getTrustline', structuredClone(req)])
            return nextGranted()
          },
        ),
      },
    },
  }
}

/*
 * `port` with a `buildTransaction` that records every request too, copied, and answers from its namespace's script in
 * order, repeating the last answer; an Error rejects. Given no script, `tron` and `stellar` reject, and `evm` and `xrpl`
 * keep `port`'s build. Replaceable per test.
 */
export function buildingNamespaces<
  Port extends { wallet: RecordingNamespaces; requests: NamespaceRequest[] },
>(
  port: Port,
  builds: {
    evm?: readonly (EvmTx | Error | Rejection)[]
    tron?: readonly (TronTx | Error | Rejection)[]
    xrpl?: readonly (XrplTx | Error | Rejection)[]
    stellar?: readonly (StellarTx | Error | Rejection)[]
  },
) {
  const { wallet, requests } = port
  const unscripted = new Error('No build scripted for this namespace')
  const nextEvm = builds.evm === undefined ? undefined : scripted(builds.evm)
  const nextTron = scripted(builds.tron ?? [unscripted])
  const nextXrpl = builds.xrpl === undefined ? undefined : scripted(builds.xrpl)
  const nextStellar = scripted(builds.stellar ?? [unscripted])
  return {
    ...port,
    wallet: {
      ...wallet,
      evm: {
        ...wallet.evm,
        buildTransaction: vi.fn(async (req: { prerequisite: EvmApprove }) => {
          if (nextEvm === undefined) {
            return wallet.evm.buildTransaction(req)
          }
          requests.push(['evm', 'buildTransaction', structuredClone(req)])
          return nextEvm()
        }),
      },
      xrpl: {
        ...wallet.xrpl,
        buildTransaction: vi.fn(
          async (req: { prerequisite: XrplTrustline; limit: string }) => {
            if (nextXrpl === undefined) {
              return wallet.xrpl.buildTransaction(req)
            }
            requests.push(['xrpl', 'buildTransaction', structuredClone(req)])
            return nextXrpl()
          },
        ),
      },
      tron: {
        ...wallet.tron,
        buildTransaction: vi.fn(async (req: { prerequisite: TronApprove }) => {
          requests.push(['tron', 'buildTransaction', structuredClone(req)])
          return nextTron()
        }),
      },
      stellar: {
        ...wallet.stellar,
        buildTransaction: vi.fn(
          async (req: { prerequisite: StellarTrustline; limit: string }) => {
            requests.push(['stellar', 'buildTransaction', structuredClone(req)])
            return nextStellar()
          },
        ),
      },
    },
  }
}

/*
 * `port` with a `signTypedData` on `hyperliquid` that records every request too, copied, and answers from `signatures`
 * in order, repeating the last answer; an Error rejects. Replaceable per test.
 */
export function typedSigningNamespaces<
  Port extends {
    hyperliquid: RecordingNamespaces['evm']
    requests: NamespaceRequest[]
  },
>(port: Port, signatures: readonly (string | Error)[] = [signatureWith('1b')]) {
  const { requests } = port
  const nextSignature = scripted(signatures)
  const signTypedData = vi.fn(
    async (req: { typedData: unknown; chainId: string }) => {
      requests.push(['evm', 'signTypedData', structuredClone(req)])
      return nextSignature()
    },
  )
  return { ...port, hyperliquid: { ...port.hyperliquid, signTypedData } }
}
