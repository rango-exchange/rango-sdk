// Signer rejections and the port's `wait`, driven through the public client over fake-indexeddb, with the polling timer faked.
import 'fake-indexeddb/auto'

import type * as Sdk from '../../mod.js'
import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'
import type { APIErrorCode } from 'rango-types'

import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { IDBFactory } from 'fake-indexeddb'
import { SignerError, SignerErrorCode } from 'rango-types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  confirmQuote,
  createExecutionClient,
  EXECUTION_OPTIONS,
  expectNotReported,
  httpClient,
  type RecordedEvent,
  recordingNamespaces,
  resetHttpClient,
  scriptCreateTransaction,
  settle,
  statusResponse,
  succeeded,
  waitingNamespaces,
  walletPortError,
} from '../../../tests/support.js'

const POLL_INTERVAL_MS = 5_000
const POLLS_AFTER = 3

let factory = new IDBFactory()

// A fresh module graph and `httpClient` mock, on this database.
function freshStart(on: IDBFactory): void {
  vi.resetModules()
  resetHttpClient()
  globalThis.indexedDB = on
  scriptCreateTransaction()
  httpClient.checkStatus.mockResolvedValue(succeeded)
  httpClient.reportFailure.mockResolvedValue(undefined)
}

// Confirms and executes a one-Step Route, and lets it run until it waits on the clock.
async function confirmAndExecute(client: Sdk.RangoClient): Promise<void> {
  await confirmQuote(client)
  await client.execute('request-1', EXECUTION_OPTIONS)
  await settle()
}

/*
 * Runs a one-Step Route whose `signAndSend` rejects with this error, and returns what is stored after and the events
 * emitted.
 */
async function runRejectedSignAndSend(
  error: unknown,
): Promise<{ view: Sdk.HistoryItem; events: RecordedEvent[] }> {
  const port = recordingNamespaces()
  const { client, events } = await createExecutionClient(port)
  port.wallet.evm.signAndSend.mockRejectedValueOnce(error)
  await confirmAndExecute(client)
  const view = await client.history.get('request-1')
  if (view === undefined) {
    throw new Error('No stored Execution')
  }
  return { view, events }
}

describe('a sign rejection', () => {
  beforeEach(() => {
    factory = new IDBFactory()
    freshStart(factory)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // A WalletPortError keeps the Host's message; its detail is its `metadata.detail`, or null without one.
  test.each(
    (
      [
        [WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST, 'USER_REJECT'],
        [WalletPortErrorTypes.CUSTOM.SIGN_TX_ERROR, 'CALL_WALLET_FAILED'],
        [WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR, 'SEND_TX_FAILED'],
        [
          WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN,
          'TX_FAILED_IN_BLOCKCHAIN',
        ],
        [
          WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
          'CLIENT_UNEXPECTED_BEHAVIOUR',
        ],
        [
          WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED,
          'CLIENT_UNEXPECTED_BEHAVIOUR',
        ],
        [
          WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED,
          'CLIENT_UNEXPECTED_BEHAVIOUR',
        ],
        [
          WalletPortErrorTypes.EIP1474.INTERNAL_ERROR,
          'CLIENT_UNEXPECTED_BEHAVIOUR',
        ],
        [WalletPortErrorTypes.CUSTOM.UNEXPECTED, 'CLIENT_UNEXPECTED_BEHAVIOUR'],
      ] satisfies [WalletPortErrorType, APIErrorCode][]
    ).flatMap(([type, reasonCode]) => [
      [type, reasonCode, 'with a detail', 'nonce too low'] as const,
      [type, reasonCode, 'without a detail', null] as const,
    ]),
  )(
    'a WalletPortError of type %s is stored and reported as %s %s, with its message, and the entry stays sign_requested',
    async (type, reasonCode, _, detail) => {
      const { view } = await runRejectedSignAndSend(
        walletPortError(type, 'Host says no', detail ?? undefined),
      )

      expect(view._queue.status).toBe('FAILED')
      expect(view._storage.failure).toEqual({
        reasonCode,
        message: 'Host says no',
        detail,
      })
      expect(view._storage.transactions.s1?.execution).toEqual({
        status: 'sign_requested',
        result: { walletResult: null, checkResult: null },
      })
      expect(httpClient.reportFailure).toHaveBeenCalledTimes(1)
      expect(httpClient.reportFailure).toHaveBeenCalledWith({
        requestId: 'request-1',
        step: 1,
        eventType: reasonCode,
        reason: detail ?? '',
        tags: { wallet: 'metamask' },
      })
      expect(httpClient.checkStatus).not.toHaveBeenCalled()
    },
  )

  test("a WalletPortError of a type this version doesn't map is stored and reported as CLIENT_UNEXPECTED_BEHAVIOUR", async () => {
    const { view } = await runRejectedSignAndSend(
      Object.assign(
        walletPortError('UNEXPECTED', 'Host says no', 'nonce too low'),
        { type: 'A_TYPE_FROM_A_NEWER_VERSION' },
      ),
    )

    expect(view._queue.status).toBe('FAILED')
    expect(view._storage.failure).toEqual({
      reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
      message: 'Host says no',
      detail: 'nonce too low',
    })
    expect(httpClient.reportFailure).toHaveBeenCalledTimes(1)
    expect(httpClient.reportFailure).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      eventType: 'CLIENT_UNEXPECTED_BEHAVIOUR',
      reason: 'nonce too low',
      tags: { wallet: 'metamask' },
    })
  })

  test.each([
    ['a plain Error', new Error('wallet exploded'), 'wallet exploded'],
    [
      'a SignerError',
      new SignerError(SignerErrorCode.SIGN_TX_ERROR, 'Signing broke'),
      'Signing broke',
    ],
    [
      'a plain object coded REJECTED_BY_USER',
      { code: 'REJECTED_BY_USER', message: 'User rejected' },
      'User rejected',
    ],
    [
      'a plain object coded REJECTED_BY_USER with no message',
      { code: 'REJECTED_BY_USER' },
      '[object Object]',
    ],
    [
      "an Error whose message reads like a user's reject",
      Object.assign(new Error('User rejected the request.'), { code: 4001 }),
      'User rejected the request.',
    ],
    [
      'a plain Error with a cause',
      Object.assign(new Error('wallet exploded'), {
        cause: { message: 'nonce too low' },
      }),
      'wallet exploded',
    ],
  ])(
    '%s rejection is stored as CLIENT_UNEXPECTED_BEHAVIOUR with its message and a null detail, and is not reported',
    async (_, error, message) => {
      const { view, events } = await runRejectedSignAndSend(error)

      expect(view._queue.status).toBe('FAILED')
      expect(view._storage.failure).toEqual({
        reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
        message,
        detail: null,
      })
      expect(view._storage.transactions.s1?.execution.status).toBe(
        'sign_requested',
      )
      expectNotReported(events)
    },
  )

  test('a WalletPortError with a detail stores it and reports it as the reason', async () => {
    const error = walletPortError(
      'SEND_TX_ERROR',
      'Wallet said no',
      'nonce too low',
    )
    const { view } = await runRejectedSignAndSend(error)

    expect(view._storage.failure).toEqual({
      reasonCode: 'SEND_TX_FAILED',
      message: 'Wallet said no',
      detail: 'nonce too low',
    })
    expect(httpClient.reportFailure).toHaveBeenCalledTimes(1)
    expect(httpClient.reportFailure).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      eventType: 'SEND_TX_FAILED',
      reason: 'nonce too low',
      tags: { wallet: 'metamask' },
    })
  })

  test("a user rejection with a detail keeps the Host's message and reports its detail", async () => {
    const { view } = await runRejectedSignAndSend(
      walletPortError(
        WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
        'User rejected the request.',
        'User denied transaction signature',
      ),
    )

    expect(view._storage.failure).toEqual({
      reasonCode: 'USER_REJECT',
      message: 'User rejected the request.',
      detail: 'User denied transaction signature',
    })
    expect(httpClient.reportFailure).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      eventType: 'USER_REJECT',
      reason: 'User denied transaction signature',
      tags: { wallet: 'metamask' },
    })
  })

  test('a WalletPortError with a cause but no metadata stores a null detail and reports an empty reason', async () => {
    const { view } = await runRejectedSignAndSend(
      new WalletPortError('SIGN_TX_ERROR', 'Wallet said no', {
        cause: new Error('from the cause'),
      }),
    )

    expect(view._storage.failure?.detail).toBeNull()
    expect(httpClient.reportFailure).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      eventType: 'CALL_WALLET_FAILED',
      reason: '',
      tags: { wallet: 'metamask' },
    })
  })

  test('a WalletPortError with an empty detail stores a null detail', async () => {
    const { view } = await runRejectedSignAndSend(
      new WalletPortError('SIGN_TX_ERROR', 'Wallet said no', {
        metadata: { detail: '' },
      }),
    )

    expect(view._storage.failure?.detail).toBeNull()
  })
})

describe("the port's wait", () => {
  beforeEach(() => {
    factory = new IDBFactory()
    freshStart(factory)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test("is called once, after sign and before polling, with the signed hash and sign's response, and no chain ID or transaction type", async () => {
    const port = waitingNamespaces()
    const { client } = await createExecutionClient(port)
    const response = { nonce: 7 }
    port.wallet.evm.signAndSend.mockResolvedValueOnce({
      hash: '0xsigned',
      response,
    })
    let polled = false
    port.wallet.evm.wait.mockImplementationOnce(async (req) => {
      polled = httpClient.checkStatus.mock.calls.length > 0
      // The same object `signAndSend` resolved with, not a copy.
      expect(req.response).toBe(response)
      return { hash: req.hash }
    })

    await confirmAndExecute(client)

    expect(port.wallet.evm.wait).toHaveBeenCalledTimes(1)
    expect(port.wallet.evm.wait).toHaveBeenCalledWith({
      hash: '0xsigned',
      response,
    })
    expect(polled).toBe(false)
    expect(httpClient.checkStatus).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      txId: '0xsigned',
    })
    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'SUCCESS',
    )
  })

  test('a different hash replaces the stored hash, and polling follows it', async () => {
    const port = waitingNamespaces()
    const { client } = await createExecutionClient(port)
    port.wallet.evm.wait.mockResolvedValueOnce({ hash: '0xreplaced' })
    const seen: unknown[] = []
    httpClient.checkStatus.mockImplementationOnce(async () => {
      const view = await client.history.get('request-1')
      seen.push(view?._storage.transactions.s1?.execution.result.walletResult)
      return statusResponse()
    })

    await confirmAndExecute(client)
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    await settle()

    expect(seen).toEqual([{ hash: '0xreplaced' }])
    expect(httpClient.checkStatus).toHaveBeenCalledTimes(2)
    for (const [req] of httpClient.checkStatus.mock.calls) {
      expect(req).toEqual({
        requestId: 'request-1',
        step: 1,
        txId: '0xreplaced',
      })
    }
    const view = await client.history.get('request-1')
    expect(view?._queue.status).toBe('SUCCESS')
    expect(
      view?._storage.transactions.s1?.execution.result.walletResult,
    ).toEqual({ hash: '0xreplaced' })
  })

  test('the same hash moves on to polling with it', async () => {
    const port = waitingNamespaces()
    const { client } = await createExecutionClient(port)

    await confirmAndExecute(client)

    expect(port.requests.map(([, method]) => method)).toEqual([
      'getChainId',
      'signAndSend',
      'wait',
    ])
    expect(httpClient.checkStatus).toHaveBeenCalledTimes(1)
    expect(httpClient.checkStatus).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      txId: '0xhash1',
    })
    const view = await client.history.get('request-1')
    expect(view?._queue.status).toBe('SUCCESS')
    expect(
      view?._storage.transactions.s1?.execution.result.walletResult,
    ).toEqual({ hash: '0xhash1' })
  })

  test.each([
    ['resolves', () => httpClient.checkStatus.mockResolvedValue(succeeded)],
    [
      'rejects',
      () => httpClient.checkStatus.mockRejectedValue(new Error('status down')),
    ],
  ])(
    'a rejected wait makes one status call with the signed hash, which %s, then fails with the WalletPortError reason code and detail',
    async (_, scriptStatus) => {
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      try {
        scriptStatus()
        const port = waitingNamespaces()
        const { client } = await createExecutionClient(port)
        port.wallet.evm.wait.mockRejectedValueOnce(
          walletPortError(
            'SEND_TX_ERROR',
            'Error sending the transaction',
            'Replaced by the user',
          ),
        )

        await confirmAndExecute(client)
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * POLLS_AFTER)
        await settle()

        expect(httpClient.checkStatus).toHaveBeenCalledTimes(1)
        expect(httpClient.checkStatus).toHaveBeenCalledWith({
          requestId: 'request-1',
          step: 1,
          txId: '0xhash1',
        })
        const view = await client.history.get('request-1')
        expect(view?._queue.status).toBe('FAILED')
        expect(view?._storage.failure).toEqual({
          reasonCode: 'SEND_TX_FAILED',
          message: 'Error sending the transaction',
          detail: 'Replaced by the user',
        })
        expect(view?._storage.transactions.s1?.execution).toEqual({
          status: 'signed',
          result: { walletResult: { hash: '0xhash1' }, checkResult: null },
        })
        expect(httpClient.reportFailure).toHaveBeenCalledTimes(1)
        expect(httpClient.reportFailure).toHaveBeenCalledWith({
          requestId: 'request-1',
          step: 1,
          eventType: 'SEND_TX_FAILED',
          reason: 'Replaced by the user',
          tags: { wallet: 'metamask' },
        })
        expect(unhandled).not.toHaveBeenCalled()
      } finally {
        process.off('unhandledRejection', unhandled)
      }
    },
  )

  test('a plain Error rejection of wait is stored as CLIENT_UNEXPECTED_BEHAVIOUR with its message and a null detail, and is not reported', async () => {
    const port = waitingNamespaces()
    const { client, events } = await createExecutionClient(port)
    port.wallet.evm.wait.mockRejectedValueOnce(new Error('RPC down'))

    await confirmAndExecute(client)
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * POLLS_AFTER)
    await settle()

    const view = await client.history.get('request-1')
    expect(view?._queue.status).toBe('FAILED')
    expect(view?._storage.failure).toEqual({
      reasonCode: 'CLIENT_UNEXPECTED_BEHAVIOUR',
      message: 'RPC down',
      detail: null,
    })
    expectNotReported(events)
  })

  test('a port without wait polls checkStatus right after signing', async () => {
    const port = recordingNamespaces()
    const { client } = await createExecutionClient(port)
    let polledAtSign = -1
    httpClient.checkStatus.mockImplementationOnce(async () => {
      polledAtSign = port.wallet.evm.signAndSend.mock.calls.length
      return succeeded
    })

    await confirmAndExecute(client)

    expect('wait' in port.wallet.evm).toBe(false)
    expect(polledAtSign).toBe(1)
    expect(httpClient.checkStatus).toHaveBeenCalledTimes(1)
    expect(httpClient.checkStatus).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      txId: '0xhash1',
    })
    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'SUCCESS',
    )
  })

  test('is never called again by later poll rounds', async () => {
    const port = waitingNamespaces()
    const { client } = await createExecutionClient(port)
    httpClient.checkStatus.mockReset()
    httpClient.checkStatus.mockResolvedValue(statusResponse())

    await confirmAndExecute(client)
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * POLLS_AFTER)
    await settle()
    httpClient.checkStatus.mockResolvedValue(succeeded)
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    await settle()

    expect(httpClient.checkStatus).toHaveBeenCalledTimes(POLLS_AFTER + 2)
    expect(port.wallet.evm.wait).toHaveBeenCalledTimes(1)
    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'SUCCESS',
    )
  })

  test('is called again after a reload, without a response, and polling resumes with its hash', async () => {
    // The status check never answers: the queue stays RUNNING with its entry signed.
    httpClient.checkStatus.mockReset()
    httpClient.checkStatus.mockReturnValue(new Promise(() => undefined))
    const first = waitingNamespaces()
    const { client } = await createExecutionClient(first)
    first.wallet.evm.signAndSend.mockResolvedValueOnce({
      hash: '0xsigned',
      response: { live: true },
    })
    await confirmAndExecute(client)
    expect(first.wallet.evm.wait).toHaveBeenCalledTimes(1)
    expect((await client.history.get('request-1'))?._queue.status).toBe(
      'RUNNING',
    )

    freshStart(factory)
    const port = waitingNamespaces()
    const { client: loaded } = await createExecutionClient(port)
    await loaded.history.getAll()
    await settle()

    expect(port.wallet.evm.signAndSend).not.toHaveBeenCalled()
    expect(port.requests).toEqual([
      [
        'evm',
        'wait',
        {
          hash: '0xsigned',
          response: undefined,
        },
      ],
    ])
    expect(httpClient.checkStatus).toHaveBeenCalledWith({
      requestId: 'request-1',
      step: 1,
      txId: '0xsigned',
    })
    expect((await loaded.history.get('request-1'))?._queue.status).toBe(
      'SUCCESS',
    )
  })
})
