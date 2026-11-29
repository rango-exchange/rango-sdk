import type * as Sdk from '../../mod.js'

import * as LegacySdk from 'rango-sdk'
import { beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import {
  BAD_REQUEST,
  blockchains,
  cacheQuote,
  confirmResponse,
  createClient,
  DESTINATION,
  ETH,
  httpClient,
  httpError,
  loadSdk,
  expectSdkError as quoteError,
  quotesResponse,
  resetHttpClient,
  SELECTED_WALLETS,
  SERVER_ERROR,
  swap,
  USDC,
  validationStatus,
} from '../../../tests/support.js'

const req = { slippage: '1.5', swappers: ['Across'] } satisfies Sdk.QuotesReq

function response(overrides: Partial<LegacySdk.BestRouteResponse> = {}) {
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
    error: null,
    errorCode: null,
    traceId: null,
    ...overrides,
  } satisfies LegacySdk.BestRouteResponse
}

// A wallet short on its fee, as a server's balance check reports it.
const shortOnFee = {
  asset: ETH,
  requiredAmount: { amount: '2000000000000000000', decimals: 18 },
  currentAmount: { amount: '1000000000000000000', decimals: 18 },
  ok: false,
  reason: 'FEE_AND_INPUT_ASSET' as const,
}
const failedBalance: LegacySdk.BlockchainValidationStatus[] = [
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
]

// Runs a cached read that should throw, checks it throws an SdkError synchronously, and returns it.
async function expectThrownSync(read: () => unknown) {
  const { SdkError } = await loadSdk()
  let caught: unknown
  try {
    read()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(SdkError)
  return caught
}

const NOT_FOUND = {
  type: 'INVALID_INPUT',
  metadata: { field: 'requestId', reason: 'NOT_FOUND' },
}

describe('quote', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    httpClient.getBestRoute.mockResolvedValue(response())
  })

  test('sends the req fields with from, to, amount and no selected wallets, no checkPrerequisites, and the signal', async () => {
    const client = await createClient()
    const controller = new AbortController()
    const withAffiliate = {
      ...req,
      affiliateRef: 'REF',
      affiliatePercent: 0.2,
      affiliateWallets: { ETH: '0xaff' },
    }

    await client.quote(ETH, USDC, '1', {
      req: withAffiliate,
      signal: controller.signal,
    })

    expect(httpClient.getBestRoute.mock.lastCall).toStrictEqual([
      {
        ...withAffiliate,
        from: ETH,
        to: USDC,
        amount: '1',
        selectedWallets: {},
      },
      { signal: controller.signal },
    ])
  })

  test('sends only from, to, amount and no selected wallets when there are no options', async () => {
    const client = await createClient()

    await client.quote(ETH, USDC, '1')

    expect(httpClient.getBestRoute.mock.lastCall).toStrictEqual([
      { from: ETH, to: USDC, amount: '1', selectedWallets: {} },
      { signal: undefined },
    ])
  })

  test('sends each request with its own affiliate', async () => {
    const client = await createClient()

    await client.quote(ETH, USDC, '1', {
      req: { ...req, affiliateRef: 'OLD', affiliatePercent: 0.1 },
    })
    await client.quote(ETH, USDC, '1', {
      req: { ...req, affiliateRef: 'NEW' },
    })

    expect(httpClient.getBestRoute.mock.lastCall?.[0]).toStrictEqual({
      ...req,
      affiliateRef: 'NEW',
      from: ETH,
      to: USDC,
      amount: '1',
      selectedWallets: {},
    })
  })

  test('sends a custom destination as it is, without checking it or fetching the blockchain list', async () => {
    const client = await createClient()
    // Untyped callers can send one: `QuotesReq` has no destination.
    const withDestination = { slippage: '1', destination: '0x123' }

    await client.quote(ETH, USDC, '1', { req: withDestination })

    expect(httpClient.getBestRoute.mock.lastCall?.[0]).toStrictEqual({
      slippage: '1',
      destination: '0x123',
      from: ETH,
      to: USDC,
      amount: '1',
      selectedWallets: {},
    })
    expect(httpClient.getBlockchains).not.toHaveBeenCalled()
  })

  test('resolves to the Quote in data, and its request ID, the /routing/best trace ID and warnings in metadata', async () => {
    const client = await createClient()
    const success = response({
      diagnosisMessages: ['Some swappers are down'],
      traceId: 12,
    })
    httpClient.getBestRoute.mockResolvedValue(success)

    const quoted = await client.quote(ETH, USDC, '1', { req })

    expect(quoted).toStrictEqual({
      data: {
        requestAmount: '1',
        from: ETH,
        to: USDC,
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: [swap()],
        validationStatus: [],
        slippage: '1.5',
      },
      metadata: { requestId: 'request-1', traceId: 12, warnings: [] },
    })
    expect(quoted).not.toHaveProperty('_response')
    expectTypeOf(quoted.data).toEqualTypeOf<Sdk.Quote>()
  })

  test('types the result as a Result of the Quote with its request ID, trace ID and warnings, and takes the quotes() options', async () => {
    const client = await createClient()

    expectTypeOf<Sdk.QuoteResult>().toEqualTypeOf<
      Sdk.Result<
        Sdk.Quote,
        {
          requestId: string
          traceId: number | null
          warnings: Sdk.SdkWarning[]
        }
      >
    >()
    expectTypeOf<Sdk.QuoteResult>().not.toHaveProperty('_response')
    const optionsIndex = 3
    expectTypeOf(client.quote)
      .parameter(optionsIndex)
      .toEqualTypeOf<Sdk.QuotesOptions | undefined>()
  })

  test('leaves the slippage key out when the req has none', async () => {
    const client = await createClient()

    const { data } = await client.quote(ETH, USDC, '1')

    expect(data).not.toHaveProperty('slippage')
  })

  test('never returns INSUFFICIENT_BALANCE, even when the response reports a failed balance check', async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '2400',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [swap({ toAmount: '2400' })],
        },
        validationStatus: failedBalance,
      }),
    )

    const {
      metadata: { warnings },
    } = await client.quote(ETH, USDC, '1', { req: { slippage: '6' } })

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
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
    ])
    expectTypeOf(warnings).toEqualTypeOf<Sdk.SdkWarning[]>()
  })

  test("prices the output from the last swap's toAmount, not outputAmount", async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '3000',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [swap({ toAmount: '2400' })],
        },
      }),
    )

    const {
      metadata: { warnings },
    } = await client.quote(ETH, USDC, '1', { req: { slippage: '1' } })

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
    ])
  })

  test('raises HIGH_SLIPPAGE above the threshold', async () => {
    const client = await createClient()

    const atThreshold = await client.quote(ETH, USDC, '1', {
      req: { slippage: '5' },
    })
    const above = await client.quote(ETH, USDC, '1', { req: { slippage: '6' } })

    expect(atThreshold.metadata.warnings).toEqual([])
    expect(above.metadata.warnings).toEqual([
      {
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
    ])
  })

  test('takes the blockchains from the client, not the options', () => {
    const misuse = async (client: Sdk.RangoClient) => {
      // @ts-expect-error the client fetches the blockchains itself
      await client.quote(ETH, USDC, '1', { meta: { blockchains } })
    }

    expectTypeOf(misuse).toBeFunction()
  })

  test.each<[string, Sdk.Asset, Sdk.Asset, string, string, string]>([
    ['to is the same asset as from', ETH, { ...ETH }, '1', 'to', 'SAME_ASSET'],
    [
      'to has the same blockchain, symbol and address as from',
      USDC,
      { ...USDC },
      '1',
      'to',
      'SAME_ASSET',
    ],
    [
      'to is the same asset and the amount is not a number',
      ETH,
      { ...ETH },
      'x',
      'to',
      'SAME_ASSET',
    ],
    ['the amount is not a number', ETH, USDC, 'abc', 'amount', 'NOT_A_NUMBER'],
    ['the amount is empty', ETH, USDC, '', 'amount', 'NOT_A_NUMBER'],
    ['the amount is 0', ETH, USDC, '0', 'amount', 'NOT_POSITIVE'],
    ['the amount is negative', ETH, USDC, '-1', 'amount', 'NOT_POSITIVE'],
  ])(
    'throws INVALID_INPUT without sending a request when %s',
    async (_, from, to, amount, field, reason) => {
      const client = await createClient()

      const error = await quoteError(client.quote(from, to, amount, { req }))

      expect(error).toMatchObject({
        type: 'INVALID_INPUT',
        metadata: { field, reason },
      })
      expect(httpClient.getBestRoute).not.toHaveBeenCalled()
    },
  )

  test('has no metadata() method', async () => {
    const client = await createClient()

    // @ts-expect-error there is no metadata() method
    void client.metadata
  })

  test.each([
    ['blockchain', { ...ETH, blockchain: 'ARBITRUM' }],
    ['symbol', { ...ETH, symbol: 'WETH' }],
    ['address', { ...ETH, address: '0x1' }],
  ])('sends a request whose assets differ only by %s', async (_, to) => {
    const client = await createClient()

    await client.quote(ETH, to, '1')

    expect(httpClient.getBestRoute).toHaveBeenCalledOnce()
  })

  test.each(['abc', '0', '-1', '100'])(
    'sends the slippage %j as it is',
    async (slippage) => {
      const client = await createClient()

      await client.quote(ETH, USDC, '1', { req: { slippage } })

      expect(httpClient.getBestRoute).toHaveBeenCalledWith(
        expect.objectContaining({ slippage }),
        expect.anything(),
      )
    },
  )

  test('caches a fresh Quote: quote(requestId) returns it synchronously, with the same warnings, and makes no request', async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(response({ traceId: 12 }))
    const fresh = await client.quote(ETH, USDC, '1', { req: { slippage: '6' } })
    httpClient.getBestRoute.mockClear()

    const cached = client.quote('request-1')

    expect(cached).not.toBeInstanceOf(Promise)
    expect(cached).toStrictEqual(fresh)
    expect(cached.metadata.warnings).toEqual([
      {
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
    ])
    expect(httpClient.getBestRoute).not.toHaveBeenCalled()
    // Never called: only their return types are checked.
    const read = () => client.quote('request-1')
    const fetch = async () => client.quote(ETH, USDC, '1')
    expectTypeOf(read).returns.toEqualTypeOf<Sdk.QuoteResult>()
    expectTypeOf(fetch).returns.toEqualTypeOf<Promise<Sdk.QuoteResult>>()
  })

  test('returns a copy from quote(requestId): changing it changes no later read', async () => {
    const client = await createClient()
    await client.quote(ETH, USDC, '1', { req })

    const first = client.quote('request-1')
    first.data.swaps.length = 0
    first.metadata.warnings.push({
      type: 'HIGH_SLIPPAGE',
      message: 'Added',
      metadata: { slippage: '9' },
    })

    expect(client.quote('request-1').data.swaps).toHaveLength(1)
    expect(client.quote('request-1').metadata.warnings).toEqual([])
  })

  test('throws INVALID_INPUT requestId NOT_FOUND synchronously for an unknown request ID', async () => {
    const client = await createClient()

    const before = await expectThrownSync(() => client.quote('request-1'))
    await client.quote(ETH, USDC, '1', { req })
    const after = await expectThrownSync(() => client.quote('request-2'))

    expect(before).toMatchObject(NOT_FOUND)
    expect(after).toMatchObject(NOT_FOUND)
  })

  test('caches nothing when quote() throws: its request ID is NOT_FOUND afterwards', async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '3000',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [swap({ fromAmountMinValue: '2' })],
        },
      }),
    )

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))
    const read = await expectThrownSync(() => client.quote('request-1'))

    expect(error).toMatchObject({ type: 'BRIDGE_LIMIT' })
    expect(read).toMatchObject(NOT_FOUND)
  })

  test('throws the Error of a cached Quote whose checks fail, synchronously', async () => {
    const client = await createClient()
    const {
      metadata: { requestId, error },
    } = await cacheQuote(client, { swaps: [swap({ fromAmountMinValue: '2' })] })

    const thrown = await expectThrownSync(() => client.quote(requestId))

    expect(error).toMatchObject({ type: 'BRIDGE_LIMIT' })
    expect(thrown).toMatchObject({ type: 'BRIDGE_LIMIT' })
  })

  test("finds a Quote fetched by quotes(), with that call's /routing/bests trace ID and the entry's warnings", async () => {
    const client = await createClient()
    httpClient.getAllRoutes.mockResolvedValueOnce({
      ...quotesResponse({ swaps: [swap({ toAmount: '2400' })] }),
      traceId: 77,
    })
    const {
      data: [entry],
    } = await client.quotes(ETH, USDC, '1', { req })

    const cached = client.quote('request-1')

    expect(cached).toStrictEqual({
      data: entry?.data,
      metadata: {
        requestId: 'request-1',
        traceId: 77,
        warnings: entry?.metadata.warnings,
      },
    })
    expect(cached.metadata.warnings).toHaveLength(1)
  })

  test('confirm() works with the request ID of a quote() result', async () => {
    const client = await createClient()
    httpClient.confirmRoute.mockResolvedValue(confirmResponse('request-1'))
    const {
      metadata: { requestId },
    } = await client.quote(ETH, USDC, '1', { req })

    const confirmed = await client.confirm(requestId, SELECTED_WALLETS, {
      req: { destination: DESTINATION },
    })

    expect(httpClient.confirmRoute.mock.lastCall?.[0]).toStrictEqual({
      requestId: 'request-1',
      selectedWallets: Object.fromEntries(
        Object.entries(SELECTED_WALLETS).map(([blockchain, { address }]) => [
          blockchain,
          address,
        ]),
      ),
      destination: DESTINATION,
    })
    expect(confirmed.metadata.requestId).toBe('request-1')
    expect(confirmed.data.slippage).toBe('1.5')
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
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '3000',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [
            swap({ fee: [networkFee], estimatedTimeInSeconds: 600 }),
            swap({ fee: [networkFee], estimatedTimeInSeconds: 300 }),
          ],
        },
      }),
    )

    const {
      metadata: { warnings },
    } = await client.quote(ETH, USDC, '1', { req })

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

  test('throws REQUEST_CANCELED when the signal aborts the request, even for an HTTP 400', async () => {
    const client = await createClient()
    const controller = new AbortController()
    const canceled = httpError(BAD_REQUEST, { error: 'canceled' })
    httpClient.getBestRoute.mockImplementation(async () => {
      controller.abort()
      throw canceled
    })

    const error = await quoteError(
      client.quote(ETH, USDC, '1', { req, signal: controller.signal }),
    )

    expect(error).toMatchObject({
      type: 'REQUEST_CANCELED',
      cause: canceled,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws BAD_REQUEST with the body error message for an HTTP 400', async () => {
    const client = await createClient()
    const badRequest = httpError(BAD_REQUEST, {
      error: 'Amount is too small',
      errorCode: 1,
      traceId: 2,
    })
    httpClient.getBestRoute.mockRejectedValue(badRequest)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      message: 'Amount is too small',
      type: 'BAD_REQUEST',
      cause: badRequest,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws SERVER_ERROR with the fallback message for an HTTP 500 with no error', async () => {
    const client = await createClient()
    const serverError = httpError(SERVER_ERROR, { errorCode: 42, traceId: 7 })
    httpClient.getBestRoute.mockRejectedValue(serverError)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      message: 'The request failed.',
      type: 'SERVER_ERROR',
      cause: serverError,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws REQUEST_FAILED without metadata for a network failure', async () => {
    const client = await createClient()
    const networkError = new Error('Network Error')
    httpClient.getBestRoute.mockRejectedValue(networkError)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      type: 'REQUEST_FAILED',
      cause: networkError,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws REQUEST_FAILED when the response has an error, before checking the result', async () => {
    const client = await createClient()
    const failed = response({
      result: null,
      error: 'Invalid asset',
      errorCode: 1001,
      traceId: 99,
    })
    httpClient.getBestRoute.mockResolvedValue(failed)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      message: 'Invalid asset',
      type: 'REQUEST_FAILED',
      cause: failed,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws NO_RESULT with the first diagnosis message for a null result', async () => {
    const client = await createClient()
    const empty = response({
      result: null,
      diagnosisMessages: ['No liquidity', 'Other'],
    })
    httpClient.getBestRoute.mockResolvedValue(empty)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      message: 'No result was found for this request.',
      type: 'NO_RESULT',
      metadata: { diagnosisMessage: 'No liquidity' },
    })
  })

  test('throws NO_RESULT for a result with no swaps', async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '0',
          resultType: LegacySdk.RoutingResultType.NO_ROUTE,
          swaps: [],
        },
      }),
    )

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({ type: 'NO_RESULT', metadata: {} })
  })

  test('throws BRIDGE_LIMIT for a swap outside its limits', async () => {
    const client = await createClient()
    const tooLarge = swap({
      fromAmount: '10',
      recommendedSlippage: { error: true, slippage: '3' },
    })
    httpClient.getBestRoute.mockResolvedValue(
      response({
        result: {
          outputAmount: '3000',
          resultType: LegacySdk.RoutingResultType.OK,
          swaps: [swap(), tooLarge],
        },
      }),
    )

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toMatchObject({
      type: 'BRIDGE_LIMIT',
      metadata: { swap: tooLarge, limit: 'MAX' },
    })
    expect(error).toHaveProperty('metadata', {
      swap: tooLarge,
      limit: 'MAX',
      limitValue: '10',
      exclusive: true,
    })
  })

  test('throws UNKNOWN_SLIPPAGE for a flagged swap, with or without a slippage', async () => {
    const client = await createClient()
    const flaggedResponse = response({
      result: {
        outputAmount: '3000',
        resultType: LegacySdk.RoutingResultType.OK,
        swaps: [
          swap(),
          swap({ recommendedSlippage: { error: true, slippage: '2.5' } }),
        ],
      },
    })
    httpClient.getBestRoute.mockResolvedValue(flaggedResponse)
    const { slippage: _, ...withoutSlippage } = req

    for (const sent of [req, withoutSlippage]) {
      const error = await quoteError(
        client.quote(ETH, USDC, '1', { req: sent }),
      )

      expect(error).toMatchObject({
        type: 'UNKNOWN_SLIPPAGE',
      })
      expect(error).not.toHaveProperty('metadata')
    }
  })

  test('throws REQUEST_FAILED with the original as cause for a TypeError inside the pipeline', async () => {
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(null)

    const error = await quoteError(client.quote(ETH, USDC, '1', { req }))

    expect(error).toHaveProperty('type', 'REQUEST_FAILED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('throws REQUEST_CANCELED for a TypeError inside the pipeline when the signal was aborted', async () => {
    const client = await createClient()
    const controller = new AbortController()
    httpClient.getBestRoute.mockImplementation(async () => {
      controller.abort()
      return null
    })

    const error = await quoteError(
      client.quote(ETH, USDC, '1', { req, signal: controller.signal }),
    )

    expect(error).toHaveProperty('type', 'REQUEST_CANCELED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('rejects with an SdkError raised inside the pipeline unchanged, even when the signal was aborted', async () => {
    const { SdkError } = await loadSdk()
    const client = await createClient()
    const controller = new AbortController()
    const raised = new SdkError('NO_RESULT', 'Raised inside', { metadata: {} })
    httpClient.getBestRoute.mockImplementation(async () => {
      controller.abort()
      throw raised
    })

    const error = await quoteError(
      client.quote(ETH, USDC, '1', { req, signal: controller.signal }),
    )

    expect(error).toBe(raised)
  })

  test('rejects with the SdkError a result check throws, even when the signal was aborted', async () => {
    const client = await createClient()
    const controller = new AbortController()
    const empty = response({ result: null })
    httpClient.getBestRoute.mockImplementation(async () => {
      controller.abort()
      return empty
    })

    const error = await quoteError(
      client.quote(ETH, USDC, '1', { req, signal: controller.signal }),
    )

    expect(error).toMatchObject({ type: 'NO_RESULT' })
  })

  test('narrows a caught error with instanceof SdkError, then metadata on type', async () => {
    const { SdkError } = await loadSdk()
    const client = await createClient()
    httpClient.getBestRoute.mockResolvedValue(
      response({ result: null, diagnosisMessages: ['No route'] }),
    )

    let diagnosisMessage: unknown = 'not set'
    try {
      await client.quote(ETH, USDC, '1', { req })
    } catch (error) {
      if (!(error instanceof SdkError)) {
        throw error
      }
      switch (error.type) {
        case 'INVALID_INPUT':
          expectTypeOf(error.metadata).toEqualTypeOf<Sdk.InvalidInputMetadata>()
          break
        case 'NO_RESULT':
          expectTypeOf(error.metadata).toEqualTypeOf<Sdk.NoResultMetadata>()
          diagnosisMessage = error.metadata.diagnosisMessage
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
        case 'UNKNOWN_SLIPPAGE':
        case 'CLIENT_PAUSED':
          expectTypeOf(error.metadata).toEqualTypeOf<undefined>()
      }
    }
    expect(diagnosisMessage).toBe('No route')
  })
})
