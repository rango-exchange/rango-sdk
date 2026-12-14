// The EVM signing helpers the hub3 EVM adapter runs on its hub3 `evm` namespace.
import type { EvmNamespace } from './evmSigning.js'
import type { EvmActions, ProviderAPI } from '@hub3js/evm'
import type { mainAPI } from 'rango-types'
import type { TransactionReceipt } from 'viem'

import {
  createStore,
  Hub3Error,
  NamespaceBuilder,
  ProviderBuilder,
} from '@hub3js/core'
import { viemWalletAdapter } from '@hub3js/evm'
import { WalletPortError } from '@rango-dev/sdk-wallet-port-error'
import { fromPartial } from '@total-typescript/shoehorn'
import { SignerError, SignerErrorCode, TransactionType } from 'rango-types'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  expectWalletPortError,
  hyperliquidTypedData,
  SIGNATURE_CHAIN_ID,
  signatureWith,
} from '../tests/support.js'

import {
  convertToViemTypedData,
  throwIfHyperliquidSignatureIsInvalid,
  trySignAndSendEvmTransaction,
  trySignEvmTypedData,
  tryWaitForEvmTransaction,
} from './evmSigning.js'

type Hex = `0x${string}`
type WaitParams = {
  hash: Hex
  onReplaced?: (replacement: {
    reason: 'cancelled' | 'replaced' | 'repriced'
  }) => void
}
// The namespace actions a wait test stubs; each is registered only when given.
type StubbedActions = {
  getChainId?: () => unknown
  waitForTransactionReceipt?: (params: WaitParams) => Promise<unknown>
  resolveTransactionHash?: (hash: string) => Promise<unknown>
  signTypedData?: () => Promise<unknown>
}

const PROVIDER_ID = 'test-wallet'
const ADDRESS = '0x1111111111111111111111111111111111111111'
const TO = '0x2222222222222222222222222222222222222222'
const HASH_BYTES = 32
const HASH: Hex = `0x${'ab'.repeat(HASH_BYTES)}`
const REPLACEMENT_HASH: Hex = `0x${'cd'.repeat(HASH_BYTES)}`
const SAFE_HASH: Hex = `0x${'ef'.repeat(HASH_BYTES)}`
const TEST_WALLET_METADATA = {
  name: 'Test Wallet',
  icon: 'https://example.com/icon.svg',
  extensions: { homepage: 'https://example.com' },
}
const TENDERLY_URL = `https://api.tenderly.co/api/v1/public-contract/1/tx/${HASH}`
const HYPERLIQUID_PRIMARY_TYPE = 'HyperliquidTransaction:Withdraw'
// Hyperliquid's signature chain, Arbitrum One, as a number.
const ARBITRUM_CHAIN_ID = 42161
// The hex characters of one byte, trimmed off a signature to give it the wrong length.
const BYTE_HEX_LENGTH = 2

function createEvmTransaction(
  overrides: Partial<mainAPI.EvmTransaction> = {},
): mainAPI.EvmTransaction {
  return {
    type: TransactionType.EVM,
    blockChain: 'ETH',
    isApprovalTx: false,
    from: ADDRESS,
    to: TO,
    data: '0xabcdef',
    value: null,
    nonce: null,
    gasLimit: '21000',
    gasPrice: null,
    maxFeePerGas: '30000000000',
    maxPriorityFeePerGas: '1000000000',
    prerequisites: [],
    ...overrides,
  }
}

/*
 * A namespace with viem's wallet actions over a fake EIP-1193 provider, so the exact `eth_sendTransaction` and
 * `eth_signTypedData_v4` params can be asserted. The wallet is connected on chain 1 with `accounts`.
 */
function createNamespace(
  sendTransaction: (params: unknown) => unknown = () => HASH,
  accounts: string[] = [`eip155:1:${ADDRESS}`],
) {
  const request = vi.fn(
    async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === 'eth_sendTransaction') {
        return sendTransaction(params?.[0])
      }
      if (method === 'eth_signTypedData_v4') {
        return signatureWith('1b')
      }
      if (method === 'eth_chainId') {
        return '0x1'
      }
      throw new Error(`Unexpected method: ${method}`)
    },
  )
  const instance = fromPartial<ProviderAPI>({ request })

  const evm = new NamespaceBuilder<EvmActions>('EVM', PROVIDER_ID)
    .action('getChainId', async () => '0x1')
    .action(viemWalletAdapter(() => instance))
    .build()
  const provider = new ProviderBuilder(PROVIDER_ID, { store: createStore() })
    .config('metadata', TEST_WALLET_METADATA)
    .add('evm', evm)
    .build()
  provider.init()

  const [, setState] = evm.state()
  setState('connected', true)
  setState('accounts', accounts)
  setState('network', '0x1')

  return { namespace: evm, request }
}

// A connected namespace on chain 1 with only `actions`, stubbed, so no wait polls a real client.
function createStubbedNamespace(
  actions: StubbedActions,
  { connected = true }: { connected?: boolean } = {},
): EvmNamespace {
  const builder = new NamespaceBuilder<EvmActions>('EVM', PROVIDER_ID)
  for (const [name, action] of Object.entries(actions)) {
    builder.action(
      name as never,
      ((_context: unknown, ...params: unknown[]) =>
        Reflect.apply(action, undefined, params)) as never,
    )
  }
  const evm = builder.build()
  new ProviderBuilder(PROVIDER_ID, { store: createStore() })
    .config('metadata', TEST_WALLET_METADATA)
    .add('evm', evm)
    .build()
    .init()
  const [, setState] = evm.state()
  setState('connected', connected)
  setState('accounts', [`eip155:1:${ADDRESS}`])
  return evm
}

function sentParams(request: ReturnType<typeof createNamespace>['request']) {
  return request.mock.calls
    .map(([args]) => args)
    .filter(({ method }) => method === 'eth_sendTransaction')
    .map(({ params }) => params?.[0])
}

function buildReceipt(
  overrides: Partial<TransactionReceipt> = {},
): TransactionReceipt {
  return fromPartial<TransactionReceipt>({
    status: 'success',
    transactionHash: HASH,
    ...overrides,
  })
}

// `error`'s causes, outermost first.
function getCauses(error: unknown): unknown[] {
  const causes: unknown[] = []
  let current = error
  while (current instanceof Error && current.cause !== undefined) {
    causes.push(current.cause)
    current = current.cause
  }
  return causes
}

// The rejection of `promise`, or `undefined` when it resolves.
async function catchRejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  )
}

// What the SDK hands `signTypedData` for a Hyperliquid withdraw3, as ethers takes it.
function buildEthersTypedData() {
  const typedData = hyperliquidTypedData(HYPERLIQUID_PRIMARY_TYPE)
  return {
    domain: typedData.domain,
    types: typedData.types,
    value: typedData.message,
  }
}

function stubTenderly(answer: unknown, ok = true) {
  const fetch = vi.fn(async () =>
    fromPartial<Response>({ ok, json: async () => answer }),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('trySignAndSendEvmTransaction', () => {
  test('sends hex quantities, gas and an explicit zero value', async () => {
    const { namespace, request } = createNamespace()

    const result = await trySignAndSendEvmTransaction(
      namespace,
      createEvmTransaction(),
      ADDRESS,
      '1',
    )

    expect(result).toEqual({ hash: HASH })
    expect(sentParams(request)).toEqual([
      {
        from: ADDRESS,
        to: TO,
        data: '0xabcdef',
        value: '0x0',
        gas: '0x5208',
        maxFeePerGas: '0x6fc23ac00',
        maxPriorityFeePerGas: '0x3b9aca00',
      },
    ])
  })

  test('sends a legacy gas price and a nonce when given', async () => {
    const { namespace, request } = createNamespace()

    await trySignAndSendEvmTransaction(
      namespace,
      createEvmTransaction({
        value: '1000',
        nonce: '7',
        gasPrice: '20000000000',
        maxFeePerGas: null,
        maxPriorityFeePerGas: null,
      }),
      ADDRESS,
      '1',
    )

    expect(sentParams(request)[0]).toMatchObject({
      value: '0x3e8',
      nonce: '0x7',
      gasPrice: '0x4a817c800',
    })
  })

  test('retries without EIP-1559 fees when the wallet rejects them, and logs the retry', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    let attempts = 0
    const { namespace, request } = createNamespace(() => {
      attempts++
      if (attempts === 1) {
        throw new Error('EIP-1559 is not supported')
      }
      return HASH
    })

    await trySignAndSendEvmTransaction(
      namespace,
      createEvmTransaction({ gasPrice: '20000000000' }),
      ADDRESS,
      '1',
    )

    const [first, retry] = sentParams(request)
    expect(first).toHaveProperty('maxFeePerGas')
    expect(retry).not.toHaveProperty('maxFeePerGas')
    expect(retry).toMatchObject({ gasPrice: '0x4a817c800' })
    expect(log).toHaveBeenCalledWith(
      'retrying EIP-1559 error without v2 fields ...',
    )
  })

  test('reports a user rejection as a WalletPortError 4001 whose cause chain holds the original', async () => {
    const thrown = Object.assign(new Error('User rejected the request.'), {
      code: 4001,
    })
    const { namespace } = createNamespace(() => {
      throw thrown
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    )

    expectWalletPortError(error, {
      type: 4001,
      message: 'User rejected the transaction',
      metadata: { detail: 'User rejected the transaction' },
    })
    expect(getCauses(error)).toContain(thrown)
  })

  test('reports a rejection sent as an internal error (e.g. Bitget) as a WalletPortError 4001', async () => {
    const { namespace } = createNamespace(() => {
      // The wallet throws its raw EIP-1193 error, a plain object.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw { code: -32603, message: 'User rejected the request' }
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    )

    expectWalletPortError(error, {
      type: 4001,
      message: 'User rejected the transaction',
      metadata: { detail: 'User rejected the transaction' },
    })
  })

  test("reports other internal errors with the wallet's message", async () => {
    const { namespace } = createNamespace(() => {
      // The wallet throws its raw EIP-1193 error, a plain object.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw { code: -32603, message: 'execution reverted' }
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    )

    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: 'execution reverted' },
    })
  })

  test("fails when the wallet resolves with 'null' instead of a hash", async () => {
    const { namespace } = createNamespace(() => 'null')

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    )

    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: expect.stringMatching(/invalid hash.*hash=null/) },
    })
  })

  test("fails when the legacy gas retry resolves with 'null'", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    let attempts = 0
    const { namespace, request } = createNamespace(() => {
      attempts++
      if (attempts === 1) {
        throw new Error('EIP-1559 is not supported')
      }
      return 'null'
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction({ gasPrice: '20000000000' }),
        ADDRESS,
        '1',
      ),
    )

    expect(sentParams(request)).toHaveLength(2)
    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: expect.stringMatching(/invalid hash.*hash=null/) },
    })
  })

  test('keeps the context the wallet attached to its error reachable along the cause chain', async () => {
    const context = { peering: { name: 'Rainbow' }, code: 5000 }
    const thrown = Object.assign(new Error('Relay request failed'), { context })
    const { namespace } = createNamespace(() => {
      throw thrown
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    )

    expect(getCauses(error)).toContain(thrown)
    expect(getCauses(error)).toContainEqual(
      expect.objectContaining({ context }),
    )
  })

  test("refuses to send when the wallet's chain doesn't match", async () => {
    const { namespace, request } = createNamespace()

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '137',
      ),
    )

    expectWalletPortError(error, {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      metadata: {
        detail:
          "Wallet chainId: '1' doesn't match with required chainId: '137' for tx.",
      },
    })
    expect(error).not.toHaveProperty('cause')
    expect(sentParams(request)).toHaveLength(0)
  })

  test("refuses to send when the wallet's address doesn't match", async () => {
    const { namespace, request } = createNamespace()

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        '0x3333333333333333333333333333333333333333',
        '1',
      ),
    )

    expectWalletPortError(error, {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      metadata: {
        detail: `Wallet address: '${ADDRESS}' doesn't match with required address: '0x3333333333333333333333333333333333333333' for tx.`,
      },
    })
    expect(error).not.toHaveProperty('cause')
    expect(sentParams(request)).toHaveLength(0)
  })

  test('skips the chain check when no chain ID is given', async () => {
    const { namespace, request } = createNamespace()

    await expect(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        null,
      ),
    ).resolves.toEqual({ hash: HASH })
    expect(sentParams(request)).toHaveLength(1)
  })

  test('checks the address against the first valid CAIP-10 account, skipping a malformed one ahead of it', async () => {
    const { namespace, request } = createNamespace(undefined, [
      'not-a-caip-id',
      `eip155:1:${ADDRESS}`,
    ])

    await expect(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        '1',
      ),
    ).resolves.toEqual({ hash: HASH })
    expect(sentParams(request)).toHaveLength(1)
  })

  test('throws a WalletPortError 4200 with no metadata or cause when the namespace has no `sendTransaction`', async () => {
    const namespace = createStubbedNamespace({ getChainId: async () => '0x1' })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        null,
      ),
    )

    expectWalletPortError(error, {
      type: 4200,
      message: "'executeEvmTransaction' is not supported by the signer",
    })
    expect(error).not.toHaveProperty('metadata')
    expect(error).not.toHaveProperty('cause')
  })

  describe('reports as a WalletPortError 4001', () => {
    test.each<[string, () => unknown]>([
      [
        'a 4001 wrapped by viem, found along the `cause` chain',
        () => {
          throw new Error('An internal error was received.', {
            cause: { code: 4001, message: 'denied' },
          })
        },
      ],
      [
        "Trezor's rejection text",
        () => {
          throw new Error('User rejected the transaction.')
        },
      ],
      [
        "hub3's user-rejected error",
        () => {
          throw new Hub3Error(
            'PROVIDER_USER_REJECTED_REQUEST',
            'The wallet said no.',
          )
        },
      ],
    ])('%s', async (_, sendTransaction) => {
      const { namespace } = createNamespace(sendTransaction)

      const error = await catchRejection(
        trySignAndSendEvmTransaction(
          namespace,
          createEvmTransaction(),
          ADDRESS,
          null,
        ),
      )

      expectWalletPortError(error, {
        type: 4001,
        message: 'User rejected the transaction',
        metadata: { detail: 'User rejected the transaction' },
      })
    })
  })

  test("reports Ledger's 'Action denied by user' as a send error, not a rejection", async () => {
    const { namespace } = createNamespace(() => {
      throw new Error('Action denied by user')
    })

    const error = await catchRejection(
      trySignAndSendEvmTransaction(
        namespace,
        createEvmTransaction(),
        ADDRESS,
        null,
      ),
    )

    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: 'Action denied by user' },
    })
  })
})

describe('trySignEvmTypedData', () => {
  test('signs the converted typed data from `address`, with a numeric chainId in the signed domain', async () => {
    const { namespace, request } = createNamespace()

    const signature = await trySignEvmTypedData(
      namespace,
      convertToViemTypedData(buildEthersTypedData()),
      ADDRESS,
    )

    expect(signature).toBe(signatureWith('1b'))
    const call = request.mock.calls.find(
      ([{ method }]) => method === 'eth_signTypedData_v4',
    )
    const [address, json] = call?.[0].params ?? []
    expect(address).toBe(ADDRESS)
    expect(JSON.parse(String(json))).toMatchObject({
      domain: { chainId: ARBITRUM_CHAIN_ID },
      primaryType: HYPERLIQUID_PRIMARY_TYPE,
    })
  })

  test('reports a failure as a WalletPortError SIGN_TX_ERROR, and a rejection as a WalletPortError 4001', async () => {
    const failing = createStubbedNamespace({
      signTypedData: async () => {
        throw new Error('RPC down')
      },
    })
    const rejecting = createStubbedNamespace({
      signTypedData: async () => {
        throw Object.assign(new Error('User rejected the request.'), {
          code: 4001,
        })
      },
    })
    const typedData = convertToViemTypedData(buildEthersTypedData())

    const failure = await catchRejection(
      trySignEvmTypedData(failing, typedData, ADDRESS),
    )
    const rejection = await catchRejection(
      trySignEvmTypedData(rejecting, typedData, ADDRESS),
    )

    expectWalletPortError(failure, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
      metadata: { detail: 'RPC down' },
    })
    expectWalletPortError(rejection, {
      type: 4001,
      message: 'User rejected the transaction',
      metadata: { detail: 'User rejected the transaction' },
    })
  })
})

// What a namespace whose `signTypedData` throws `thrown` rejects `trySignEvmTypedData` with.
async function catchSignTypedDataRejection(thrown: unknown): Promise<unknown> {
  const namespace = createStubbedNamespace({
    signTypedData: async () => {
      throw thrown
    },
  })
  return catchRejection(
    trySignEvmTypedData(
      namespace,
      convertToViemTypedData(buildEthersTypedData()),
      ADDRESS,
    ),
  )
}

describe('a wallet error converted into a WalletPortError', () => {
  test.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['an empty string', ''],
    ['zero', 0],
  ])(
    'that is %s becomes the default SIGN_TX_ERROR with no metadata or cause',
    async (_, thrown) => {
      const error = await catchSignTypedDataRejection(thrown)

      expectWalletPortError(error, {
        type: 'SIGN_TX_ERROR',
        message: 'Error signing the transaction',
      })
      expect(error).not.toHaveProperty('metadata')
      expect(error).not.toHaveProperty('cause')
    },
  )

  test('that is an object whose `error` is not a string becomes the default SIGN_TX_ERROR with no metadata, with the original as the cause', async () => {
    const thrown = { error: { code: 5 } }
    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
      cause: thrown,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('that is an object whose `error` is a string takes it as the detail, with the original as the cause', async () => {
    const thrown = { error: 'nonce too low' }

    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
      metadata: { detail: 'nonce too low' },
      cause: thrown,
    })
  })

  test('that is another object takes its JSON as the detail, with the original as the cause', async () => {
    const thrown = { code: -32000, reason: 'nonce too low' }

    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
      metadata: { detail: '{"code":-32000,"reason":"nonce too low"}' },
      cause: thrown,
    })
  })

  test('that is an object holding a BigInt becomes UNEXPECTED, with the stringify TypeError as the detail and the cause', async () => {
    const error = await catchSignTypedDataRejection({ value: BigInt(1) })

    expectWalletPortError(error, {
      type: 'UNEXPECTED',
      message: 'Unexpected error',
      metadata: { detail: 'Do not know how to serialize a BigInt' },
      cause: expect.any(TypeError),
    })
  })

  test('that cannot be stringified for a reason that reads as a rejection becomes a 4001, with the stringify error as the cause', async () => {
    const stringifyError = new Error('user rejected')
    const thrown = {
      toJSON: () => {
        throw stringifyError
      },
    }

    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 4001,
      message: 'User rejected the transaction',
      metadata: { detail: 'User rejected the transaction' },
      cause: stringifyError,
    })
  })

  test('whose message is itself an Error takes that Error’s message as the detail, with the original as the cause', async () => {
    const thrown = new Error('outer')
    Object.defineProperty(thrown, 'message', {
      value: new Error('nonce too low'),
    })

    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
      metadata: { detail: 'nonce too low' },
      cause: thrown,
    })
  })

  test.each<[string, unknown]>([
    ['a string', 'User denied the signature'],
    [
      'an object, in a field the cause chain does not check',
      { reason: 'User denied' },
    ],
    [
      'viem’s `shortMessage`',
      Object.assign(new Error('Signing failed'), {
        shortMessage: 'Request rejected',
      }),
    ],
  ])(
    'whose message reads as a rejection, in %s, becomes a 4001 with the original as the cause',
    async (_, thrown) => {
      const error = await catchSignTypedDataRejection(thrown)

      expectWalletPortError(error, {
        type: 4001,
        message: 'User rejected the transaction',
        metadata: { detail: 'User rejected the transaction' },
        cause: thrown,
      })
    },
  )

  test('that is a SignerError becomes the WalletPortError its code maps to, with itself as the cause', async () => {
    const thrown = new SignerError(
      SignerErrorCode.SEND_TX_ERROR,
      undefined,
      'nonce too low',
    )

    const error = await catchSignTypedDataRejection(thrown)

    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: 'nonce too low' },
      cause: thrown,
    })
  })

  test('that is a WalletPortError is thrown as it is', async () => {
    const thrown = new WalletPortError('UNEXPECTED', 'Wallet said no')

    await expect(catchSignTypedDataRejection(thrown)).resolves.toBe(thrown)
  })
})

describe('tryWaitForEvmTransaction', () => {
  test('answers the hash of the mined receipt', async () => {
    const waitForTransactionReceipt = vi.fn(async () => buildReceipt())
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt,
    })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
    expect(waitForTransactionReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ hash: HASH }),
    )
  })

  test('accepts a numeric chain ID from the wallet', async () => {
    const waitForTransactionReceipt = vi.fn(async () => buildReceipt())
    const namespace = createStubbedNamespace({
      getChainId: async () => 1,
      waitForTransactionReceipt,
    })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
    expect(waitForTransactionReceipt).toHaveBeenCalledTimes(1)
  })

  test('follows a Safe transaction hash to the on-chain hash the wallet resolves', async () => {
    const waitForTransactionReceipt = vi.fn(async ({ hash }: WaitParams) =>
      buildReceipt({ transactionHash: hash }),
    )
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      resolveTransactionHash: async () => HASH,
      waitForTransactionReceipt,
    })

    await expect(
      tryWaitForEvmTransaction(namespace, SAFE_HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
    expect(waitForTransactionReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ hash: HASH }),
    )
  })

  test('answers the hash it was given, without waiting, when the wallet resolves it to no hash', async () => {
    const waitForTransactionReceipt = vi.fn(async () => buildReceipt())
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      resolveTransactionHash: async () => undefined,
      waitForTransactionReceipt,
    })

    await expect(
      tryWaitForEvmTransaction(namespace, SAFE_HASH, '0x1'),
    ).resolves.toEqual({ hash: SAFE_HASH })
    expect(waitForTransactionReceipt).not.toHaveBeenCalled()
  })

  test('answers the hash, without waiting, when reading the wallet’s chain throws synchronously', async () => {
    const waitForTransactionReceipt = vi.fn(async () => buildReceipt())
    const namespace = createStubbedNamespace({
      getChainId: () => {
        throw new Error('No chain')
      },
      waitForTransactionReceipt,
    })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
    expect(waitForTransactionReceipt).not.toHaveBeenCalled()
  })

  test('answers the replacement’s hash when the transaction is replaced', async () => {
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt: async ({ onReplaced }) => {
        onReplaced?.({ reason: 'replaced' })
        return buildReceipt({ transactionHash: REPLACEMENT_HASH })
      },
    })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: REPLACEMENT_HASH })
  })

  test('throws a WalletPortError SEND_TX_ERROR with no cause when the transaction is replaced and canceled', async () => {
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt: async ({ onReplaced }) => {
        onReplaced?.({ reason: 'cancelled' })
        return buildReceipt({ transactionHash: REPLACEMENT_HASH })
      },
    })

    const error = await catchRejection(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    )

    expectWalletPortError(error, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: 'Transaction replaced and canceled by user' },
    })
    expect(error).not.toHaveProperty('cause')
  })

  test('throws a WalletPortError TX_FAILED_IN_BLOCKCHAIN with Tenderly’s reason and no cause when a reverted transaction has one', async () => {
    const fetch = stubTenderly({ error_message: 'execution reverted: STF' })
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt: async () =>
        buildReceipt({ status: 'reverted' }),
    })

    const error = await catchRejection(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    )

    expectWalletPortError(error, {
      type: 'TX_FAILED_IN_BLOCKCHAIN',
      message: 'Transaction failed in blockchain',
      metadata: { detail: 'execution reverted: STF' },
    })
    expect(error).not.toHaveProperty('cause')
    expect(fetch).toHaveBeenCalledWith(TENDERLY_URL, { method: 'GET' })
  })

  test('throws a WalletPortError 4001 with no cause when Tenderly’s reason reads as a rejection', async () => {
    stubTenderly({ error_message: 'execution reverted: user rejected' })
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt: async () =>
        buildReceipt({ status: 'reverted' }),
    })

    const error = await catchRejection(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    )

    expectWalletPortError(error, {
      type: 4001,
      message: 'User rejected the transaction',
      metadata: { detail: 'User rejected the transaction' },
    })
    expect(error).not.toHaveProperty('cause')
  })

  test('asks Tenderly with a decimal chain ID as given', async () => {
    const fetch = stubTenderly({ error_message: 'execution reverted' })
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x38',
      waitForTransactionReceipt: async () =>
        buildReceipt({ status: 'reverted' }),
    })

    await catchRejection(tryWaitForEvmTransaction(namespace, HASH, '56'))

    expect(fetch).toHaveBeenCalledWith(
      `https://api.tenderly.co/api/v1/public-contract/56/tx/${HASH}`,
      { method: 'GET' },
    )
  })

  test.each<[string, () => void]>([
    ['has no reason', () => stubTenderly({})],
    ['answers an error status', () => stubTenderly({}, false)],
    [
      'cannot be reached',
      () =>
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => {
            throw new Error('offline')
          }),
        ),
    ],
  ])(
    'answers the hash of a reverted transaction when Tenderly %s',
    async (_, stubFetch) => {
      stubFetch()
      const namespace = createStubbedNamespace({
        getChainId: async () => '0x1',
        waitForTransactionReceipt: async () =>
          buildReceipt({ status: 'reverted' }),
      })

      await expect(
        tryWaitForEvmTransaction(namespace, HASH, '0x1'),
      ).resolves.toEqual({ hash: HASH })
    },
  )

  test('answers the hash when the receipt wait times out', async () => {
    const namespace = createStubbedNamespace({
      getChainId: async () => '0x1',
      waitForTransactionReceipt: async () => {
        throw Object.assign(new Error('Timed out'), {
          name: 'WaitForTransactionReceiptTimeoutError',
        })
      },
    })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
  })

  test.each<[string, StubbedActions, string | undefined, boolean]>([
    ['the wallet is disconnected', {}, '0x1', false],
    ['there is no chain ID', {}, undefined, true],
    ['the chain ID is empty', {}, '', true],
    ['the wallet is on another chain', {}, '0x38', true],
  ])(
    'answers the hash without waiting when %s',
    async (_, __, chainId, connected) => {
      const waitForTransactionReceipt = vi.fn(async () => buildReceipt())
      const namespace = createStubbedNamespace(
        { getChainId: async () => '0x1', waitForTransactionReceipt },
        { connected },
      )

      await expect(
        tryWaitForEvmTransaction(namespace, HASH, chainId),
      ).resolves.toEqual({ hash: HASH })
      expect(waitForTransactionReceipt).not.toHaveBeenCalled()
    },
  )

  test('answers the hash when the namespace has no receipt wait', async () => {
    const namespace = createStubbedNamespace({ getChainId: async () => '0x1' })

    await expect(
      tryWaitForEvmTransaction(namespace, HASH, '0x1'),
    ).resolves.toEqual({ hash: HASH })
  })

  test('rethrows a WalletPortError, converts a SignerError into one, and answers the hash for anything else thrown', async () => {
    const walletPortError = new WalletPortError(
      'SEND_TX_ERROR',
      'Wallet said no',
    )
    const signerError = new SignerError(
      SignerErrorCode.SEND_TX_ERROR,
      undefined,
      'nonce too low',
    )
    const throwing = (error: unknown) =>
      createStubbedNamespace({
        getChainId: async () => '0x1',
        waitForTransactionReceipt: async () => {
          throw error
        },
      })

    await expect(
      tryWaitForEvmTransaction(throwing(walletPortError), HASH, '0x1'),
    ).rejects.toBe(walletPortError)
    const converted = await catchRejection(
      tryWaitForEvmTransaction(throwing(signerError), HASH, '0x1'),
    )
    expectWalletPortError(converted, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
      metadata: { detail: 'nonce too low' },
      cause: signerError,
    })
    await expect(
      tryWaitForEvmTransaction(
        throwing(
          new Hub3Error(
            'PROVIDER_USER_REJECTED_REQUEST',
            'The wallet said no.',
          ),
        ),
        HASH,
        '0x1',
      ),
    ).resolves.toEqual({ hash: HASH })
  })
})

describe('convertToViemTypedData', () => {
  test('converts the SDK’s Hyperliquid typed data into viem’s typed data with only its primary type, dropping `EIP712Domain`', () => {
    const typedData = hyperliquidTypedData(HYPERLIQUID_PRIMARY_TYPE)

    expect(convertToViemTypedData(buildEthersTypedData())).toEqual({
      domain: typedData.domain,
      types: {
        [HYPERLIQUID_PRIMARY_TYPE]: typedData.types[HYPERLIQUID_PRIMARY_TYPE],
      },
      primaryType: HYPERLIQUID_PRIMARY_TYPE,
      message: typedData.message,
    })
  })

  test('turns a string `domain.chainId` into a number', () => {
    const typedData = buildEthersTypedData()

    const converted = convertToViemTypedData({
      ...typedData,
      domain: { ...typedData.domain, chainId: SIGNATURE_CHAIN_ID },
    })

    expect(converted.domain?.chainId).toBe(ARBITRUM_CHAIN_ID)
  })

  test.each<[string, unknown]>([
    ['not an object', 'typed data'],
    ['without `types`', { domain: {}, value: {} }],
    [
      'with two types besides `EIP712Domain`',
      {
        domain: {},
        types: { First: [], Second: [] },
        value: {},
      },
    ],
    ['with only `EIP712Domain`', { types: { EIP712Domain: [] }, value: {} }],
    ['without a `value` object', { types: { First: [] }, value: 'x' }],
    [
      'with a domain that is not an object',
      { domain: 1, types: { First: [] }, value: {} },
    ],
  ])(
    'throws a WalletPortError UNEXPECTED for typed data %s',
    (_, typedData) => {
      expect(() => convertToViemTypedData(typedData)).toThrow(WalletPortError)
      expect(() => convertToViemTypedData(typedData)).toThrow(
        expect.objectContaining({ type: 'UNEXPECTED' }),
      )
    },
  )
})

describe('throwIfHyperliquidSignatureIsInvalid', () => {
  test.each(['1b', '1c', '00', '01'])('accepts a v of %s', (v) => {
    expect(() =>
      throwIfHyperliquidSignatureIsInvalid(signatureWith(v)),
    ).not.toThrow()
  })

  test('refuses a v of 02', () => {
    expect(() =>
      throwIfHyperliquidSignatureIsInvalid(signatureWith('02')),
    ).toThrow('Invalid signature recovery value: 2, expected 27 or 28')
  })

  test('refuses a signature of 130 characters', () => {
    expect(() =>
      throwIfHyperliquidSignatureIsInvalid(
        signatureWith('1b').slice(0, -BYTE_HEX_LENGTH),
      ),
    ).toThrow('Expected 65-byte signature (132 hex chars), got 130')
  })
})
