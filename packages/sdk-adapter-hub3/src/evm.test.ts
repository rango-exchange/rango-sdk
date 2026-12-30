// The hub3 EVM adapter, driven through the public client over real hub3 providers with stubbed actions.
import 'fake-indexeddb/auto'

import type { AllowanceParams, EvmActions } from '@hub3js/evm'
import type * as Sdk from '@rango-dev/sdk'
import type * as LegacySdk from 'rango-sdk'
import type { TransactionReceipt } from 'viem'
import type { Mock } from 'vitest'

import {
  createStore,
  Hub3Error,
  NamespaceBuilder,
  ProviderBuilder,
} from '@hub3js/core'
import { fromPartial } from '@total-typescript/shoehorn'
import { IDBFactory } from 'fake-indexeddb'
import { SignerError, SignerErrorCode } from 'rango-types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  advance,
  BSC_ASSET,
  buildExpectedRoute,
  chain,
  confirmQuote,
  createExecutionClient,
  createTxResponse,
  describedChain,
  evmApprove,
  evmBlockchains,
  evmChain,
  evmTx,
  EXECUTION_OPTIONS,
  expectPrerequisiteFailed,
  expectWalletPortError,
  historyOf,
  httpClient,
  HYPERLIQUID_EXCHANGE_URL,
  HYPERLIQUID_NONCE,
  hyperliquidTx,
  hyperliquidTypedData,
  linkedChain,
  resetHttpClient,
  scriptCreateTransaction,
  settle,
  SIGNATURE_CHAIN_ID,
  SIGNATURE_R,
  SIGNATURE_S,
  signatureWith,
  signerError,
  stubHyperliquid,
  succeeded,
  swap,
  UNLIMITED,
} from '../tests/support.js'

import { hub3EvmAdapter } from './evm.js'

type Hex = `0x${string}`
type AddChain = Exclude<Parameters<EvmActions['connect']>[0], string>
// What viem's `sendTransaction` is asked to send.
type SentRequest = Record<string, unknown> & { to?: unknown }

const PROVIDER_ID = 'test-wallet'
const BSC_DESCRIPTION = {
  chainName: 'BNB Smart Chain',
  rpcUrls: ['https://bsc.example'],
  blockExplorerUrls: ['https://bscscan.example'],
}
// The Blockchain list with an explorer on ETH, so a stored hash gets a link.
const SCAN = 'https://scan.test/tx'
const LINKED_CHAINS = [linkedChain(evmChain('ETH', '0x1'), SCAN)]
// How often the SDK polls an approve's receipt, and reads the allowance once the approve is proved.
const POLL_INTERVAL_MS = 5_000
const ALLOWANCE_READ_INTERVAL_MS = 3_000
const APPROVE_HASH = '0xapprove'
const SWAP_HASH = '0xhash1'
// The contract `evmTx()` calls, so a sent request to another address is an approve.
const SWAP_CONTRACT = '0xcontract'
// The ERC-20 approve calldata for spender 0xAbC0000000000000000000000000000000000123 and amount 1000000.
const APPROVE_CALLDATA =
  '0x095ea7b3000000000000000000000000abc000000000000000000000000000000000012300000000000000000000000000000000000000000000000000000000000f4240'
const RECEIPT_SUCCESS = fromPartial<TransactionReceipt>({
  status: 'success',
  transactionHash: APPROVE_HASH,
})
const RECEIPT_REVERTED: TransactionReceipt = {
  ...RECEIPT_SUCCESS,
  status: 'reverted',
}
// What viem's `getTransactionReceipt` throws while the transaction is not mined.
const RECEIPT_NOT_FOUND = Object.assign(new Error('not found'), {
  name: 'TransactionReceiptNotFoundError',
})
const NOT_CONNECTED: Sdk.BlockReason = {
  reason: 'NOT_CONNECTED',
  metadata: { blockchain: 'ETH', address: '0xfrom' },
}
const HYPERLIQUID_CHAINS = [
  ...evmBlockchains,
  chain('HYPERLIQUID', ['^(0x)[0-9A-Fa-f]{40}$']),
]
// The selected Hyperliquid wallet, and another account the wallet holds after it.
const HYPERLIQUID_WALLET = '0xhyperliquid'
const OTHER_ACCOUNT = '0xother'
const HYPERLIQUID_ACCOUNTS = [
  `eip155:42161:${HYPERLIQUID_WALLET}`,
  `eip155:42161:${OTHER_ACCOUNT}`,
]
const WRONG_CHAIN_ID = '0x1'
// The hash the Hyperliquid explorer lists the posted action under.
const HYPERLIQUID_HASH = '0xhyperhash'
const HYPERLIQUID_PRIMARY_TYPE = 'HyperliquidTransaction:Withdraw'
// The `v` a signature ending in 1c is posted as.
const V_ODD = 28
// The hex characters of one byte, trimmed off a signature to give it the wrong length.
const BYTE_HEX_LENGTH = 2
const SIGNATURE = signatureWith('1c')
const HYPERLIQUID_NOT_CONNECTED: Sdk.BlockReason = {
  reason: 'NOT_CONNECTED',
  metadata: { blockchain: 'HYPERLIQUID', address: HYPERLIQUID_WALLET },
}

/*
 * What the stubbed hub3 wallet holds and was asked. `chainId`, a hex string or a number, is read on each call,
 * synchronously when `isChainIdSync`, and a `chainIdError` is thrown instead. `connect` moves the wallet to the chain it
 * is given, unless `isStuck`. `allowances` and `receipts` answer each read with the next one, then the last one; an Error rejects. The
 * viem actions are spies; a `null` one is not registered on the namespace.
 */
type Wallet = {
  connected: boolean
  accounts: string[] | null
  chainId: Hex | number
  isChainIdSync: boolean
  chainIdError: Error | null
  isStuck: boolean
  connects: (string | AddChain | undefined)[]
  allowances: (string | Error)[]
  receipts: (TransactionReceipt | Error)[]
  allowanceReads: AllowanceParams[]
  receiptReads: string[]
  sendTransaction: Mock<(request: SentRequest) => Promise<string>>
  waitForTransactionReceipt: Mock<
    (params: { hash: Hex }) => Promise<TransactionReceipt>
  >
  getTransaction: Mock<(params: { hash: Hex }) => Promise<unknown>>
  signTypedData: Mock<(params: unknown) => Promise<string>> | null
  resolveTransactionHash: Mock<(hash: string) => Promise<string>> | null
}

function buildWallet(overrides: Partial<Wallet> = {}): Wallet {
  return {
    connected: true,
    accounts: ['eip155:1:0xfrom'],
    chainId: '0x1',
    isChainIdSync: false,
    chainIdError: null,
    isStuck: false,
    connects: [],
    allowances: [UNLIMITED],
    receipts: [RECEIPT_SUCCESS],
    allowanceReads: [],
    receiptReads: [],
    sendTransaction: vi.fn(async () => SWAP_HASH),
    waitForTransactionReceipt: vi.fn(async ({ hash }) =>
      fromPartial<TransactionReceipt>({
        status: 'success',
        transactionHash: hash,
      }),
    ),
    getTransaction: vi.fn(async ({ hash }) => ({ hash })),
    signTypedData: vi.fn(async () => SIGNATURE),
    resolveTransactionHash: null,
    ...overrides,
  }
}

// The next of `answers`, then the last one: an Error rejects.
async function next<T>(answers: (T | Error)[]): Promise<T> {
  const answer = answers.length > 1 ? answers.shift() : answers[0]
  if (answer === undefined) {
    throw new Error('No scripted answer')
  }
  if (answer instanceof Error) {
    throw answer
  }
  return answer
}

/*
 * A real hub3 provider whose `evm` namespace is stubbed by `wallet`: its state holds `wallet`'s connection and
 * accounts, `getChainId` answers `wallet.chainId`, `connect` records its argument and moves `wallet` to that chain
 * unless it is stuck, and `getAllowance` and `getTransactionReceipt` record their argument and answer `wallet`'s next
 * allowance and receipt. The viem actions call `wallet`'s spies. It has no `signers` metadata.
 */
function buildProvider(wallet: Wallet) {
  const builder = new NamespaceBuilder<EvmActions>('eip155', PROVIDER_ID)
    .action('getChainId', () => {
      if (wallet.chainIdError !== null) {
        throw wallet.chainIdError
      }
      // Ledger and Trezor answer synchronously.
      return (
        wallet.isChainIdSync ? wallet.chainId : Promise.resolve(wallet.chainId)
      ) as never
    })
    .action('connect', async (_context, chain) => {
      wallet.connects.push(chain)
      const chainId = typeof chain === 'object' ? chain.chainId : chain
      if (!wallet.isStuck && chainId?.startsWith('0x') === true) {
        wallet.chainId = `0x${chainId.slice(2)}`
      }
      return { accounts: [], network: String(wallet.chainId) }
    })
    .action('getAllowance', async (_context, params) => {
      wallet.allowanceReads.push(params)
      return next<string>(wallet.allowances)
    })
    .action('getTransactionReceipt', async (_context, params) => {
      wallet.receiptReads.push(params.hash)
      return next<TransactionReceipt>(wallet.receipts)
    })
  const viemActions = {
    sendTransaction: wallet.sendTransaction,
    waitForTransactionReceipt: wallet.waitForTransactionReceipt,
    getTransaction: wallet.getTransaction,
    signTypedData: wallet.signTypedData,
    resolveTransactionHash: wallet.resolveTransactionHash,
  }
  for (const [name, action] of Object.entries(viemActions)) {
    if (action !== null) {
      builder.action(
        name as never,
        (async (_context: unknown, params: never) => action(params)) as never,
      )
    }
  }
  const namespace = builder.build()
  const provider = new ProviderBuilder(PROVIDER_ID, { store: createStore() })
    .config('metadata', { name: 'Test wallet', icon: '', extensions: {} })
    .add('evm', namespace)
    .build()
  const [, setState] = namespace.state()
  setState('connected', wallet.connected)
  setState('accounts', wallet.accounts)
  return provider
}

async function createAdapterClient(
  wallet: Wallet,
  chains?: readonly LegacySdk.BlockchainMeta[],
) {
  return createExecutionClient(
    {
      wallet: { evm: hub3EvmAdapter(buildProvider(wallet)) },
      requests: [],
    },
    chains,
  )
}

// Confirms a Route of these swaps and executes it, with every pending step run.
async function start(
  client: Sdk.RangoClient,
  swaps: Sdk.SwapResult[] = [swap()],
): Promise<void> {
  await confirmQuote(client, 'request-1', swaps)
  await client.execute('request-1', EXECUTION_OPTIONS)
  await settle()
}

// The viem request `signAndSend` sends for `evmTx()`'s fields from `account`: no value, gas or nonce.
function sentRequest(account: string, to = SWAP_CONTRACT, data = '0xdata') {
  return { account, chain: null, to, data, value: BigInt(0) }
}

// Each request the namespace's `sendTransaction` was asked to send, in order.
function getSentRequests(wallet: Wallet): SentRequest[] {
  return wallet.sendTransaction.mock.calls.map(([request]) => request)
}

// A wallet whose `sendTransaction` answers APPROVE_HASH for an approve and SWAP_HASH for the swap.
function buildApprovingWallet(overrides: Partial<Wallet> = {}): Wallet {
  return buildWallet({
    sendTransaction: vi.fn(async (request) =>
      request.to === SWAP_CONTRACT ? SWAP_HASH : APPROVE_HASH,
    ),
    ...overrides,
  })
}

async function startApproving(
  wallet: Wallet,
  prerequisite = evmApprove(),
): Promise<Sdk.RangoClient> {
  httpClient.createTransaction.mockResolvedValue(
    createTxResponse(evmTx({ prerequisites: [prerequisite] })),
  )
  const { client } = await createAdapterClient(wallet)
  await start(client)
  return client
}

/*
 * Executes a one-Step Route of a Hyperliquid withdraw3 action over `wallet`'s adapter, placed under `HYPERLIQUID` in
 * `evm`'s map or as the flat `evm` wallet, with every pending step run.
 */
async function executeWithdrawRouteWith(
  wallet: Wallet,
  placement: 'HYPERLIQUID' | 'flat' = 'HYPERLIQUID',
) {
  httpClient.createTransaction.mockResolvedValue(
    createTxResponse(hyperliquidTx()),
  )
  const adapter = hub3EvmAdapter(buildProvider(wallet))
  const { client } = await createExecutionClient(
    {
      wallet: {
        evm: placement === 'flat' ? adapter : { HYPERLIQUID: adapter },
      },
      requests: [],
    },
    HYPERLIQUID_CHAINS,
  )
  await confirmQuote(client)
  await client.execute('request-1', EXECUTION_OPTIONS)
  await settle()
  return client
}

// A wallet on Hyperliquid's signature chain, holding the selected Hyperliquid wallet first, whose namespace signs typed data.
function buildHyperliquidWallet(overrides: Partial<Wallet> = {}): Wallet {
  return buildWallet({
    accounts: HYPERLIQUID_ACCOUNTS,
    chainId: SIGNATURE_CHAIN_ID,
    ...overrides,
  })
}

// The typed data the SDK hands `signTypedData` for a withdraw3, as ethers takes it.
function withdrawTypedData() {
  const typedData = hyperliquidTypedData(HYPERLIQUID_PRIMARY_TYPE)
  return {
    domain: typedData.domain,
    types: {
      [HYPERLIQUID_PRIMARY_TYPE]: typedData.types[HYPERLIQUID_PRIMARY_TYPE],
    },
    value: typedData.message,
  }
}

// What the namespace's `signTypedData` is asked to sign for a withdraw3, from `account`.
function signedTypedData(account: string) {
  const typedData = hyperliquidTypedData(HYPERLIQUID_PRIMARY_TYPE)
  return {
    domain: typedData.domain,
    types: {
      [HYPERLIQUID_PRIMARY_TYPE]: typedData.types[HYPERLIQUID_PRIMARY_TYPE],
    },
    primaryType: HYPERLIQUID_PRIMARY_TYPE,
    message: typedData.message,
    account,
  }
}

// An explorer `userDetails` answer holding the posted withdraw3 under `hash`.
function buildExplorerAnswerHoldingWithdraw(hash: Hex) {
  return {
    type: 'userDetails',
    txs: [
      {
        action: { type: 'withdraw3', time: HYPERLIQUID_NONCE },
        hash,
        user: HYPERLIQUID_WALLET,
        time: HYPERLIQUID_NONCE,
      },
    ],
  }
}

// Whether each transaction sent so far is an approve.
function getIsApprovalOfEachSentTx(wallet: Wallet): boolean[] {
  return getSentRequests(wallet).map(({ to }) => to !== SWAP_CONTRACT)
}

// The message and detail a `SignerError` of `code` with the wallet message `detail` reaches the SDK with.
function getSignerErrorDetail(code: SignerErrorCode, detail: string) {
  const { message } = new SignerError(code, undefined, detail).getErrorDetail()
  return { message, detail }
}

// Each method that reads the hub3 provider, called with a valid request.
const providerReadingCalls: [
  string,
  (adapter: Sdk.EvmWallet) => Promise<unknown>,
][] = [
  ['getAccount', async (adapter) => adapter.getAccount()],
  ['getChainId', async (adapter) => adapter.getChainId()],
  ['switchChain', async (adapter) => adapter.switchChain({ chainId: '0x38' })],
  ['signAndSend', async (adapter) => adapter.signAndSend({ tx: evmTx() })],
  ['wait', async (adapter) => adapter.wait?.({ hash: '0xhash1' })],
  [
    'getAllowance',
    async (adapter) => adapter.getAllowance({ prerequisite: evmApprove() }),
  ],
  [
    'getTransactionInfo',
    async (adapter) => adapter.getTransactionInfo({ hash: APPROVE_HASH }),
  ],
  [
    'signTypedData',
    async (adapter) =>
      adapter.signTypedData?.({
        typedData: withdrawTypedData(),
        chainId: SIGNATURE_CHAIN_ID,
      }),
  ],
]

let factory = new IDBFactory()

describe('hub3EvmAdapter', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    factory = new IDBFactory()
    globalThis.indexedDB = factory
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    scriptCreateTransaction()
    httpClient.checkStatus.mockResolvedValue(succeeded)
    httpClient.reportFailure.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('an EVM swap runs to success, sent through the namespace from the first account, and waited for on the step’s chain', async () => {
    const wallet = buildWallet()
    const { client } = await createAdapterClient(wallet)

    await start(client)

    const view = await historyOf(client)
    expect(view?._queue.status).toBe('SUCCESS')
    expect(view?._storage.data).toEqual(buildExpectedRoute())
    expect(getSentRequests(wallet)).toEqual([sentRequest('0xfrom')])
    expect(wallet.waitForTransactionReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ hash: SWAP_HASH }),
    )
    expect(wallet.getTransaction).not.toHaveBeenCalled()
    expect(wallet.connects).toEqual([])
    expect(httpClient.checkStatus).toHaveBeenCalledWith(
      expect.objectContaining({ step: 1, txId: '0xhash1' }),
    )
  })

  test.each<[string, Partial<Wallet>]>([
    ['never connected', { connected: false, accounts: null }],
    ['connected with no accounts', { connected: true, accounts: [] }],
  ])(
    'a provider %s Blocks the run NOT_CONNECTED, without sending',
    async (_, overrides) => {
      const wallet = buildWallet(overrides)
      const { client } = await createAdapterClient(wallet)

      await start(client)

      const view = await historyOf(client)
      expect(view?._queue.status).toBe('BLOCKED')
      expect(view?._queue.blocked).toEqual(NOT_CONNECTED)
      expect(wallet.sendTransaction).not.toHaveBeenCalled()
    },
  )

  test('a run over two blockchains sends each Step with the adapter under its blockchain, without switching either', async () => {
    const ethWallet = buildWallet()
    const bscWallet = buildWallet({
      accounts: ['eip155:56:0xto'],
      chainId: '0x38',
      sendTransaction: vi.fn(async () => '0xhash2'),
    })
    const { client } = await createExecutionClient(
      {
        wallet: {
          evm: {
            ETH: hub3EvmAdapter(buildProvider(ethWallet)),
            BSC: hub3EvmAdapter(buildProvider(bscWallet)),
          },
        },
        requests: [],
      },
      [evmChain('ETH', '0x1'), evmChain('BSC', '0x38')],
    )

    await start(client, [swap(), swap({ from: BSC_ASSET, to: BSC_ASSET })])

    const view = await historyOf(client)
    expect(view?._queue.status).toBe('SUCCESS')
    expect(getSentRequests(ethWallet)).toEqual([sentRequest('0xfrom')])
    expect(getSentRequests(bscWallet)).toEqual([
      sentRequest('0xto', SWAP_CONTRACT, '0xdata2'),
    ])
    expect(ethWallet.connects).toEqual([])
    expect(bscWallet.connects).toEqual([])
  })

  test.each(['not-a-caip-id', 'eip155:1'])(
    'getAccount skips the malformed account %j ahead of a CAIP-10 one, and answers the CAIP-10 one',
    async (malformed) => {
      const adapter = hub3EvmAdapter(
        buildProvider(
          buildWallet({ accounts: [malformed, 'eip155:1:0xfrom'] }),
        ),
      )

      await expect(adapter.getAccount()).resolves.toBe('0xfrom')
    },
  )

  test('a provider with several accounts sends each Step from the first account hub3 holds at its sign, and switches with the chain description', async () => {
    const wallet = buildWallet({
      accounts: ['eip155:1:0xfrom', 'eip155:1:0xother', 'eip155:1:0xto'],
    })
    const provider = buildProvider(wallet)
    /*
     * Once the first sign is done, the user switches to the second Step's account. hub3 sorts the accounts it is
     * given when it already holds some, so the wallet holds that one alone.
     */
    wallet.sendTransaction
      .mockImplementationOnce(async () => {
        provider.get('evm')?.state()[1]('accounts', ['eip155:1:0xto'])
        return '0xhash1'
      })
      .mockImplementationOnce(async () => '0xhash2')
    const chains = [
      evmChain('ETH', '0x1'),
      describedChain(evmChain('BSC', '0x38'), BSC_DESCRIPTION),
    ]
    const { client } = await createExecutionClient(
      {
        wallet: { evm: hub3EvmAdapter(provider) },
        requests: [],
      },
      chains,
    )

    await start(client, [swap(), swap({ from: BSC_ASSET, to: BSC_ASSET })])

    const view = await historyOf(client)
    expect(view?._queue.status).toBe('SUCCESS')
    expect(getSentRequests(wallet)).toEqual([
      sentRequest('0xfrom'),
      sentRequest('0xto', SWAP_CONTRACT, '0xdata2'),
    ])
    expect(wallet.connects).toEqual([
      {
        chainId: '0x38',
        ...BSC_DESCRIPTION,
        nativeCurrency: { name: 'BSC', symbol: 'BSC', decimals: 18 },
      },
    ])
  })

  test('a switch without a chain description connects with the bare 0x-hex chain ID', async () => {
    const wallet = buildWallet({ chainId: '0x38' })
    const adapter = hub3EvmAdapter(buildProvider(wallet))

    await adapter.switchChain({ chainId: '0x1' })

    expect(wallet.connects).toEqual(['0x1'])
    await expect(adapter.getChainId()).resolves.toBe('0x1')
  })

  test.each(providerReadingCalls)(
    '`%s` rejects as a WalletPortError UNEXPECTED whose cause is what the provider’s `get` throws',
    async (_, call) => {
      const error = new Error('The provider broke.')
      const provider = buildProvider(buildWallet())
      vi.spyOn(provider, 'get').mockImplementation(() => {
        throw error
      })
      const adapter = hub3EvmAdapter(provider)

      const rejection: unknown = await call(adapter).catch(
        (error: unknown) => error,
      )

      expectWalletPortError(rejection, {
        type: 'UNEXPECTED',
        message: 'Unexpected error',
        cause: error,
      })
    },
  )

  test('a provider without an `evm` hub3 namespace does not compile', () => {
    const provider = new ProviderBuilder('no-evm', { store: createStore() })
      .config('metadata', { name: 'No EVM', icon: '', extensions: {} })
      .add(
        'solana',
        new NamespaceBuilder<{ connect: () => Promise<string[]> }>(
          'solana',
          'no-evm',
        )
          .action('connect', async () => [])
          .build(),
      )
      .build()

    // @ts-expect-error The adapter needs an `evm` hub3 namespace.
    expect(() => hub3EvmAdapter(provider)).not.toThrow()
  })

  test('the Transaction entry follows the hash the receipt wait answers, such as a replacement’s', async () => {
    const wallet = buildWallet()
    wallet.waitForTransactionReceipt.mockResolvedValue(
      fromPartial<TransactionReceipt>({
        status: 'success',
        transactionHash: '0xfinal',
      }),
    )
    const { client } = await createAdapterClient(wallet, LINKED_CHAINS)

    await start(client)

    const view = await historyOf(client)
    expect(view?._queue.status).toBe('SUCCESS')
    expect(view?._storage.transactions.s1?.execution.result).toEqual({
      walletResult: { hash: '0xfinal' },
      checkResult: {
        outputAmount: '2990',
        explorerUrl: [{ url: `${SCAN}/0xfinal`, description: 'Replaced Swap' }],
        diagnosisUrl: null,
      },
    })
    expect(httpClient.checkStatus).toHaveBeenCalledWith(
      expect.objectContaining({ step: 1, txId: '0xfinal' }),
    )
  })

  test('a Safe transaction hash is resolved to the on-chain hash, which the Transaction entry follows with no link', async () => {
    const resolveTransactionHash = vi.fn(async () => '0xfinal')
    const wallet = buildWallet({
      sendTransaction: vi.fn(async () => '0xsafe'),
      resolveTransactionHash,
    })
    const { client } = await createAdapterClient(wallet, LINKED_CHAINS)

    await start(client)

    const view = await historyOf(client)
    expect(view?._queue.status).toBe('SUCCESS')
    expect(resolveTransactionHash.mock.calls).toEqual([['0xsafe']])
    expect(wallet.waitForTransactionReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ hash: '0xfinal' }),
    )
    expect(view?._storage.transactions.s1?.execution.result).toEqual({
      walletResult: { hash: '0xfinal' },
      checkResult: {
        outputAmount: '2990',
        explorerUrl: [],
        diagnosisUrl: null,
      },
    })
    expect(httpClient.checkStatus).toHaveBeenCalledWith(
      expect.objectContaining({ txId: '0xfinal' }),
    )
  })

  describe('`signAndSend` and `wait`', () => {
    test('`signAndSend` marks the hash of a wallet that resolves hashes as provisional', async () => {
      const adapter = hub3EvmAdapter(
        buildProvider(
          buildWallet({
            sendTransaction: vi.fn(async () => '0xsafe'),
            resolveTransactionHash: vi.fn(async () => '0xfinal'),
          }),
        ),
      )

      await expect(adapter.signAndSend({ tx: evmTx() })).resolves.toStrictEqual(
        { hash: '0xsafe', hashRequiringUpdate: true },
      )
    })

    test('`signAndSend` answers only the hash, and `wait` waits on the chain it is given without asking for the transaction', async () => {
      const wallet = buildWallet()
      const adapter = hub3EvmAdapter(buildProvider(wallet))

      const sent = await adapter.signAndSend({ tx: evmTx() })
      const waited = await adapter.wait?.({ ...sent, chainId: '0x1' })

      expect(sent).toStrictEqual({ hash: SWAP_HASH })
      expect(waited).toEqual({ hash: SWAP_HASH })
      expect(wallet.waitForTransactionReceipt).toHaveBeenCalledTimes(1)
      expect(wallet.getTransaction).not.toHaveBeenCalled()
    })

    test.each<[string, Partial<Wallet>]>([
      ['answers a numeric chain ID', { chainId: 1 }],
      [
        'answers synchronously, as Ledger’s and Trezor’s do',
        { isChainIdSync: true },
      ],
    ])(
      '`wait` waits on the chain it is given when the wallet’s `getChainId` %s',
      async (_, overrides) => {
        const wallet = buildWallet(overrides)
        const adapter = hub3EvmAdapter(buildProvider(wallet))

        await expect(
          adapter.wait?.({ hash: SWAP_HASH, chainId: '0x1' }),
        ).resolves.toEqual({ hash: SWAP_HASH })
        expect(wallet.waitForTransactionReceipt).toHaveBeenCalledTimes(1)
        expect(wallet.getTransaction).not.toHaveBeenCalled()
      },
    )

    test.each<[string, string | undefined]>([
      ['no chain ID', undefined],
      ['an empty chain ID', ''],
      [
        'a chain other than the wallet’s, as on a resume after it moved',
        '0x38',
      ],
    ])(
      '`wait` with %s answers the hash at once, without waiting',
      async (_, chainId) => {
        const wallet = buildWallet()
        const adapter = hub3EvmAdapter(buildProvider(wallet))

        await expect(
          adapter.wait?.({ hash: SWAP_HASH, chainId }),
        ).resolves.toEqual({ hash: SWAP_HASH })
        expect(wallet.waitForTransactionReceipt).not.toHaveBeenCalled()
        expect(wallet.getTransaction).not.toHaveBeenCalled()
      },
    )

    test('`wait` over a provider without the `evm` namespace rejects as a WalletPortError UNEXPECTED', async () => {
      const provider = buildProvider(buildWallet())
      vi.spyOn(provider, 'get').mockReturnValue(undefined)
      const adapter = hub3EvmAdapter(provider)

      const rejection: unknown = await adapter
        .wait?.({ hash: SWAP_HASH, chainId: '0x1' })
        .catch((error: unknown) => error)

      expectWalletPortError(rejection, {
        type: 'UNEXPECTED',
        message: 'Unexpected error',
        metadata: {
          detail: `The hub3 provider "${provider.id}" has no "evm" namespace.`,
        },
        cause: expect.any(Error),
      })
    })
  })

  describe('an error thrown by the namespace’s `sendTransaction`', () => {
    async function runThrowing(error: unknown) {
      const wallet = buildWallet()
      wallet.sendTransaction.mockImplementation(async () => {
        throw error
      })
      const { client } = await createAdapterClient(wallet)
      await start(client)
      const view = await historyOf(client)
      expect(view?._queue.status).toBe('FAILED')
      return view
    }

    test('that is a SignerError reaches the Execution failure with its own code and detail, and reports its detail', async () => {
      const error = signerError(
        SignerErrorCode.SEND_TX_ERROR,
        'Wallet said no',
        {
          message: 'nonce too low',
        },
      )

      const view = await runThrowing(error)

      expect(view?._storage.failure).toEqual({
        reasonCode: 'SEND_TX_FAILED',
        message: error.message,
        detail: 'Wallet said no',
      })
      expect(httpClient.reportFailure).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'SEND_TX_FAILED',
          reason: 'Wallet said no',
        }),
      )
    })

    test.each<[string, unknown, string]>([
      ['a plain Error', new Error('RPC down'), 'RPC down'],
      [
        'another hub3 error',
        new Hub3Error('PROVIDER_LOCKED', 'The wallet is locked.'),
        'The wallet is locked.',
      ],
      [
        'an Error named Hub3Error with no type',
        Object.assign(new Error('Odd wallet'), { name: 'Hub3Error' }),
        'Odd wallet',
      ],
    ])(
      'that is %s fails the Execution SEND_TX_FAILED, with its message as the detail and the reported reason',
      async (_, error, message) => {
        const view = await runThrowing(error)

        expect(view?._storage.failure).toEqual({
          reasonCode: 'SEND_TX_FAILED',
          ...getSignerErrorDetail(SignerErrorCode.SEND_TX_ERROR, message),
        })
        expect(httpClient.reportFailure).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'SEND_TX_FAILED',
            reason: message,
          }),
        )
      },
    )

    test.each<[string, unknown]>([
      [
        'hub3’s user-rejected error',
        new Hub3Error('PROVIDER_USER_REJECTED_REQUEST', 'The wallet said no.'),
      ],
      [
        'an EIP-1193 4001',
        Object.assign(new Error('The request was denied.'), { code: 4001 }),
      ],
    ])(
      'that is %s fails the Execution USER_REJECT and reports it, with ‘User rejected the transaction’ as the detail',
      async (_, error) => {
        const view = await runThrowing(error)

        expect(view?._storage.failure).toEqual({
          reasonCode: 'USER_REJECT',
          message: 'User rejected the transaction',
          detail: 'User rejected the transaction',
        })
        expect(httpClient.reportFailure).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'USER_REJECT',
            reason: 'User rejected the transaction',
          }),
        )
      },
    )

    test('that is an Error rejects `signAndSend` as a WalletPortError SEND_TX_ERROR with its message as the detail, whose cause is the original', async () => {
      const error = new Error('RPC down')
      const wallet = buildWallet()
      wallet.sendTransaction.mockRejectedValue(error)
      const adapter = hub3EvmAdapter(buildProvider(wallet))

      const rejection: unknown = await adapter
        .signAndSend({ tx: evmTx() })
        .catch((error: unknown) => error)

      const { message, detail } = getSignerErrorDetail(
        SignerErrorCode.SEND_TX_ERROR,
        'RPC down',
      )
      expectWalletPortError(rejection, {
        type: 'SEND_TX_ERROR',
        message,
        metadata: { detail },
        cause: error,
      })
    })
  })

  describe('an error thrown by the namespace’s receipt wait', () => {
    test('that is a SignerError reaches the Execution failure with its own code and detail', async () => {
      const error = signerError(
        SignerErrorCode.SEND_TX_ERROR,
        'Wallet said no',
        {
          message: 'nonce too low',
        },
      )
      const wallet = buildWallet()
      wallet.waitForTransactionReceipt.mockRejectedValue(error)
      const { client } = await createAdapterClient(wallet)

      await start(client)

      const view = await historyOf(client)
      expect(view?._queue.status).toBe('FAILED')
      expect(view?._storage.failure).toEqual({
        reasonCode: 'SEND_TX_FAILED',
        message: error.message,
        detail: 'Wallet said no',
      })
    })

    test.each<[string, unknown]>([
      ['a plain Error', new Error('RPC down')],
      ['a string', 'RPC down'],
      [
        'hub3’s user-rejected error',
        new Hub3Error('PROVIDER_USER_REJECTED_REQUEST', 'The wallet said no.'),
      ],
    ])(
      'that is %s is swallowed: `wait` answers the sent hash, and the Execution succeeds following it',
      async (_, error) => {
        const wallet = buildWallet()
        wallet.waitForTransactionReceipt.mockRejectedValue(error)
        const adapter = hub3EvmAdapter(buildProvider(wallet))
        const { client } = await createAdapterClient(wallet)

        await start(client)

        await expect(
          adapter.wait?.({ hash: SWAP_HASH, chainId: '0x1' }),
        ).resolves.toEqual({ hash: SWAP_HASH })
        expect((await historyOf(client))?._queue.status).toBe('SUCCESS')
        expect(httpClient.checkStatus).toHaveBeenCalledWith(
          expect.objectContaining({ step: 1, txId: SWAP_HASH }),
        )
      },
    )
  })

  test.each<[string, Partial<Wallet>]>([
    ['no connected account', { accounts: [] }],
    ['an account but no connection', { connected: false }],
  ])(
    'a sign while the provider has %s rejects as a WalletPortError UNEXPECTED, without sending',
    async (_, overrides) => {
      const wallet = buildWallet(overrides)
      const adapter = hub3EvmAdapter(buildProvider(wallet))

      const rejection: unknown = await adapter
        .signAndSend({ tx: evmTx() })
        .catch((error: unknown) => error)

      expectWalletPortError(rejection, {
        type: 'UNEXPECTED',
        message: 'Unexpected error',
        cause: new Error(
          `The hub3 provider "${PROVIDER_ID}" has no connected "evm" account to sign with.`,
        ),
      })
      expect(wallet.sendTransaction).not.toHaveBeenCalled()
    },
  )

  test('a sign sends from the first connected account, not the transaction’s `from`', async () => {
    const wallet = buildWallet({
      accounts: ['eip155:1:0xfirst', 'eip155:1:0xfrom'],
    })
    const adapter = hub3EvmAdapter(buildProvider(wallet))

    await adapter.signAndSend({ tx: evmTx({ from: null }) })

    expect(getSentRequests(wallet)).toEqual([sentRequest('0xfirst')])
  })

  describe('an ERC-20 swap', () => {
    test('whose allowance is already enough skips the approve: the allowance is read with the Prerequisite’s token, spender and wallet as owner, no approve is signed, and the swap succeeds', async () => {
      const wallet = buildApprovingWallet({
        accounts: ['eip155:1:0xfrom', 'eip155:1:0xowner'],
        allowances: [UNLIMITED],
      })

      const client = await startApproving(
        wallet,
        evmApprove({ wallet: '0xowner', token: '0xusdt', spender: '0xrouter' }),
      )

      const view = await historyOf(client)
      expect(view?._queue.status).toBe('SUCCESS')
      expect(wallet.allowanceReads).toEqual([
        { token: '0xusdt', owner: '0xowner', spender: '0xrouter' },
      ])
      expect(getIsApprovalOfEachSentTx(wallet)).toEqual([false])
      expect(wallet.receiptReads).toEqual([])
    })

    test('with too little allowance signs the approve, reads its receipt, confirms the allowance, then signs the swap and succeeds', async () => {
      const wallet = buildApprovingWallet({
        allowances: ['999999', UNLIMITED],
      })

      const client = await startApproving(wallet)

      expect(getSentRequests(wallet)).toEqual([
        expect.objectContaining({ to: '0xtoken', account: '0xfrom' }),
      ])
      expect(wallet.receiptReads).toEqual([APPROVE_HASH])
      await advance(ALLOWANCE_READ_INTERVAL_MS)
      const view = await historyOf(client)
      expect(view?._queue.status).toBe('SUCCESS')
      expect(getIsApprovalOfEachSentTx(wallet)).toEqual([true, false])
      expect(view?._storage.transactions['s1.p0']?.execution.status).toBe(
        'completed',
      )
      expect(httpClient.checkStatus).toHaveBeenCalledWith(
        expect.objectContaining({ step: 1, txId: SWAP_HASH }),
      )
    })

    test('whose approve has no receipt yet keeps the approve pending, polling until one arrives', async () => {
      const wallet = buildApprovingWallet({
        allowances: ['0', UNLIMITED],
        receipts: [RECEIPT_NOT_FOUND, RECEIPT_NOT_FOUND, RECEIPT_SUCCESS],
      })

      const client = await startApproving(wallet)
      await advance(POLL_INTERVAL_MS)

      const pending = await historyOf(client)
      expect(pending?._queue.status).toBe('RUNNING')
      expect(pending?._storage.transactions['s1.p0']?.execution.status).toBe(
        'signed',
      )
      expect(wallet.receiptReads).toEqual([APPROVE_HASH, APPROVE_HASH])
      expect(getIsApprovalOfEachSentTx(wallet)).toEqual([true])

      await advance(POLL_INTERVAL_MS)
      await advance(ALLOWANCE_READ_INTERVAL_MS)
      expect(wallet.receiptReads).toEqual([
        APPROVE_HASH,
        APPROVE_HASH,
        APPROVE_HASH,
      ])
      expect((await historyOf(client))?._queue.status).toBe('SUCCESS')
      expect(getIsApprovalOfEachSentTx(wallet)).toEqual([true, false])
    })

    test('whose approve’s receipt is reverted fails the Execution with the Prerequisite’s on-chain failure, and the swap is never signed', async () => {
      const wallet = buildApprovingWallet({
        allowances: ['0'],
        receipts: [RECEIPT_REVERTED],
      })

      const client = await startApproving(wallet)

      await expectPrerequisiteFailed(client, {
        reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
        message: 'Prerequisite transaction failed on chain.',
      })
      expect(getIsApprovalOfEachSentTx(wallet)).toEqual([true])
    })

    test('with too little allowance sends, from the first connected account, the approve built from the Prerequisite: its token, and the ERC-20 approve calldata for its spender and amount', async () => {
      const wallet = buildApprovingWallet({
        accounts: ['eip155:1:0xfrom', 'eip155:1:0xowner'],
        allowances: ['0', UNLIMITED],
      })

      await startApproving(
        wallet,
        evmApprove({
          wallet: '0xowner',
          token: '0xusdt',
          spender: '0xAbC0000000000000000000000000000000000123',
          amount: '1000000',
        }),
      )

      expect(getSentRequests(wallet)[0]).toEqual(
        sentRequest('0xfrom', '0xusdt', APPROVE_CALLDATA),
      )
    })

    test('whose approve cannot be built fails with the SDK’s own build failure, and nothing is signed', async () => {
      const wallet = buildApprovingWallet({ allowances: ['0'] })

      const client = await startApproving(
        wallet,
        evmApprove({ amount: 'not-a-number' }),
      )

      await expectPrerequisiteFailed(client, {
        reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
        message: 'Could not build the EVM approve transaction.',
      })
      expect(wallet.sendTransaction).not.toHaveBeenCalled()
    })

    test('whose allowance read rejects, even with hub3’s user-rejected error, fails with the SDK’s allowance read failure, not a rejection', async () => {
      const wallet = buildApprovingWallet({
        allowances: [
          new Hub3Error(
            'PROVIDER_USER_REJECTED_REQUEST',
            'The wallet said no.',
          ),
        ],
      })

      const client = await startApproving(wallet)

      await expectPrerequisiteFailed(client, {
        reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
        message: 'Could not read the current allowance from the node.',
      })
      expect(wallet.sendTransaction).not.toHaveBeenCalled()
    })
  })

  test('`getAllowance` and `getTransactionInfo` reject hub3’s user-rejected error as a WalletPortError 4001 whose cause is the original', async () => {
    const error = new Hub3Error(
      'PROVIDER_USER_REJECTED_REQUEST',
      'The wallet said no.',
    )
    const adapter = hub3EvmAdapter(
      buildProvider(buildWallet({ allowances: [error], receipts: [error] })),
    )

    const rejections = await Promise.all([
      adapter
        .getAllowance({ prerequisite: evmApprove() })
        .catch((error: unknown) => error),
      adapter
        .getTransactionInfo({ hash: APPROVE_HASH })
        .catch((error: unknown) => error),
    ])

    expect(rejections).toHaveLength(2)
    for (const rejection of rejections) {
      expectWalletPortError(rejection, {
        type: 4001,
        message: 'User rejected the transaction',
        cause: error,
      })
    }
  })

  test('`buildTransaction` takes the blockchain from the Prerequisite, builds without switching the network or sending, and a build error rejects as a WalletPortError UNEXPECTED whose cause is the build error', async () => {
    const wallet = buildWallet()
    const adapter = hub3EvmAdapter(buildProvider(wallet))

    const built = await adapter.buildTransaction({
      prerequisite: evmApprove({ blockChain: 'BSC' }),
    })
    const rejection: unknown = await adapter
      .buildTransaction({
        prerequisite: evmApprove({ amount: 'not-a-number' }),
      })
      .catch((error: unknown) => error)

    expect(built).toMatchObject({
      blockChain: 'BSC',
      from: '0xfrom',
      to: '0xtoken',
    })
    expectWalletPortError(rejection, {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      cause: expect.any(SyntaxError),
    })
    expect(wallet.sendTransaction).not.toHaveBeenCalled()
    expect(wallet.connects).toEqual([])
  })

  test('`getTransactionInfo` passes a hash that starts with 0x to the receipt read unchanged', async () => {
    const wallet = buildWallet({ receipts: [RECEIPT_NOT_FOUND] })
    const adapter = hub3EvmAdapter(buildProvider(wallet))

    await expect(
      adapter.getTransactionInfo({ hash: APPROVE_HASH }),
    ).resolves.toBe('pending')
    expect(wallet.receiptReads).toEqual([APPROVE_HASH])
  })

  test('`getTransactionInfo` prepends 0x to a bare hash before the receipt read', async () => {
    const wallet = buildWallet({ receipts: [RECEIPT_NOT_FOUND] })
    const adapter = hub3EvmAdapter(buildProvider(wallet))

    await expect(adapter.getTransactionInfo({ hash: 'approve' })).resolves.toBe(
      'pending',
    )
    expect(wallet.receiptReads).toEqual(['0xapprove'])
  })

  test('`getTransactionInfo` answers pending while the receipt is not found, also when the not-found error is a `cause`', async () => {
    const wrapped = new Error('or_else failed', { cause: RECEIPT_NOT_FOUND })
    const adapter = hub3EvmAdapter(
      buildProvider(
        buildWallet({
          receipts: [RECEIPT_NOT_FOUND, new Error('outer', { cause: wrapped })],
        }),
      ),
    )

    await expect(
      adapter.getTransactionInfo({ hash: APPROVE_HASH }),
    ).resolves.toBe('pending')
    await expect(
      adapter.getTransactionInfo({ hash: APPROVE_HASH }),
    ).resolves.toBe('pending')
  })

  test('`getTransactionInfo` rejects any other error, also one whose `cause` chain never names a missing receipt, as a WalletPortError UNEXPECTED whose cause is that error', async () => {
    const plain = new Error('node down')
    const chained = new Error('outer', { cause: new Error('inner') })
    const adapter = hub3EvmAdapter(
      buildProvider(buildWallet({ receipts: [plain, chained] })),
    )

    const read = async () =>
      adapter
        .getTransactionInfo({ hash: APPROVE_HASH })
        .catch((error: unknown) => error)
    const rejections = [await read(), await read()]

    expectWalletPortError(rejections[0], {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      cause: plain,
    })
    expectWalletPortError(rejections[1], {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      cause: chained,
    })
  })

  describe('a Hyperliquid action', () => {
    test.each<['HYPERLIQUID' | 'flat']>([['HYPERLIQUID'], ['flat']])(
      'with the adapter as the %s `evm` wallet runs to success, signed as typed data by the namespace from the first account, the swap wallet, and posted with the signature split into r, s and v',
      async (placement) => {
        const hyperliquid = stubHyperliquid({
          explorer: [buildExplorerAnswerHoldingWithdraw(HYPERLIQUID_HASH)],
        })
        const wallet = buildHyperliquidWallet()

        const client = await executeWithdrawRouteWith(wallet, placement)

        const view = await historyOf(client)
        expect(view?._queue.status).toBe('SUCCESS')
        expect(wallet.signTypedData?.mock.calls).toEqual([
          [signedTypedData(HYPERLIQUID_WALLET)],
        ])
        expect(wallet.connects).toEqual([])
        expect(hyperliquid.posts[0]).toEqual({
          url: HYPERLIQUID_EXCHANGE_URL,
          body: {
            action: hyperliquidTx().action,
            signature: { r: SIGNATURE_R, s: SIGNATURE_S, v: V_ODD },
            nonce: HYPERLIQUID_NONCE,
          },
        })
        expect(
          view?._storage.transactions.s1?.execution.result.walletResult,
        ).toEqual({ hash: HYPERLIQUID_HASH })
      },
    )

    test.each<[string, Partial<Wallet>]>([
      ['never connected', { connected: false, accounts: null }],
      ['connected with no accounts', { connected: true, accounts: [] }],
    ])(
      'over a provider %s Blocks the run NOT_CONNECTED, without signing or posting',
      async (_, overrides) => {
        const hyperliquid = stubHyperliquid()
        const wallet = buildHyperliquidWallet(overrides)

        const client = await executeWithdrawRouteWith(wallet)

        const view = await historyOf(client)
        expect(view?._queue.status).toBe('BLOCKED')
        expect(view?._queue.blocked).toEqual(HYPERLIQUID_NOT_CONNECTED)
        expect(wallet.signTypedData).not.toHaveBeenCalled()
        expect(hyperliquid.posts).toEqual([])
      },
    )

    test('over a wallet whose first account is another Blocks the run ACCOUNT_MISMATCH, without signing or posting', async () => {
      const hyperliquid = stubHyperliquid()
      const wallet = buildHyperliquidWallet({
        accounts: [
          `eip155:42161:${OTHER_ACCOUNT}`,
          `eip155:42161:${HYPERLIQUID_WALLET}`,
        ],
      })

      const client = await executeWithdrawRouteWith(wallet)

      const view = await historyOf(client)
      expect(view?._queue.status).toBe('BLOCKED')
      expect(view?._queue.blocked).toEqual({
        reason: 'ACCOUNT_MISMATCH',
        metadata: { blockchain: 'HYPERLIQUID', address: HYPERLIQUID_WALLET },
      })
      expect(wallet.signTypedData).not.toHaveBeenCalled()
      expect(hyperliquid.posts).toEqual([])
    })

    test('over a wallet on the wrong network switches it with the bare chain ID, then signs', async () => {
      stubHyperliquid()
      const wallet = buildHyperliquidWallet({ chainId: WRONG_CHAIN_ID })

      const client = await executeWithdrawRouteWith(wallet)

      expect((await historyOf(client))?._queue.status).toBe('SUCCESS')
      expect(wallet.connects).toEqual([SIGNATURE_CHAIN_ID])
      expect(wallet.signTypedData).toHaveBeenCalledTimes(1)
    })

    test('over a wallet still on the wrong network after the switch Blocks the run NETWORK_MISMATCH, without signing or posting', async () => {
      const hyperliquid = stubHyperliquid()
      const wallet = buildHyperliquidWallet({
        chainId: WRONG_CHAIN_ID,
        isStuck: true,
      })

      const client = await executeWithdrawRouteWith(wallet)

      const view = await historyOf(client)
      expect(view?._queue.status).toBe('BLOCKED')
      expect(view?._queue.blocked).toEqual({
        reason: 'NETWORK_MISMATCH',
        metadata: {
          blockchain: 'HYPERLIQUID',
          address: HYPERLIQUID_WALLET,
          requiredChainId: SIGNATURE_CHAIN_ID,
        },
      })
      expect(wallet.connects).toEqual([SIGNATURE_CHAIN_ID])
      expect(wallet.signTypedData).not.toHaveBeenCalled()
      expect(hyperliquid.posts).toEqual([])
    })
  })

  describe('`signTypedData`', () => {
    const request = () => ({
      typedData: withdrawTypedData(),
      chainId: SIGNATURE_CHAIN_ID,
    })

    test('is always defined, and answers the signature the namespace signs from the first account', async () => {
      const wallet = buildHyperliquidWallet()
      const adapter = hub3EvmAdapter(buildProvider(wallet))

      expect(adapter.signTypedData).toBeTypeOf('function')
      await expect(adapter.signTypedData?.(request())).resolves.toBe(SIGNATURE)
      expect(wallet.signTypedData?.mock.calls).toEqual([
        [signedTypedData(HYPERLIQUID_WALLET)],
      ])
    })

    test.each<[string, string, string]>([
      [
        'a `v` other than 27 or 28',
        signatureWith('02'),
        'Invalid signature recovery value: 2, expected 27 or 28',
      ],
      [
        'a length other than 65 bytes',
        signatureWith('1c').slice(0, -BYTE_HEX_LENGTH),
        'Expected 65-byte signature (132 hex chars), got 130',
      ],
    ])(
      'rejects a signature with %s as a WalletPortError UNEXPECTED',
      async (_, signature, message) => {
        const wallet = buildHyperliquidWallet({
          signTypedData: vi.fn(async () => signature),
        })
        const adapter = hub3EvmAdapter(buildProvider(wallet))

        const rejection: unknown = await adapter
          .signTypedData?.(request())
          .catch((error: unknown) => error)

        expectWalletPortError(rejection, { type: 'UNEXPECTED', message })
      },
    )

    test.each<[string, Partial<Wallet>]>([
      ['no connected account', { accounts: [] }],
      ['an account but no connection', { connected: false }],
    ])(
      'while the provider has %s rejects as a WalletPortError UNEXPECTED, without signing',
      async (_, overrides) => {
        const wallet = buildHyperliquidWallet(overrides)
        const adapter = hub3EvmAdapter(buildProvider(wallet))

        const rejection: unknown = await adapter
          .signTypedData?.(request())
          .catch((error: unknown) => error)

        expectWalletPortError(rejection, {
          type: 'UNEXPECTED',
          message: 'Unexpected error',
          cause: new Error(
            `The hub3 provider "${PROVIDER_ID}" has no connected "evm" account to sign with.`,
          ),
        })
        expect(wallet.signTypedData).not.toHaveBeenCalled()
      },
    )

    test('with a namespace without `signTypedData` rejects with its own WalletPortError 4200, not a wrapped throw, and fails a Hyperliquid run CLIENT_UNEXPECTED_BEHAVIOUR', async () => {
      const hyperliquid = stubHyperliquid()
      const wallet = buildHyperliquidWallet({ signTypedData: null })
      const adapter = hub3EvmAdapter(buildProvider(wallet))

      const rejection: unknown = await adapter
        .signTypedData?.(request())
        .catch((error: unknown) => error)

      expectWalletPortError(rejection, {
        type: 4200,
        message: 'The wallet’s hub3 "evm" namespace cannot sign typed data.',
      })
      // A wrapped throw would carry the thrown error as its cause; this one is the adapter's own.
      expect(rejection).not.toHaveProperty('cause')
      const client = await executeWithdrawRouteWith(wallet)
      const view = await historyOf(client)
      expect(view?._queue.status).toBe('FAILED')
      expect(view?._storage.failure).toMatchObject({
        reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
      })
      expect(hyperliquid.posts).toEqual([])
    })

    describe('when the namespace’s `signTypedData` throws', () => {
      async function runThrowing(error: unknown) {
        const hyperliquid = stubHyperliquid()
        const wallet = buildHyperliquidWallet({
          signTypedData: vi.fn(async () => {
            throw error
          }),
        })
        const client = await executeWithdrawRouteWith(wallet)
        const view = await historyOf(client)
        expect(view?._queue.status).toBe('FAILED')
        expect(hyperliquid.posts).toEqual([])
        return view
      }

      test('a SignerError reaches the Execution failure with its own code and detail', async () => {
        const error = signerError(
          SignerErrorCode.SIGN_TX_ERROR,
          'Wallet said no',
          { message: 'bad typed data' },
        )

        const view = await runThrowing(error)

        expect(view?._storage.failure).toMatchObject({
          reasonCode: 'CALL_WALLET_FAILED',
          message: error.message,
          detail: 'Wallet said no',
        })
      })

      test('hub3’s user-rejected error fails the Execution USER_REJECT and reports it, with ‘User rejected the transaction’ as the detail', async () => {
        const view = await runThrowing(
          new Hub3Error(
            'PROVIDER_USER_REJECTED_REQUEST',
            'The wallet said no.',
          ),
        )

        expect(view?._storage.failure).toEqual({
          reasonCode: 'USER_REJECT',
          message: 'User rejected the transaction',
          detail: 'User rejected the transaction',
        })
        expect(httpClient.reportFailure).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'USER_REJECT',
            reason: 'User rejected the transaction',
          }),
        )
      })

      test('anything else fails the Execution CALL_WALLET_FAILED, with its message as the detail', async () => {
        const view = await runThrowing(new Error('RPC down'))

        expect(view?._storage.failure).toEqual({
          reasonCode: 'CALL_WALLET_FAILED',
          ...getSignerErrorDetail(SignerErrorCode.SIGN_TX_ERROR, 'RPC down'),
        })
      })

      test('an Error rejects as a WalletPortError SIGN_TX_ERROR with its message as the detail, whose cause is the original', async () => {
        const error = new Error('RPC down')
        const adapter = hub3EvmAdapter(
          buildProvider(
            buildHyperliquidWallet({
              signTypedData: vi.fn(async () => {
                throw error
              }),
            }),
          ),
        )

        const rejection: unknown = await adapter
          .signTypedData?.(request())
          .catch((error: unknown) => error)

        const { message, detail } = getSignerErrorDetail(
          SignerErrorCode.SIGN_TX_ERROR,
          'RPC down',
        )
        expectWalletPortError(rejection, {
          type: 'SIGN_TX_ERROR',
          message,
          metadata: { detail },
          cause: error,
        })
      })

      test('hub3’s user-rejected error rejects as a WalletPortError 4001 whose cause is the original', async () => {
        const error = new Hub3Error(
          'PROVIDER_USER_REJECTED_REQUEST',
          'The wallet said no.',
        )
        const adapter = hub3EvmAdapter(
          buildProvider(
            buildHyperliquidWallet({
              signTypedData: vi.fn(async () => {
                throw error
              }),
            }),
          ),
        )

        const rejection: unknown = await adapter
          .signTypedData?.(request())
          .catch((error: unknown) => error)

        expectWalletPortError(rejection, {
          type: 4001,
          message: 'User rejected the transaction',
          cause: error,
        })
      })
    })
  })
})
