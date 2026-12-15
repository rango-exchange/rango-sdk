import type * as Sdk from '../../mod.js'
import type { CachedQuote } from '../quote/mod.js'

import * as LegacySdk from 'rango-sdk'
import { beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import {
  BAD_REQUEST,
  blockchains,
  cacheQuote,
  chain,
  expectSdkError as confirmError,
  createClient,
  DESTINATION,
  ETH,
  httpClient,
  httpError,
  loadSdk,
  type QuoteOverrides,
  quotesResponse,
  resetHttpClient,
  SERVER_ERROR,
  swap,
  USDC,
  validationStatus,
} from '../../../tests/support.js'

import { checkResponse, toConfirmedQuote } from './helpers.js'

const SELECTED_WALLETS = {
  ETH: { address: '0xfrom', walletId: 'metamask' },
  BSC: { address: '0xto', walletId: 'trust' },
}
// What `/routing/confirm` gets for `SELECTED_WALLETS`: the addresses, with no Wallet IDs.
const SENT_SELECTED_WALLETS = { ETH: '0xfrom', BSC: '0xto' }

// Caches a Quote, then confirms it with the default wallets and destination.
async function confirmCached(
  client: Sdk.RangoClient,
  overrides: QuoteOverrides = {},
  options: { signal?: AbortSignal } = {},
): Promise<Sdk.QuoteResult> {
  const {
    metadata: { requestId },
  } = await cacheQuote(client, overrides)
  return client.confirm(requestId, SELECTED_WALLETS, {
    req: { destination: DESTINATION },
    ...options,
  })
}

type ConfirmRouteResult = NonNullable<LegacySdk.ConfirmRouteResponse['result']>

function result(
  overrides: Partial<ConfirmRouteResult> = {},
): ConfirmRouteResult {
  return {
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
    ...overrides,
  }
}

function response(
  overrides: Partial<LegacySdk.ConfirmRouteResponse> = {},
): LegacySdk.ConfirmRouteResponse {
  return {
    ok: true,
    result: result(),
    error: null,
    errorCode: null,
    traceId: null,
    ...overrides,
  }
}

describe('confirm', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    httpClient.confirmRoute.mockResolvedValue(response())
  })

  test("sends exactly the cached Quote's request ID, the wallets and the destination, with the signal", async () => {
    const client = await createClient()
    const controller = new AbortController()
    await cacheQuote(client, { requestId: 'request-2' })

    await client.confirm('request-2', SELECTED_WALLETS, {
      req: { destination: DESTINATION },
      signal: controller.signal,
    })

    expect(httpClient.confirmRoute.mock.lastCall).toStrictEqual([
      {
        requestId: 'request-2',
        selectedWallets: SENT_SELECTED_WALLETS,
        destination: DESTINATION,
      },
      { signal: controller.signal },
    ])
  })

  test.each([
    ['an unknown request ID', 'other', blockchains],
    [
      'an unknown request ID, before checking the destination',
      'other',
      [chain('BSC', ['^bnb1'])],
    ],
  ])(
    'throws INVALID_INPUT NOT_FOUND without sending a request for %s',
    async (_, requestId, chains) => {
      const client = await createClient(chains)
      await cacheQuote(client)

      const error = await confirmError(
        client.confirm(requestId, SELECTED_WALLETS, {
          req: { destination: DESTINATION },
        }),
      )

      expect(error).toMatchObject({
        type: 'INVALID_INPUT',
        metadata: { field: 'requestId', reason: 'NOT_FOUND' },
      })
      expect(httpClient.confirmRoute).not.toHaveBeenCalled()
    },
  )

  test('throws NOT_FOUND without sending a request before any quotes()', async () => {
    const client = await createClient()

    const error = await confirmError(
      client.confirm('request-1', SELECTED_WALLETS),
    )

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'requestId', reason: 'NOT_FOUND' },
    })
    expect(httpClient.confirmRoute).not.toHaveBeenCalled()
  })

  test('confirms a Quote from an earlier quotes() after a later one with another route ID', async () => {
    const client = await createClient()
    const {
      metadata: { requestId },
    } = await cacheQuote(client, {
      routeId: 'route-a',
      requestId: 'earlier',
    })
    await cacheQuote(client, { routeId: 'route-b', requestId: 'later' })

    await client.confirm(requestId, SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toMatchObject({
      requestId: 'earlier',
    })
  })

  test.each([
    [
      'after 10 later quotes() calls with other route IDs',
      Array.from({ length: 10 }, (_, index) => `route-${index}`),
    ],
    ['after a later quotes() with the same route ID', ['route-a']],
  ])('confirms a cached Quote %s', async (_, laterRouteIds) => {
    const client = await createClient()
    const {
      metadata: { requestId },
    } = await cacheQuote(client, { routeId: 'route-a', requestId: 'earlier' })
    for (const routeId of laterRouteIds) {
      await cacheQuote(client, { routeId, requestId: `later-${routeId}` })
    }

    await client.confirm(requestId, SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toMatchObject({
      requestId: 'earlier',
    })
  })

  test('throws NOT_FOUND without sending a request for the oldest Quote once 100 newer ones are cached, and confirms the one after it', async () => {
    const KEPT_QUOTES = 100
    const client = await createClient()
    await cacheQuote(client, { routeId: 'route-oldest', requestId: 'oldest' })
    await cacheQuote(client, { routeId: 'route-next', requestId: 'next' })
    for (let index = 0; index < KEPT_QUOTES - 1; index += 1) {
      await cacheQuote(client, {
        routeId: `route-${index}`,
        requestId: `later-${index}`,
      })
    }

    const error = await confirmError(client.confirm('oldest', SELECTED_WALLETS))

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'requestId', reason: 'NOT_FOUND' },
    })
    expect(httpClient.confirmRoute).not.toHaveBeenCalled()

    await client.confirm('next', SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toMatchObject({
      requestId: 'next',
    })
  })

  test('throws NOT_FOUND for a request ID another client cached', async () => {
    const first = await createClient()
    const second = await createClient()
    const {
      metadata: { requestId },
    } = await cacheQuote(first)

    const error = await confirmError(
      second.confirm(requestId, SELECTED_WALLETS),
    )

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'requestId', reason: 'NOT_FOUND' },
    })
    expect(httpClient.confirmRoute).not.toHaveBeenCalled()
  })

  test('confirms the same request ID twice, keeping the Quote cached', async () => {
    const client = await createClient()
    const {
      metadata: { requestId },
    } = await cacheQuote(client)

    const first = await client.confirm(requestId, {
      ETH: { address: '0xa', walletId: 'metamask' },
    })
    const second = await client.confirm(requestId, {
      ETH: { address: '0xb', walletId: 'rabby' },
    })

    expect(httpClient.confirmRoute.mock.calls.map(([body]) => body)).toEqual([
      { requestId: 'request-1', selectedWallets: { ETH: '0xa' } },
      { requestId: 'request-1', selectedWallets: { ETH: '0xb' } },
    ])
    expect(first.metadata.requestId).toBe('request-1')
    expect(second.metadata.requestId).toBe('request-1')
  })

  test('confirms the cached Quote as quotes() returned it after the app mutates the returned one, nested values included', async () => {
    const client = await createClient()
    const entry = await cacheQuote(client)

    entry.metadata.requestId = 'mutated'
    entry.data.requestAmount = '99'
    entry.data.swaps.length = 0

    const confirmed = await client.confirm('request-1', SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toStrictEqual({
      requestId: 'request-1',
      selectedWallets: SENT_SELECTED_WALLETS,
    })
    expect(confirmed.metadata.warnings).toEqual([])
  })

  test.each([
    ['leaves the destination key out when the options have none', {}, {}],
    [
      'leaves the destination key out when it is undefined',
      { destination: undefined },
      {},
    ],
    ['forwards an empty destination', { destination: '' }, { destination: '' }],
  ])('%s, without checking it', async (_, given, sent) => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    await cacheQuote(client)

    await client.confirm('request-1', {}, { req: given })

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toStrictEqual({
      requestId: 'request-1',
      selectedWallets: {},
      ...sent,
    })
    expect(httpClient.getBlockchains).not.toHaveBeenCalled()
  })

  test('sends the request without options', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    await cacheQuote(client)

    await client.confirm('request-1', SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall).toStrictEqual([
      { requestId: 'request-1', selectedWallets: SENT_SELECTED_WALLETS },
      { signal: undefined },
    ])
  })

  test.each([
    [
      "doesn't match the destination blockchain's patterns",
      '0x123',
      blockchains,
      'PATTERN_MISMATCH',
    ],
    [
      'only matches the patterns of another blockchain',
      DESTINATION,
      [chain('ETH', ['^(0x)[0-9A-Fa-f]{40}$']), chain('BSC', ['^bnb1'])],
      'PATTERN_MISMATCH',
    ],
    [
      'has a blockchain missing from blockchains',
      DESTINATION,
      [chain('ETH', ['^(0x)[0-9A-Fa-f]{40}$'])],
      'NO_ADDRESS_PATTERNS',
    ],
    [
      'has a blockchain with no address patterns',
      DESTINATION,
      [chain('BSC', [])],
      'NO_ADDRESS_PATTERNS',
    ],
    ['is only whitespace', ' ', blockchains, 'PATTERN_MISMATCH'],
  ])(
    'throws INVALID_INPUT without sending a request when the destination %s',
    async (_, destination, chains, reason) => {
      const client = await createClient(chains)
      await cacheQuote(client)

      const error = await confirmError(
        client.confirm('request-1', SELECTED_WALLETS, {
          req: { destination },
        }),
      )

      expect(error).toMatchObject({
        type: 'INVALID_INPUT',
        metadata: { field: 'destination', reason },
      })
      expect(httpClient.confirmRoute).not.toHaveBeenCalled()
    },
  )

  test('fetches the blockchain list once on a cold cache, with no signal, and caches it', async () => {
    const client = await createClient()

    await confirmCached(client)
    await confirmCached(client)

    expect(httpClient.getBlockchains.mock.calls).toStrictEqual([
      [{ signal: undefined }],
    ])
    expect(httpClient.confirmRoute).toHaveBeenCalledTimes(2)
  })

  test("doesn't fetch the blockchain list again once it is cached", async () => {
    const client = await createClient()

    await confirmCached(client)
    await confirmCached(client)

    expect(httpClient.getBlockchains).toHaveBeenCalledOnce()
    expect(httpClient.confirmRoute).toHaveBeenCalledTimes(2)
  })

  test('sends the signal with the blockchain list fetch', async () => {
    const client = await createClient()
    const controller = new AbortController()

    await confirmCached(client, {}, { signal: controller.signal })

    expect(httpClient.getBlockchains.mock.lastCall).toStrictEqual([
      { signal: controller.signal },
    ])
  })

  test('throws an SdkError typed by HTTP status when the blockchain list fetch fails, caching nothing, and fetches again on the next call', async () => {
    const client = await createClient()
    httpClient.getBlockchains.mockRejectedValueOnce(
      httpError(SERVER_ERROR, { error: 'Server is down' }),
    )

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      type: 'SERVER_ERROR',
      message: 'Server is down',
    })
    expect(httpClient.confirmRoute).not.toHaveBeenCalled()

    await confirmCached(client)
    await confirmCached(client)

    expect(httpClient.getBlockchains).toHaveBeenCalledTimes(2)
    expect(httpClient.confirmRoute).toHaveBeenCalledTimes(2)
  })

  test('throws REQUEST_CANCELED when the signal aborts the blockchain list fetch, caching nothing', async () => {
    const client = await createClient()
    const controller = new AbortController()
    httpClient.getBlockchains.mockImplementationOnce(async () => {
      controller.abort()
      throw new TypeError('aborted')
    })

    const error = await confirmError(
      confirmCached(client, {}, { signal: controller.signal }),
    )

    expect(error).toHaveProperty('type', 'REQUEST_CANCELED')
    expect(httpClient.confirmRoute).not.toHaveBeenCalled()

    await confirmCached(client)

    expect(httpClient.getBlockchains).toHaveBeenCalledTimes(2)
  })

  test('checks the request ID before fetching the blockchain list', async () => {
    const client = await createClient()

    const error = await confirmError(
      client.confirm('missing', SELECTED_WALLETS, {
        req: { destination: DESTINATION },
      }),
    )

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'requestId', reason: 'NOT_FOUND' },
    })
    expect(httpClient.getBlockchains).not.toHaveBeenCalled()
  })

  test("reads the destination blockchain from the cached Quote's `to`", async () => {
    const client = await createClient([
      chain('BSC', ['^(0x)[0-9A-Fa-f]{40}$']),
      chain('BNB', ['^bnb1']),
    ])

    const error = await confirmError(
      confirmCached(client, {
        requestId: 'to-bnb',
        to: { ...USDC, blockchain: 'BNB' },
      }),
    )
    await confirmCached(client)

    expect(error).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'destination', reason: 'PATTERN_MISMATCH' },
    })
    expect(httpClient.confirmRoute).toHaveBeenCalledOnce()
  })

  test('sends a destination that matches any pattern, skipping a pattern that is not a valid regular expression', async () => {
    const client = await createClient([
      chain('BSC', ['^invalid($', '^bnb1', '^(0x)[0-9a-f]{40}$']),
    ])

    await confirmCached(client)

    expect(httpClient.confirmRoute).toHaveBeenCalledOnce()
  })

  test.each(['abc', '0', '100'])(
    "doesn't check the cached Quote's slippage %j",
    async (slippage) => {
      const client = await createClient()
      await cacheQuote(client, {}, slippage)

      await client.confirm('request-1', SELECTED_WALLETS)

      expect(httpClient.confirmRoute).toHaveBeenCalledOnce()
    },
  )

  test('confirms a Quote without a slippage and gives it no slippage warnings', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '3000',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [
              swap({ recommendedSlippage: { error: false, slippage: '2.5' } }),
            ],
          },
        }),
      }),
    )
    await cacheQuote(client, {}, null)

    const confirmed = await client.confirm('request-1', SELECTED_WALLETS)

    expect(httpClient.confirmRoute).toHaveBeenCalledOnce()
    expect(confirmed).toStrictEqual({
      data: {
        requestAmount: '1',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: [
          swap({ recommendedSlippage: { error: false, slippage: '2.5' } }),
        ],
      },
      metadata: { requestId: 'request-1', warnings: [] },
    })
  })

  test('resolves to a QuoteResult: the confirmed Quote, and its request ID and Warnings', async () => {
    const client = await createClient()
    const confirmedResult = result({
      requestAmount: '0.9',
      diagnosisMessages: ['Some swappers are down'],
      result: {
        outputAmount: '2990',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: [swap({ toAmount: '2990' })],
      },
    })
    httpClient.confirmRoute.mockResolvedValue(
      response({ result: confirmedResult }),
    )

    const confirmed = await confirmCached(client)

    expect(confirmed).toStrictEqual({
      data: {
        requestAmount: '0.9',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: [swap({ toAmount: '2990' })],
      },
      metadata: { requestId: 'request-1', warnings: [] },
    })
    expectTypeOf(confirmed).toEqualTypeOf<Sdk.QuoteResult>()
  })

  test('a second confirm keeps the cached slippage', async () => {
    const client = await createClient()
    await cacheQuote(client, {}, '6')
    await client.confirm('request-1', SELECTED_WALLETS)

    const second = await client.confirm('request-1', SELECTED_WALLETS)

    const warnings = [
      {
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
    ]
    expect(second.metadata.warnings).toEqual(warnings)
    expect(client.quote('request-1').metadata.warnings).toEqual(warnings)
  })

  test("confirm() checks the destination against the cached Quote's destination blockchain on a second confirm", async () => {
    const client = await createClient([
      chain('BSC', ['^(0x)[0-9A-Fa-f]{40}$']),
      chain('BNB', ['^bnb1']),
    ])
    httpClient.confirmRoute.mockResolvedValueOnce(
      response({ result: result({ to: { ...USDC, blockchain: 'BNB' } }) }),
    )
    await cacheQuote(client)
    await client.confirm('request-1', SELECTED_WALLETS)

    await client.confirm('request-1', SELECTED_WALLETS, {
      req: { destination: DESTINATION },
    })

    expect(httpClient.confirmRoute).toHaveBeenCalledTimes(2)
  })

  test('quote(requestId) and quotes(routeId) show the confirmed Quote and its Warnings', async () => {
    const client = await createClient()
    httpClient.getAllRoutes.mockResolvedValueOnce(quotesResponse())
    await client.quotes(ETH, USDC, '1', { req: { slippage: '1.5' } })
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '2940',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ toAmount: '2940' })],
          },
        }),
      }),
    )

    const confirmed = await client.confirm('request-1', SELECTED_WALLETS)
    const read = client.quote('request-1')
    const list = client.quotes('route-1')

    expect(confirmed.metadata.warnings.map(({ type }) => type)).toEqual([
      'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
    ])
    expect(read).toStrictEqual(confirmed)
    expect(list.metadata).toStrictEqual({ routeId: 'route-1' })
    expect(list.data).toStrictEqual([
      {
        data: confirmed.data,
        metadata: {
          requestId: 'request-1',
          warnings: confirmed.metadata.warnings,
          scores: [],
          tags: [],
        },
      },
    ])
  })

  test('a Quote that was never confirmed has no output change Warning, and each cached read of a confirmed one has a copy of its own', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '2940',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ toAmount: '2940' })],
          },
        }),
      }),
    )
    await cacheQuote(client, { requestId: 'quoted' })
    await cacheQuote(client, { requestId: 'request-1', routeId: 'route-2' })
    const confirmed = await client.confirm('request-1', SELECTED_WALLETS)
    const expected = structuredClone(confirmed)

    confirmed.data.requestAmount = 'mutated'
    confirmed.data.swaps.length = 0
    const read = client.quote('request-1')
    const [warning] = read.metadata.warnings
    if (warning?.type === 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE') {
      warning.metadata.percentageChange = 0
    }
    read.data.swaps.length = 0

    expect(client.quote('quoted').metadata.warnings).toEqual([])
    expect(expected.metadata.warnings.map(({ type }) => type)).toEqual([
      'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
    ])
    expect(client.quote('request-1')).toStrictEqual(expected)
  })

  test('a second confirm keeps the first Original data, and measures the output change against it', async () => {
    const client = await createClient()
    await cacheQuote(client)
    // Each drop is under 1%, but both together pass it.
    const confirmWith = (toAmount: string) =>
      httpClient.confirmRoute.mockResolvedValueOnce(
        response({
          result: result({
            result: {
              outputAmount: toAmount,
              resultType: LegacySdk.RoutingResultType.OK,
              swaps: [swap({ toAmount })],
            },
          }),
        }),
      )
    confirmWith('2973')
    const first = await client.confirm('request-1', SELECTED_WALLETS)
    confirmWith('2946')
    const second = await client.confirm('request-1', SELECTED_WALLETS)

    expect(first.metadata.warnings).toEqual([])
    expect(second.metadata.warnings).toEqual([
      {
        type: 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
        message:
          'The confirmed output is worth much less than the quoted output.',
        metadata: {
          usdValueChange: -54,
          percentageChange: -1.8,
        },
      },
    ])
    expect(client.quote('request-1')).toStrictEqual(second)
  })

  test('a confirm that fails its checks stores nothing: the cached Quote and the earlier confirm stay', async () => {
    const client = await createClient()
    await cacheQuote(client)
    const first = await client.confirm('request-1', SELECTED_WALLETS)
    httpClient.confirmRoute.mockResolvedValueOnce(
      response({
        result: result({
          result: {
            outputAmount: '3000',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ fromAmount: '0.1' })],
          },
        }),
      }),
    )

    const error = await confirmError(
      client.confirm('request-1', SELECTED_WALLETS),
    )

    expect(error).toMatchObject({ type: 'BRIDGE_LIMIT' })
    expect(client.quote('request-1')).toStrictEqual(first)
  })

  test('a failed first confirm leaves the Quote unconfirmed', async () => {
    const client = await createClient()
    const quoted = await cacheQuote(client)
    httpClient.confirmRoute.mockResolvedValueOnce(response({ result: null }))

    await confirmError(client.confirm('request-1', SELECTED_WALLETS))

    expect(client.quote('request-1')).toStrictEqual({
      data: quoted.data,
      metadata: { requestId: 'request-1', warnings: [] },
    })
  })

  test('confirms a Quote from a quotes() result by its request ID', async () => {
    const client = await createClient()
    httpClient.getAllRoutes.mockResolvedValue(quotesResponse())
    const { data } = await client.quotes(ETH, USDC, '1', {
      req: { slippage: '1.5' },
    })
    const chosen = data.find((entry) => !entry.metadata.error)
    if (!chosen) {
      throw new Error('quotes() returned no usable Quote')
    }

    await client.confirm(chosen.metadata.requestId, SELECTED_WALLETS)

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toStrictEqual({
      requestId: 'request-1',
      selectedWallets: SENT_SELECTED_WALLETS,
    })
  })

  test('resolves to plain JSON that survives a round-trip unchanged', async () => {
    const client = await createClient()

    const confirmed = await confirmCached(client)

    expect(JSON.parse(JSON.stringify(confirmed))).toStrictEqual(confirmed)
  })

  test('takes the request ID and the wallets as arguments, and only req and signal as options', async () => {
    const client = await createClient()
    const {
      metadata: { requestId },
    } = await cacheQuote(client)

    expectTypeOf(client.confirm).parameters.toEqualTypeOf<
      [
        string,
        Sdk.SelectedWallets,
        ({ req?: Sdk.ConfirmReq; signal?: AbortSignal } | undefined)?,
      ]
    >()
    expectTypeOf<Sdk.ConfirmOptions>().toEqualTypeOf<{
      req?: Sdk.ConfirmReq
      signal?: AbortSignal
    }>()
    expectTypeOf<Sdk.ConfirmReq>().toEqualTypeOf<{ destination?: string }>()
    await client.confirm(requestId, SELECTED_WALLETS, {
      // @ts-expect-error createTransaction is no longer a confirm() option
      createTransaction: { infiniteApprove: true },
    })
  })

  test('rejects a Quote, a one-object request, a flat destination and any meta in the options', () => {
    const quote = quotesResponse().results[0]
    const misuse = async (client: Sdk.RangoClient) => {
      // @ts-expect-error the Quote is read from the cache by its request ID
      await client.confirm(quote, SELECTED_WALLETS)
      // @ts-expect-error the one-object call is replaced
      await client.confirm({ requestId: 'request-1', selectedWallets: {} })
      await client.confirm(
        'request-1',
        SELECTED_WALLETS,
        // @ts-expect-error the destination is passed in req
        { destination: DESTINATION },
      )
      await client.confirm(
        'request-1',
        SELECTED_WALLETS,
        // @ts-expect-error the client fetches the blockchains itself
        { meta: { blockchains } },
      )
      // @ts-expect-error the wallets are required
      await client.confirm('request-1')
    }

    expectTypeOf(misuse).toBeFunction()
  })

  test('exports ConfirmReq, SelectedWallets and SelectedWallet, and not ConfirmRequest, ConfirmQuote or ConfirmRouteRequest', () => {
    expectTypeOf<Sdk.ConfirmReq>().toHaveProperty('destination')
    expectTypeOf<Sdk.SelectedWallets>().toEqualTypeOf<{
      [blockchain: string]: Sdk.SelectedWallet
    }>()
    expectTypeOf<Sdk.SelectedWallet>().toEqualTypeOf<{
      address: string
      walletId: string
    }>()
    // @ts-expect-error ConfirmRequest is not exported
    expectTypeOf<Sdk.ConfirmRequest>().not.toBeNever()
    // @ts-expect-error ConfirmQuote is not exported
    expectTypeOf<Sdk.ConfirmQuote>().not.toBeNever()
    // @ts-expect-error ConfirmRouteRequest is not exported
    expectTypeOf<Sdk.ConfirmRouteRequest>().not.toBeNever()
  })

  test('sends the request for a Quote whose entry has an error, without checking it', async () => {
    const client = await createClient()
    httpClient.getAllRoutes.mockResolvedValue(
      quotesResponse({ swaps: [swap({ fromAmountMinValue: '2' })] }),
    )
    const { data } = await client.quotes(ETH, USDC, '1')
    expect(data[0]?.metadata.error).toMatchObject({ type: 'BRIDGE_LIMIT' })

    await client.confirm('request-1', SELECTED_WALLETS, {
      req: { destination: DESTINATION },
    })

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toStrictEqual({
      requestId: 'request-1',
      selectedWallets: SENT_SELECTED_WALLETS,
      destination: DESTINATION,
    })
  })

  test('raises EXCESSIVE_OUTPUT_AMOUNT_CHANGE against the cached Quote', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '2940',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ toAmount: '2940' })],
          },
        }),
      }),
    )

    const confirmed = await confirmCached(client)

    expect(confirmed.metadata.warnings).toEqual([
      {
        type: 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
        message:
          'The confirmed output is worth much less than the quoted output.',
        metadata: {
          usdValueChange: -60,
          percentageChange: -2,
        },
      },
    ])
    expect(JSON.parse(JSON.stringify(confirmed))).toStrictEqual(confirmed)
  })

  test.each([
    { name: 'the Quote', quoteAmount: '1', routeAmount: '0.1', raised: true },
    {
      name: 'not the Route',
      quoteAmount: '0.1',
      routeAmount: '1',
      raised: false,
    },
  ])(
    'takes the input value of EXCESSIVE_OUTPUT_AMOUNT_CHANGE from $name',
    async ({ quoteAmount, routeAmount, raised }) => {
      const client = await createClient()
      httpClient.confirmRoute.mockResolvedValue(
        response({
          result: result({
            requestAmount: routeAmount,
            result: {
              outputAmount: '2940',
              resultType: LegacySdk.RoutingResultType.OK,
              swaps: [swap({ toAmount: '2940' })],
            },
          }),
        }),
      )

      const {
        metadata: { warnings },
      } = await confirmCached(client, {
        requestAmount: quoteAmount,
      })

      expect(
        warnings.some(({ type }) => type === 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE'),
      ).toBe(raised)
    },
  )

  test("prices the confirmed output from the last swap's toAmount, not outputAmount", async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '3000',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap(), swap({ toAmount: '2400' })],
          },
        }),
      }),
    )

    const {
      metadata: { warnings },
    } = await confirmCached(client)

    expect(warnings).toEqual([
      {
        type: 'HIGH_VALUE_LOSS',
        message: "The route loses a large share of the input's USD value.",
        metadata: {
          inputUsdValue: 3000,
          outputUsdValue: 2400,
          priceImpact: -20,
          totalFee: 0,
          warningLevel: 'high',
        },
      },
      {
        type: 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
        message:
          'The confirmed output is worth much less than the quoted output.',
        metadata: {
          usdValueChange: -600,
          percentageChange: -20,
        },
      },
    ])
  })

  test("measures EXCESSIVE_OUTPUT_AMOUNT_CHANGE from the cached Quote's last swap toAmount, not its outputAmount", async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '2940',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ toAmount: '2940' })],
          },
        }),
      }),
    )

    const {
      metadata: { warnings },
    } = await confirmCached(client, { outputAmount: '2000' })

    expect(warnings).toEqual([
      {
        type: 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE',
        message:
          'The confirmed output is worth much less than the quoted output.',
        metadata: {
          usdValueChange: -60,
          percentageChange: -2,
        },
      },
    ])
  })

  test('does not raise EXCESSIVE_OUTPUT_AMOUNT_CHANGE for a drop smaller than 1%', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '2973',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [swap({ toAmount: '2973' })],
          },
        }),
      }),
    )

    const {
      metadata: { warnings },
    } = await confirmCached(client)

    expect(warnings).toEqual([])
  })

  test('raises HIGH_FEE and LONG_DURATION at the thresholds', async () => {
    const client = await createClient()
    const networkFee: Sdk.SwapResult['fee'][number] = {
      name: 'Network Fee',
      expenseType: 'FROM_SOURCE_WALLET',
      asset: ETH,
      amount: '5',
      price: 3,
      meta: null,
    }
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '3000',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [
              swap({ fee: [networkFee], estimatedTimeInSeconds: 600 }),
              swap({ fee: [networkFee], estimatedTimeInSeconds: 300 }),
            ],
          },
        }),
      }),
    )

    const {
      metadata: { warnings },
    } = await confirmCached(client)

    expect(warnings).toEqual([
      {
        type: 'HIGH_FEE',
        message: "The route's total fee is at or above the high-fee threshold.",
        metadata: { totalFee: 30 },
      },
      {
        type: 'LONG_DURATION',
        message:
          "The route's estimated time is at or above the long-duration threshold.",
        metadata: { estimatedTimeInSeconds: 900 },
      },
    ])
  })

  test('resolves with the quote() warnings, including INSUFFICIENT_BALANCE, which quote(requestId) and quotes(routeId) then show', async () => {
    const client = await createClient()
    const shortOnFee = {
      asset: ETH,
      requiredAmount: { amount: '2000000000000000000', decimals: 18 },
      currentAmount: { amount: '1000000000000000000', decimals: 18 },
      ok: false,
      reason: 'FEE' as const,
    }
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          validationStatus: [
            {
              blockchain: 'ETH',
              wallets: [
                {
                  address: '0xfrom',
                  addressIsValid: true,
                  requiredAssets: [shortOnFee],
                  validResult: true,
                },
              ],
            },
          ],
        }),
      }),
    )
    await cacheQuote(client, {}, '6')

    const {
      metadata: { warnings },
    } = await client.confirm('request-1', SELECTED_WALLETS)

    expect(warnings).toEqual([
      {
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
      {
        type: 'INSUFFICIENT_BALANCE',
        message: "A wallet doesn't hold enough of an asset.",
        metadata: {
          blockchain: 'ETH',
          address: '0xfrom',
          asset: ETH,
          required: shortOnFee.requiredAmount,
          current: shortOnFee.currentAmount,
          reason: 'FEE',
        },
      },
    ])
    expect(client.quote('request-1').metadata.warnings).toEqual(warnings)
    expect(client.quotes('route-1').data[0]?.metadata.warnings).toEqual(
      warnings,
    )
    expectTypeOf(warnings).toEqualTypeOf<Sdk.SdkWarning[]>()
  })

  test('throws REQUEST_CANCELED when the signal aborts the request', async () => {
    const client = await createClient()
    const controller = new AbortController()
    const canceled = new Error('canceled')
    httpClient.confirmRoute.mockImplementation(async () => {
      controller.abort()
      throw canceled
    })

    const error = await confirmError(
      confirmCached(client, {}, { signal: controller.signal }),
    )

    expect(error).toMatchObject({
      type: 'REQUEST_CANCELED',
      cause: canceled,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws BAD_REQUEST with the body error message for an HTTP 400', async () => {
    const client = await createClient()
    const badRequest = httpError(BAD_REQUEST, { error: 'Route expired' })
    httpClient.confirmRoute.mockRejectedValue(badRequest)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      message: 'Route expired',
      type: 'BAD_REQUEST',
      cause: badRequest,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws SERVER_ERROR with the fallback message for an HTTP 500 with no error', async () => {
    const client = await createClient()
    const serverError = httpError(SERVER_ERROR, { errorCode: 42, traceId: 7 })
    httpClient.confirmRoute.mockRejectedValue(serverError)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      message: 'The request failed.',
      type: 'SERVER_ERROR',
      cause: serverError,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws REQUEST_FAILED when the response has an error', async () => {
    const client = await createClient()
    const failed = response({
      ok: false,
      result: null,
      error: 'Invalid request ID',
      errorCode: '1001',
      traceId: 99,
    })
    httpClient.confirmRoute.mockResolvedValue(failed)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      message: 'Invalid request ID',
      type: 'REQUEST_FAILED',
      cause: failed,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws REQUEST_FAILED for ok: false with no error message', async () => {
    const client = await createClient()
    const failed = response({ ok: false })
    httpClient.confirmRoute.mockResolvedValue(failed)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      type: 'REQUEST_FAILED',
      cause: failed,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws NO_RESULT when the response has no result', async () => {
    const client = await createClient()
    const empty = response({ result: null })
    httpClient.confirmRoute.mockResolvedValue(empty)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      message: 'No result was found for this request.',
      type: 'NO_RESULT',
      metadata: {},
    })
  })

  test('throws NO_RESULT with the first diagnosis message for a null routing result', async () => {
    const client = await createClient()
    const empty = response({
      result: result({ result: null, diagnosisMessages: ['No liquidity'] }),
    })
    httpClient.confirmRoute.mockResolvedValue(empty)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      type: 'NO_RESULT',
      metadata: { diagnosisMessage: 'No liquidity' },
    })
  })

  test('throws BRIDGE_LIMIT for a swap outside its limits', async () => {
    const client = await createClient()
    const tooSmall = swap({ fromAmount: '0.1' })
    httpClient.confirmRoute.mockResolvedValue(
      response({
        result: result({
          result: {
            outputAmount: '3000',
            resultType: LegacySdk.RoutingResultType.OK,
            swaps: [tooSmall],
          },
        }),
      }),
    )

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      type: 'BRIDGE_LIMIT',
      metadata: { swap: tooSmall, limit: 'MIN' },
    })
    expect(error).toHaveProperty('metadata', {
      swap: tooSmall,
      limit: 'MIN',
      limitValue: '0.1',
      exclusive: true,
    })
  })

  test('throws UNKNOWN_SLIPPAGE for a flagged swap, with its index', async () => {
    const client = await createClient()
    const flagged = response({
      result: result({
        result: {
          outputAmount: '3000',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [
            swap({ recommendedSlippage: { error: true, slippage: '2.5' } }),
          ],
        },
      }),
    })
    httpClient.confirmRoute.mockResolvedValue(flagged)

    const error = await confirmError(confirmCached(client))

    expect(error).toMatchObject({
      type: 'UNKNOWN_SLIPPAGE',
    })
    expect(error).toHaveProperty('metadata', { swapIndex: 0 })
  })

  test('throws REQUEST_FAILED with the original as cause for a TypeError inside the pipeline', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(null)

    const error = await confirmError(confirmCached(client))

    expect(error).toHaveProperty('type', 'REQUEST_FAILED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('throws REQUEST_CANCELED for a TypeError inside the pipeline when the signal was aborted', async () => {
    const client = await createClient()
    const controller = new AbortController()
    httpClient.confirmRoute.mockImplementation(async () => {
      controller.abort()
      return null
    })

    const error = await confirmError(
      confirmCached(client, {}, { signal: controller.signal }),
    )

    expect(error).toHaveProperty('type', 'REQUEST_CANCELED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('rejects with an SdkError raised inside the pipeline unchanged, even when the signal was aborted', async () => {
    const { SdkError } = await loadSdk()
    const client = await createClient()
    const controller = new AbortController()
    const raised = new SdkError('NO_RESULT', 'Raised inside', { metadata: {} })
    httpClient.confirmRoute.mockImplementation(async () => {
      controller.abort()
      throw raised
    })

    const error = await confirmError(
      confirmCached(client, {}, { signal: controller.signal }),
    )

    expect(error).toBe(raised)
  })

  test('rejects with the SdkError a result check throws, even when the signal was aborted', async () => {
    const client = await createClient()
    const controller = new AbortController()
    const empty = response({ result: null })
    httpClient.confirmRoute.mockImplementation(async () => {
      controller.abort()
      return empty
    })

    const error = await confirmError(
      confirmCached(client, {}, { signal: controller.signal }),
    )

    expect(error).toMatchObject({ type: 'NO_RESULT' })
  })

  test('narrows a caught error with instanceof, then metadata on type', async () => {
    const { SdkError } = await loadSdk()
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(response({ result: null }))

    let type: unknown
    try {
      await confirmCached(client)
    } catch (error) {
      if (!(error instanceof SdkError)) {
        throw error
      }
      type = error.type
      switch (error.type) {
        case 'INVALID_INPUT':
          expectTypeOf(error.metadata).toEqualTypeOf<Sdk.InvalidInputMetadata>()
          expectTypeOf(error.metadata.field).toEqualTypeOf<
            | 'requestId'
            | 'routeId'
            | 'to'
            | 'amount'
            | 'destination'
            | 'options'
            | 'derivationPaths'
            | 'execution'
          >()
          if (error.metadata.field === 'requestId') {
            expectTypeOf(error.metadata.reason).toEqualTypeOf<'NOT_FOUND'>()
          }
          if (error.metadata.field === 'destination') {
            expectTypeOf(error.metadata.reason).toEqualTypeOf<
              'NO_ADDRESS_PATTERNS' | 'PATTERN_MISMATCH'
            >()
          }
          break
        case 'NO_RESULT':
          expectTypeOf(error.metadata).toEqualTypeOf<Sdk.NoResultMetadata>()
          break
        case 'BRIDGE_LIMIT':
          expectTypeOf(error.metadata).toEqualTypeOf<Sdk.BridgeLimitMetadata>()
          break
        case 'REQUEST_FAILED':
          expectTypeOf(error.metadata).toEqualTypeOf<undefined>()
          break
        case 'REQUEST_CANCELED':
        case 'BAD_REQUEST':
        case 'UNAUTHORIZED':
        case 'FORBIDDEN':
        case 'NOT_FOUND':
        case 'TOO_MANY_REQUESTS':
        case 'SERVER_ERROR':
        case 'CLIENT_PAUSED':
          expectTypeOf(error.metadata).toEqualTypeOf<undefined>()
          break
        case 'UNKNOWN_SLIPPAGE':
          expectTypeOf(
            error.metadata,
          ).toEqualTypeOf<Sdk.UnknownSlippageMetadata>()
      }
    }
    expect(type).toBe('NO_RESULT')
  })
})

describe('toConfirmedQuote', () => {
  test("a first confirm keeps exactly the cached Quote's requestAmount and swaps as its Original data", () => {
    const swaps = [swap()]
    const cached: CachedQuote = {
      data: {
        requestAmount: '1',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps,
      },
      metadata: { to: USDC, slippage: '1.5', validationStatus: [] },
    }

    const confirmed = toConfirmedQuote(
      'request-1',
      cached,
      SELECTED_WALLETS,
    )(checkResponse(response()))

    expect(confirmed.metadata.originalData).toStrictEqual({
      requestAmount: '1',
      swaps,
    })
  })
})
