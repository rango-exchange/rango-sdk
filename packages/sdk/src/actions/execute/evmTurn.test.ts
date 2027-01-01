import 'fake-indexeddb/auto'

import type { RecordedEvent } from '../../../tests/support.js'
import type * as Sdk from '../../mod.js'

import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  advance,
  approvingNamespaces,
  chain,
  confirmQuote,
  createExecutionClient,
  createTxResponse,
  EVM_INFO,
  evmApprove,
  evmBlockchains,
  evmTx,
  EXECUTION_OPTIONS,
  expectPrerequisiteFailed,
  hang,
  historyOf,
  httpClient,
  hyperliquidTx,
  nameOf,
  onEthAndBsc,
  recordingNamespaces,
  reloadOn,
  resumeExecutions,
  scriptCreateTransaction,
  settle,
  SIGNATURE_CHAIN_ID,
  signatureWith,
  statusResponse,
  stubHyperliquid,
  stubWindow,
  typedSigningNamespaces,
  UNLIMITED,
  viewOf,
  withHyperliquid,
} from '../../../tests/support.js'

const POLL_INTERVAL_MS = 5_000
const ALLOWANCE_READ_INTERVAL_MS = 3_000
const ALLOWANCE_TIMEOUT_MS = 30_000
const APPROVE_AND_BOTH_MAIN_SIGNS = 3

function holdSign(port: ReturnType<typeof recordingNamespaces>) {
  const held = Promise.withResolvers<{ hash: string }>()
  port.wallet.evm.signAndSend.mockImplementationOnce(async () => held.promise)
  return held
}

function holdAccount(port: ReturnType<typeof recordingNamespaces>) {
  const held = Promise.withResolvers<string | null>()
  port.wallet.evm.getAccount.mockImplementationOnce(async () => held.promise)
  return held
}

async function start(
  client: Sdk.RangoClient,
  requestId: string,
): Promise<void> {
  await confirmQuote(client, requestId)
  await client.execute(requestId, EXECUTION_OPTIONS)
  await settle()
}

function namesOf(events: RecordedEvent[], requestId: string): string[] {
  return events
    .filter((event) => viewOf(event)._queue.id === requestId)
    .map((event) => nameOf(event))
}

function scriptApprove(): void {
  httpClient.createTransaction.mockResolvedValueOnce(
    createTxResponse(evmTx({ prerequisites: [evmApprove()] })),
  )
}

function scriptLegacy(): void {
  scriptCreateTransaction()
  httpClient.checkStatus.mockResolvedValue(statusResponse())
  httpClient.reportFailure.mockResolvedValue(undefined)
}

describe('EVM wallets are prompted one at a time', () => {
  let factory = new IDBFactory()

  beforeEach(() => {
    factory = new IDBFactory()
    reloadOn(factory)
    scriptLegacy()
    stubWindow()
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('a second Execution waits for the first signature, not for its status, and says so', async () => {
    const port = recordingNamespaces()
    const held = holdSign(port)
    const { client, events } = await createExecutionClient(port)

    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)
    expect(port.wallet.evm.getChainId).toHaveBeenCalledTimes(1)
    expect(namesOf(events, 'request-2')).toContain('step1:wait_for_evm_wallet')
    expect(namesOf(events, 'request-2')).not.toContain('step1:evm_wallet_free')

    held.resolve({ hash: '0xheld' })
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
    expect(
      namesOf(events, 'request-2').filter((name) =>
        /wait_for_evm_wallet|evm_wallet_free|send_tx/.test(name),
      ),
    ).toEqual([
      'step1:wait_for_evm_wallet',
      'step1:evm_wallet_free',
      'step1:send_tx',
    ])
    expect(namesOf(events, 'request-1')).not.toContain(
      'step1:wait_for_evm_wallet',
    )
    expect(namesOf(events, 'request-1')).not.toContain('step1:evm_wallet_free')
  })

  test('an Execution blocked on the wrong account frees the wallet', async () => {
    const port = recordingNamespaces()
    const { client } = await createExecutionClient(port)
    await confirmQuote(client, 'request-1')
    const account = holdAccount(port)
    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()
    await start(client, 'request-2')
    expect(port.wallet.evm.signAndSend).not.toHaveBeenCalled()

    account.resolve('0xother')
    await settle()

    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'BLOCKED',
    )
    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)
  })

  test('a cancel with the prompt still open frees the wallet', async () => {
    const port = recordingNamespaces()
    holdSign(port)
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    await client.cancel('request-1')
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('a canceled waiting Execution never signs and reports no free wallet', async () => {
    const port = recordingNamespaces()
    const held = holdSign(port)
    const { client, events } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    await client.cancel('request-2')
    await settle()
    await start(client, 'request-3')
    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    held.resolve({ hash: '0xheld' })
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
    expect(namesOf(events, 'request-2')).not.toContain('step1:evm_wallet_free')
    expect(namesOf(events, 'request-2')).not.toContain('step1:send_tx')
  })

  test('a wallet check left over from before a pause does not free the resumed run its wallet', async () => {
    const port = recordingNamespaces()
    const { client, events } = await createExecutionClient(port)
    await confirmQuote(client, 'request-1')
    const account = holdAccount(port)
    await client.execute('request-1', EXECUTION_OPTIONS)
    await settle()

    await client.pause()
    const held = holdSign(port)
    await client.resume()
    await settle()
    await start(client, 'request-2')
    account.resolve('0xfrom')
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)
    expect(namesOf(events, 'request-2')).not.toContain('step1:evm_wallet_free')

    held.resolve({ hash: '0xheld' })
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('a pause with the prompt open frees the wallet for the resumed Executions', async () => {
    const port = recordingNamespaces()
    holdSign(port)
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    await client.pause()
    await client.resume()
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('an open EVM approve prompt holds up another Execution', async () => {
    const port = approvingNamespaces(recordingNamespaces())
    const held = holdSign(port)
    scriptApprove()
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    held.resolve({ hash: '0xapprove' })
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    await advance(ALLOWANCE_READ_INTERVAL_MS)

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(
      APPROVE_AND_BOTH_MAIN_SIGNS,
    )
  })

  test('a Hyperliquid action frees the wallet once it is posted, before its hash is found', async () => {
    stubHyperliquid({ explorer: [hang()] })
    const port = typedSigningNamespaces(
      recordingNamespaces({ ETH: '0x1', HYPERLIQUID: SIGNATURE_CHAIN_ID }),
    )
    const signature = Promise.withResolvers<string>()
    port.hyperliquid.signTypedData.mockImplementationOnce(
      async () => signature.promise,
    )
    httpClient.createTransaction.mockResolvedValueOnce(
      createTxResponse(hyperliquidTx()),
    )
    const { client } = await createExecutionClient(withHyperliquid(port), [
      ...evmBlockchains,
      chain('HYPERLIQUID', ['^(0x)[0-9A-Fa-f]{40}$']),
    ])
    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.wallet.evm.signAndSend).not.toHaveBeenCalled()

    signature.resolve(signatureWith('1b'))
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)
  })

  test('an EVM approve keeps the wallet on its chain until its receipt is found', async () => {
    const chainIds = { ETH: '0x1', BSC: '0x1' }
    const port = onEthAndBsc(
      approvingNamespaces(recordingNamespaces(chainIds), {
        infos: { evm: [EVM_INFO.pending, EVM_INFO.success] },
      }),
    )
    const switchBoth = async ({ chainId }: { chainId: string }) => {
      chainIds.ETH = chainId
      chainIds.BSC = chainId
    }
    port.eth.switchChain.mockImplementation(switchBoth)
    port.bsc.switchChain.mockImplementation(switchBoth)
    scriptApprove()
    httpClient.createTransaction.mockResolvedValueOnce(
      createTxResponse(evmTx({ blockChain: 'BSC', from: '0xto' })),
    )
    const { client, events } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.bsc.switchChain).not.toHaveBeenCalled()
    expect(port.bsc.signAndSend).not.toHaveBeenCalled()

    await advance(POLL_INTERVAL_MS)
    await advance(ALLOWANCE_READ_INTERVAL_MS)

    expect(namesOf(events, 'request-1')).toContain(
      'step1:approval_tx_succeeded',
    )
    expect(port.bsc.switchChain).toHaveBeenCalledTimes(1)
    expect(port.bsc.signAndSend).toHaveBeenCalledTimes(1)
  })

  test('a cancel while an approve waits for its receipt frees the wallet', async () => {
    const port = approvingNamespaces(recordingNamespaces(), {
      infos: { evm: [EVM_INFO.pending] },
    })
    scriptApprove()
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    await client.cancel('request-1')
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('a pause while an approve waits for its receipt leaves the wallet free for the resumed Executions', async () => {
    const port = approvingNamespaces(recordingNamespaces(), {
      infos: { evm: [EVM_INFO.pending, EVM_INFO.success] },
    })
    scriptApprove()
    const { client, events } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    await client.pause()
    await client.resume()
    await settle()

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    await advance(ALLOWANCE_READ_INTERVAL_MS)

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(
      APPROVE_AND_BOTH_MAIN_SIGNS,
    )
    const names = events.map(
      (event) => `${viewOf(event)._queue.id} ${nameOf(event)}`,
    )
    expect(names).toContain('request-1 step1:approval_tx_succeeded')
    expect(names.indexOf('request-1 step1:approval_tx_succeeded')).toBeLessThan(
      names.indexOf('request-2 step1:send_tx'),
    )
  })

  test('a reverted approve frees the wallet', async () => {
    const port = approvingNamespaces(recordingNamespaces(), {
      infos: { evm: [EVM_INFO.pending, EVM_INFO.failed] },
    })
    scriptApprove()
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    await advance(POLL_INTERVAL_MS)

    await expectPrerequisiteFailed(client, {
      reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
      message: 'Prerequisite transaction failed on chain.',
      detail: null,
    })
    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('an approve whose allowance never suffices frees the wallet once it times out', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'Date',
      ],
    })
    const port = approvingNamespaces(recordingNamespaces(), {
      granted: [null, '0'],
    })
    scriptApprove()
    const { client } = await createExecutionClient(port)
    await start(client, 'request-1')
    await start(client, 'request-2')

    await advance(ALLOWANCE_TIMEOUT_MS - ALLOWANCE_READ_INTERVAL_MS)

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(1)

    await advance(ALLOWANCE_READ_INTERVAL_MS)

    await expectPrerequisiteFailed(client, {
      reasonCode: 'INSUFFICIENT_APPROVE',
      message: 'Insufficient approve, please try again.',
    })
    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })

  test('after a reload, a signed approve holds the wallet until it is confirmed, with no account or chain check', async () => {
    const first = approvingNamespaces(recordingNamespaces())
    first.wallet.evm.getTransactionInfo.mockImplementation(hang)
    scriptApprove()
    const { client } = await createExecutionClient(first)
    await start(client, 'request-1')
    expect(
      (await historyOf(client))?._storage.transactions['s1.p0']?.execution
        .status,
    ).toBe('signed')

    reloadOn(factory)
    scriptLegacy()
    const port = approvingNamespaces(recordingNamespaces(), {
      granted: [UNLIMITED],
    })
    const { client: loaded } = await resumeExecutions(port)
    await start(loaded, 'request-2')

    expect(port.wallet.evm.getAccount).not.toHaveBeenCalled()
    expect(port.wallet.evm.getChainId).not.toHaveBeenCalled()
    expect(port.wallet.evm.signAndSend).not.toHaveBeenCalled()

    await advance(ALLOWANCE_READ_INTERVAL_MS)

    expect(port.wallet.evm.signAndSend).toHaveBeenCalledTimes(2)
  })
})
