import type * as Sdk from '../../mod.js'

import * as LegacySdk from 'rango-sdk'
import { beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import {
  BAD_REQUEST,
  ETH,
  httpClient,
  httpError,
  loadSdk,
  resetHttpClient,
  SERVER_ERROR,
  swap as sharedSwap,
  TOO_MANY_REQUESTS,
  UNAUTHORIZED,
  USDC,
} from '../../../tests/support.js'

const req: Sdk.QuotesReq = { slippage: '1.5', swappers: ['Across'] }

// What the server gets for `quotes(ETH, USDC, '1', { req })`.
const request: LegacySdk.MultiRouteRequest = {
  from: ETH,
  to: USDC,
  amount: '1',
  ...req,
}

// The shared swap, with the inclusive limits and recommended slippage this suite asserts on.
function swap(overrides: Partial<Sdk.SwapResult> = {}): Sdk.SwapResult {
  return sharedSwap({
    fromAmountRestrictionType: 'INCLUSIVE',
    recommendedSlippage: { error: false, slippage: '1' },
    ...overrides,
  })
}

const result: LegacySdk.MultiRouteSimulationResult = {
  requestId: 'request-1',
  outputAmount: '3000',
  resultType: LegacySdk.RoutingResultType.OK,
  swaps: [swap()],
  scores: [{ preferenceType: 'FEE', score: 90 }],
  tags: [{ label: 'Recommended', value: 'RECOMMENDED' }],
  missingBlockchains: [],
  walletNotSupportingFromBlockchain: false,
}

function response(overrides: Partial<LegacySdk.MultiRouteResponse> = {}) {
  return {
    from: ETH,
    to: USDC,
    requestAmount: '1',
    routeId: 'route-1',
    results: [result],
    diagnosisMessages: [],
    error: null,
    errorCode: null,
    traceId: null,
    ...overrides,
  } satisfies LegacySdk.MultiRouteResponse
}

function sentBody() {
  return httpClient.getAllRoutes.mock.lastCall?.[0]
}

describe('quotes', () => {
  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
    httpClient.getAllRoutes.mockResolvedValue(response())
  })

  test('builds the legacy client with the configured API key and base URL', async () => {
    const { RangoClient } = await loadSdk()

    new RangoClient({
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
    })

    expect(httpClient.constructorArgs).toEqual([
      ['test-key', 'https://example.test'],
    ])
  })

  test('builds the legacy client with the default base URL when none is given', async () => {
    const { RangoClient } = await loadSdk()

    new RangoClient({ apiKey: 'test-key' })

    expect(httpClient.constructorArgs).toEqual([
      ['test-key', 'https://api.rango.exchange'],
    ])
  })

  test('sends the request with the affiliate fields as given and the signal', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const controller = new AbortController()
    const affiliate = {
      affiliateRef: 'REF',
      affiliatePercent: 0.2,
      affiliateWallets: { ETH: '0xaff' },
    }

    await client.quotes(ETH, USDC, '1', {
      req: { ...req, ...affiliate },
      signal: controller.signal,
    })

    expect(sentBody()).toEqual({ ...request, ...affiliate })
    expect(httpClient.getAllRoutes.mock.lastCall?.[1]).toEqual({
      signal: controller.signal,
    })
  })

  test('sends from, to and amount alone when called without options', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    await client.quotes(ETH, USDC, '1')

    expect(httpClient.getAllRoutes.mock.lastCall).toEqual([
      { from: ETH, to: USDC, amount: '1' },
      { signal: undefined },
    ])
  })

  test('rejects from, to and amount in options.req, and the one-object call', () => {
    const misuse = async (client: Sdk.RangoClient) => {
      // @ts-expect-error from is an argument
      await client.quotes(ETH, USDC, '1', { req: { from: ETH } })
      // @ts-expect-error to is an argument
      await client.quotes(ETH, USDC, '1', { req: { to: USDC } })
      // @ts-expect-error amount is an argument
      await client.quotes(ETH, USDC, '1', { req: { amount: '2' } })
      // @ts-expect-error request fields don't sit flat in the options
      await client.quotes(ETH, USDC, '1', { slippage: '1' })
      // @ts-expect-error the one-object call is replaced
      await client.quotes(request)
    }

    expectTypeOf(misuse).toBeFunction()
    expectTypeOf<Sdk.QuotesReq>().toEqualTypeOf<
      Omit<LegacySdk.MultiRouteRequest, 'from' | 'to' | 'amount'>
    >()
  })

  test('sends no affiliate fields when the request has none', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    await client.quotes(ETH, USDC, '1', { req })

    expect(sentBody()).toEqual(request)
  })

  test('sends each request with its own affiliate', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    await client.quotes(ETH, USDC, '1', {
      req: { ...req, affiliateRef: 'OLD', affiliatePercent: 0.1 },
    })
    await client.quotes(ETH, USDC, '1', {
      req: { ...req, affiliateRef: 'NEW' },
    })

    expect(sentBody()).toEqual({ ...request, affiliateRef: 'NEW' })
  })

  test('returns data (an entry per Quote, in the server order) and metadata (the route ID and trace ID)', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        diagnosisMessages: ['Some swappers are down'],
        traceId: 12,
        results: [result, { ...result, requestId: 'request-2', tags: [] }],
      }),
    )

    const quotes = await client.quotes(ETH, USDC, '1', { req })

    const quote: Sdk.Quote = {
      requestAmount: '1',
      from: ETH,
      to: USDC,
      resultType: LegacySdk.RoutingResultType.OK,
      swaps: [swap()],
      validationStatus: [],
      slippage: '1.5',
    }
    expect(quotes).toStrictEqual({
      data: [
        {
          data: quote,
          metadata: {
            requestId: 'request-1',
            warnings: [],
            scores: [{ preferenceType: 'FEE', score: 90 }],
            tags: [{ label: 'Recommended', value: 'RECOMMENDED' }],
          },
        },
        {
          data: quote,
          metadata: {
            requestId: 'request-2',
            warnings: [],
            scores: [{ preferenceType: 'FEE', score: 90 }],
            tags: [],
          },
        },
      ],
      metadata: { traceId: 12, routeId: 'route-1' },
    })
    expectTypeOf(quotes).toEqualTypeOf<Sdk.QuotesResult>()
    expectTypeOf(quotes.data).toEqualTypeOf<Sdk.QuoteEntry[]>()
  })

  test('types the result as Results, with no _response', () => {
    expectTypeOf<Sdk.QuotesResult>().toEqualTypeOf<
      Sdk.Result<Sdk.QuoteEntry[], { traceId: number | null; routeId: string }>
    >()
    expectTypeOf<Sdk.QuoteEntry>().toEqualTypeOf<
      Sdk.Result<
        Sdk.Quote,
        {
          requestId: string
          warnings: Sdk.SdkWarning[]
          error?: Sdk.SdkError
          scores: LegacySdk.MultiRouteSimulationResult['scores']
          tags: LegacySdk.MultiRouteSimulationResult['tags']
        }
      >
    >()
    expectTypeOf<Sdk.QuotesResult>().not.toHaveProperty('_response')
    expectTypeOf<Sdk.Quote>().toEqualTypeOf<
      Pick<LegacySdk.BestRouteResponse, 'requestAmount' | 'from' | 'to'> &
        Pick<LegacySdk.SimulationResult, 'resultType' | 'swaps'> & {
          validationStatus: LegacySdk.BlockchainValidationStatus[]
          slippage?: string
        }
    >()
  })

  test('fills nothing in from the request when the response leaves fields out', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const {
      from: _from,
      to: _to,
      requestAmount: _amount,
      ...partial
    } = response()
    httpClient.getAllRoutes.mockResolvedValue(partial)

    const { data } = await client.quotes(ETH, USDC, '1', { req })

    expect(data[0]?.data.from).toBeUndefined()
    expect(data[0]?.data.to).toBeUndefined()
    expect(data[0]?.data.requestAmount).toBeUndefined()
  })

  test("gives each Quote the response's requestAmount, from and to, and the request's slippage", async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        requestAmount: '2',
        results: [
          { ...result, requestId: 'first' },
          { ...result, requestId: 'second' },
        ],
      }),
    )

    const { data } = await client.quotes(ETH, USDC, '1', {
      req: { ...req, slippage: '3' },
    })

    expect(data).toHaveLength(2)
    for (const entry of data) {
      expect(entry.data).toMatchObject({
        requestAmount: '2',
        from: ETH,
        to: USDC,
        slippage: '3',
      })
    }
  })

  test('gives a Quote no slippage key when the request had no slippage', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const { slippage: _, ...withoutSlippage } = req

    const quotes = (
      await client.quotes(ETH, USDC, '1', { req: withoutSlippage })
    ).data

    expect(quotes[0]?.data).not.toHaveProperty('slippage')
  })

  test('a Quote has no error, warnings, request ID, output amount, scores, tags or wallet fields', () => {
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('error')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('warnings')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('requestId')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('outputAmount')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('scores')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('tags')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty('missingBlockchains')
    expectTypeOf<Sdk.Quote>().not.toHaveProperty(
      'walletNotSupportingFromBlockchain',
    )
  })

  test('attaches the first SdkError to each unusable entry, in the server order, and still returns the others', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const baseSwap = swap()
    const tooSmall = swap({ fromAmountMinValue: '2' })
    const amountResult = {
      ...result,
      requestId: 'amount',
      swaps: [baseSwap, tooSmall],
    }
    const slippageResult = {
      ...result,
      requestId: 'slippage',
      swaps: [
        {
          ...baseSwap,
          recommendedSlippage: { error: true, slippage: '4' },
        },
      ],
    }
    const flaggedTooSmall = {
      ...tooSmall,
      recommendedSlippage: { error: true, slippage: '4' },
    }
    const bothResult = {
      ...result,
      requestId: 'both',
      swaps: [flaggedTooSmall],
    }
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          { ...result, requestId: 'ok', swaps: [baseSwap] },
          amountResult,
          slippageResult,
          bothResult,
        ],
      }),
    )

    const quotes = (await client.quotes(ETH, USDC, '1', { req })).data

    expect(quotes.map((entry) => entry.metadata.requestId)).toEqual([
      'ok',
      'amount',
      'slippage',
      'both',
    ])
    expect(quotes[0]?.metadata).not.toHaveProperty('error')
    expect(
      quotes.find((entry) => !entry.metadata.error)?.metadata.requestId,
    ).toBe('ok')
    expect(quotes[1]?.metadata.error).toBeInstanceOf(SdkError)
    expect(quotes[1]?.metadata.error).toMatchObject({
      type: 'BRIDGE_LIMIT',
      metadata: { swap: tooSmall, limit: 'MIN' },
    })
    expect(quotes[1]?.metadata.error).toHaveProperty('metadata', {
      swap: tooSmall,
      limit: 'MIN',
      limitValue: '2',
      exclusive: false,
    })
    expect(quotes[2]?.metadata.error).toBeInstanceOf(SdkError)
    expect(quotes[2]?.metadata.error).toMatchObject({
      type: 'UNKNOWN_SLIPPAGE',
    })
    expect(quotes[2]?.metadata.error).not.toHaveProperty('metadata')
    // The flagged entry keeps its warnings next to the error.
    expect(quotes[2]?.metadata.warnings).toEqual([
      {
        type: 'INSUFFICIENT_SLIPPAGE',
        message: 'The slippage is below the minimum the route requires.',
        metadata: {
          recommendedSlippages: [{ swapIndex: 0, slippage: '4' }],
          minRequiredSlippage: '4',
        },
      },
    ])
    // Failing both checks, the entry carries only the first error.
    const both = quotes.find((entry) => entry.metadata.requestId === 'both')
    expect(both?.metadata.error).toMatchObject({
      type: 'BRIDGE_LIMIT',
      metadata: { swap: flaggedTooSmall, limit: 'MIN' },
    })
    expect(both?.metadata.warnings).toHaveLength(1)
  })

  test('gives each Quote its own balance-independent warnings', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const unpriced = swap()
    unpriced.to = { ...unpriced.to, usdPrice: null }
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          { ...result, requestId: 'clean' },
          {
            ...result,
            requestId: 'loss',
            outputAmount: '2400',
            swaps: [swap({ toAmount: '2400' })],
          },
          { ...result, requestId: 'unpriced', swaps: [unpriced] },
          {
            ...result,
            requestId: 'slippage',
            swaps: [
              swap({ recommendedSlippage: { error: false, slippage: '2' } }),
            ],
          },
        ],
      }),
    )

    const quotes = (await client.quotes(ETH, USDC, '1', { req })).data

    expect(
      quotes.map(({ metadata }) => [metadata.requestId, metadata.warnings]),
    ).toEqual([
      ['clean', []],
      [
        'loss',
        [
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
        ],
      ],
      [
        'unpriced',
        [
          {
            type: 'UNKNOWN_PRICE',
            message: 'The USD value of the input or the output is unknown.',
          },
        ],
      ],
      [
        'slippage',
        [
          {
            type: 'INSUFFICIENT_SLIPPAGE',
            message: 'The slippage is below the minimum the route requires.',
            metadata: {
              recommendedSlippages: [{ swapIndex: 0, slippage: '2' }],
              minRequiredSlippage: '2',
            },
          },
        ],
      ],
    ])
    expectTypeOf<Sdk.QuoteEntry['metadata']['warnings']>().toEqualTypeOf<
      Sdk.SdkWarning[]
    >()
  })

  test("prices each Quote's output from its last swap's toAmount, not outputAmount", async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          {
            ...result,
            outputAmount: '3000',
            swaps: [swap(), swap({ toAmount: '2400' })],
          },
        ],
      }),
    )

    const quotes = (await client.quotes(ETH, USDC, '1', { req })).data

    expect(quotes[0]?.metadata.warnings).toEqual([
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
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    const atThreshold = await client.quotes(ETH, USDC, '1', {
      req: { ...req, slippage: '5' },
    })
    const above = await client.quotes(ETH, USDC, '1', {
      req: { ...req, slippage: '6' },
    })

    expect(atThreshold.data[0]?.metadata.warnings).toEqual([])
    expect(above.data[0]?.metadata.warnings).toEqual([
      {
        type: 'HIGH_SLIPPAGE',
        message: 'The slippage is above the high-slippage threshold.',
        metadata: { slippage: '6' },
      },
    ])
  })

  test('takes only req and signal as options', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    expectTypeOf(client.quotes).toBeCallableWith(ETH, USDC, '1', {
      req,
      signal: new AbortController().signal,
    })
    expectTypeOf(client.quotes).toBeCallableWith(ETH, USDC, '1')
    expectTypeOf<Sdk.QuotesOptions>().toEqualTypeOf<{
      req?: Sdk.QuotesReq
      signal?: AbortSignal
    }>()
  })

  test('raises HIGH_FEE and LONG_DURATION at the default thresholds', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const networkFee: Sdk.SwapResult['fee'][number] = {
      name: 'Network Fee',
      expenseType: 'FROM_SOURCE_WALLET',
      asset: ETH,
      amount: '5',
      price: 3,
      meta: null,
    }
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          {
            ...result,
            swaps: [
              swap({ fee: [networkFee], estimatedTimeInSeconds: 600 }),
              swap({ fee: [networkFee], estimatedTimeInSeconds: 300 }),
            ],
          },
        ],
      }),
    )

    const quotes = (await client.quotes(ETH, USDC, '1', { req })).data

    expect(quotes[0]?.metadata.warnings).toEqual([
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

  test('skips the slippage warnings when the request has no slippage', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          {
            ...result,
            swaps: [
              swap({ recommendedSlippage: { error: false, slippage: '2' } }),
            ],
          },
        ],
      }),
    )
    const { slippage: _, ...withoutSlippage } = req

    const quotes = (
      await client.quotes(ETH, USDC, '1', { req: withoutSlippage })
    ).data

    expect(quotes[0]?.metadata.warnings).toEqual([])
  })

  test('attaches NO_RESULT without a diagnosis message to a Quote with no swaps', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({
        results: [
          { ...result, requestId: 'empty', swaps: [] },
          { ...result, requestId: 'ok' },
        ],
        diagnosisMessages: ['Some swappers are down'],
      }),
    )

    const quotes = (await client.quotes(ETH, USDC, '1', { req })).data

    expect(quotes.map((entry) => entry.metadata.requestId)).toEqual([
      'empty',
      'ok',
    ])
    expect(quotes[0]?.metadata.error).toBeInstanceOf(SdkError)
    expect(quotes[0]?.metadata.error).toMatchObject({
      type: 'NO_RESULT',
      metadata: {},
    })
    expect(quotes[0]?.metadata.error?.metadata).not.toHaveProperty(
      'diagnosisMessage',
    )
    // With no swaps there is no USD price, and the warnings are still computed.
    expect(quotes[0]?.metadata.warnings).toEqual([
      {
        type: 'UNKNOWN_PRICE',
        message: 'The USD value of the input or the output is unknown.',
      },
    ])
    expect(quotes[1]?.metadata).not.toHaveProperty('error')
  })

  test('throws REQUEST_FAILED with the original as cause for a TypeError from checking a Quote', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const unexpected = new TypeError('unreadable limit')
    const unreadable = Object.defineProperty(swap(), 'fromAmountMinValue', {
      get() {
        throw unexpected
      },
    })
    httpClient.getAllRoutes.mockResolvedValue(
      response({ results: [{ ...result, swaps: [unreadable] }] }),
    )

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((caught) => caught)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toMatchObject({ type: 'REQUEST_FAILED', cause: unexpected })
  })

  test('throws REQUEST_FAILED with the original as cause for a TypeError inside the pipeline', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockResolvedValue(null)

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toHaveProperty('type', 'REQUEST_FAILED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('throws REQUEST_CANCELED for a TypeError inside the pipeline when the signal was aborted', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const controller = new AbortController()
    httpClient.getAllRoutes.mockImplementation(async () => {
      controller.abort()
      return null
    })

    const error = await client
      .quotes(ETH, USDC, '1', { req, signal: controller.signal })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toHaveProperty('type', 'REQUEST_CANCELED')
    expect(error).toHaveProperty('cause', expect.any(TypeError))
  })

  test('rejects with an SdkError raised inside the pipeline unchanged, even when the signal was aborted', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const controller = new AbortController()
    const raised = new SdkError('NO_RESULT', 'Raised inside', { metadata: {} })
    httpClient.getAllRoutes.mockImplementation(async () => {
      controller.abort()
      throw raised
    })

    const error = await client
      .quotes(ETH, USDC, '1', { req, signal: controller.signal })
      .catch((e: unknown) => e)

    expect(error).toBe(raised)
  })

  test('rejects with the SdkError a result check throws, even when the signal was aborted', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const controller = new AbortController()
    const empty = response({ results: [] })
    httpClient.getAllRoutes.mockImplementation(async () => {
      controller.abort()
      return empty
    })

    const error = await client
      .quotes(ETH, USDC, '1', { req, signal: controller.signal })
      .catch((e: unknown) => e)

    expect(error).toMatchObject({ type: 'NO_RESULT' })
  })

  test.each<
    [
      string,
      { from?: Sdk.Asset; to?: Sdk.Asset; amount?: string },
      string,
      string,
    ]
  >([
    ['to is the same asset as from', { to: { ...ETH } }, 'to', 'SAME_ASSET'],
    [
      'to has the same blockchain, symbol and address as from',
      { from: USDC, to: { ...USDC } },
      'to',
      'SAME_ASSET',
    ],
    [
      'to is the same asset and the amount is not a number',
      { to: { ...ETH }, amount: 'x' },
      'to',
      'SAME_ASSET',
    ],
    ['the amount is not a number', { amount: '' }, 'amount', 'NOT_A_NUMBER'],
    ['the amount is 0', { amount: '0' }, 'amount', 'NOT_POSITIVE'],
    ['the amount is negative', { amount: '-1' }, 'amount', 'NOT_POSITIVE'],
  ])(
    'throws INVALID_INPUT without sending a request when %s',
    async (_, overrides, field, reason) => {
      const { RangoClient, SdkError } = await loadSdk()
      const client = new RangoClient({
        apiKey: 'test-key',
      })

      const error = await client
        .quotes(
          overrides.from ?? ETH,
          overrides.to ?? USDC,
          overrides.amount ?? '1',
          { req },
        )
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(SdkError)
      expect(error).toHaveProperty('name', 'SdkError')
      expect(error).toMatchObject({
        type: 'INVALID_INPUT',
        metadata: { field, reason },
      })
      expect(httpClient.getAllRoutes).not.toHaveBeenCalled()
    },
  )

  test.each([
    ['blockchain', { ...ETH, blockchain: 'ARBITRUM' }],
    ['symbol', { ...ETH, symbol: 'WETH' }],
    ['address', { ...ETH, address: '0x1' }],
  ])('sends a request whose assets differ only by %s', async (_, to) => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })

    await client.quotes(ETH, to, '1', { req })

    expect(httpClient.getAllRoutes).toHaveBeenCalledOnce()
  })

  test.each(['abc', '0', '100'])(
    'sends the slippage %j as it is',
    async (slippage) => {
      const { RangoClient } = await loadSdk()
      const client = new RangoClient({
        apiKey: 'test-key',
      })

      await client.quotes(ETH, USDC, '1', { req: { ...req, slippage } })

      expect(httpClient.getAllRoutes).toHaveBeenCalledWith(
        { ...request, slippage },
        expect.anything(),
      )
    },
  )

  test('throws BAD_REQUEST with the body error message for an HTTP 400', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const badRequest = httpError(BAD_REQUEST, {
      error: 'Amount is too small',
      errorCode: 1,
      traceId: 2,
    })
    httpClient.getAllRoutes.mockRejectedValue(badRequest)

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toMatchObject({
      message: 'Amount is too small',
      type: 'BAD_REQUEST',
      cause: badRequest,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test.each([
    ['an empty', []],
    ['a null', null],
  ])(
    'throws NO_RESULT with the first diagnosis message for %s result list',
    async (_, results) => {
      const { RangoClient, SdkError } = await loadSdk()
      const client = new RangoClient({
        apiKey: 'test-key',
      })
      const noResults = response({
        results: results as LegacySdk.MultiRouteSimulationResult[],
        diagnosisMessages: ['No route', 'Try another amount'],
      })
      httpClient.getAllRoutes.mockResolvedValue(noResults)

      const error = await client
        .quotes(ETH, USDC, '1', { req })
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(SdkError)
      expect(error).toMatchObject({
        message: 'No result was found for this request.',
        type: 'NO_RESULT',
        metadata: { diagnosisMessage: 'No route' },
      })
    },
  )

  test.each([
    ['an empty', []],
    ['a null', null],
  ])(
    'throws NO_RESULT without a diagnosis message for %s result list with no diagnosis',
    async (_, results) => {
      const { RangoClient } = await loadSdk()
      const client = new RangoClient({
        apiKey: 'test-key',
      })
      httpClient.getAllRoutes.mockResolvedValue(
        response({
          results: results as LegacySdk.MultiRouteSimulationResult[],
          diagnosisMessages: [],
        }),
      )

      const error = await client
        .quotes(ETH, USDC, '1', { req })
        .catch((e: unknown) => e)

      expect(error).toMatchObject({ type: 'NO_RESULT', metadata: {} })
      expect((error as Sdk.SdkError).metadata).not.toHaveProperty(
        'diagnosisMessage',
      )
    },
  )

  test('throws REQUEST_CANCELED when the signal aborts the request, even for an HTTP 400', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const controller = new AbortController()
    const canceled = httpError(BAD_REQUEST, { error: 'canceled' })
    httpClient.getAllRoutes.mockImplementation(async () => {
      controller.abort()
      throw canceled
    })

    const error = await client
      .quotes(ETH, USDC, '1', { req, signal: controller.signal })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toMatchObject({ type: 'REQUEST_CANCELED', cause: canceled })
  })

  test.each([
    [UNAUTHORIZED, 'UNAUTHORIZED'],
    [TOO_MANY_REQUESTS, 'TOO_MANY_REQUESTS'],
    [SERVER_ERROR, 'SERVER_ERROR'],
  ])(
    'throws an HTTP %i as %s with the body error message, keeping the cause',
    async (status, type) => {
      const { RangoClient, SdkError } = await loadSdk()
      const client = new RangoClient({
        apiKey: 'test-key',
      })
      const failure = httpError(status, {
        error: 'Failed',
        errorCode: 42,
        traceId: 7,
      })
      httpClient.getAllRoutes.mockRejectedValue(failure)

      const error = await client
        .quotes(ETH, USDC, '1', { req })
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(SdkError)
      expect(error).toBeInstanceOf(Error)
      expect(error).toMatchObject({
        message: 'Failed',
        type,
        cause: failure,
      })
      expect(error).not.toHaveProperty('metadata')
    },
  )

  test('throws REQUEST_FAILED without metadata for a network failure', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const networkError = new Error('Network Error')
    httpClient.getAllRoutes.mockRejectedValue(networkError)

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((e: unknown) => e)

    expect(error).toMatchObject({
      type: 'REQUEST_FAILED',
      cause: networkError,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('throws REQUEST_FAILED when the response has an error, keeping the response as the cause', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    const failed = response({
      results: [],
      error: 'Invalid asset',
      errorCode: 1001,
      traceId: 99,
    })
    httpClient.getAllRoutes.mockResolvedValue(failed)

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toMatchObject({
      message: 'Invalid asset',
      type: 'REQUEST_FAILED',
      cause: failed,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test('narrows a caught error with instanceof, then metadata on type', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockRejectedValue(new Error('Network Error'))

    let type: unknown
    try {
      await client.quotes(ETH, USDC, '1', { req })
    } catch (error) {
      if (!(error instanceof SdkError)) {
        throw error
      }
      type = error.type
      if (error.type === 'REQUEST_FAILED') {
        expectTypeOf(error.metadata).toEqualTypeOf<undefined>()
      } else if (error.type === 'NO_RESULT') {
        expectTypeOf(error.metadata).toEqualTypeOf<Sdk.NoResultMetadata>()
      } else if (error.type === 'INVALID_INPUT') {
        expectTypeOf(error.metadata).toEqualTypeOf<Sdk.InvalidInputMetadata>()
      } else if (error.type === 'BRIDGE_LIMIT') {
        expectTypeOf(error.metadata).toEqualTypeOf<Sdk.BridgeLimitMetadata>()
      } else {
        expectTypeOf(error.type).toEqualTypeOf<
          | 'REQUEST_CANCELED'
          | 'BAD_REQUEST'
          | 'UNAUTHORIZED'
          | 'FORBIDDEN'
          | 'NOT_FOUND'
          | 'TOO_MANY_REQUESTS'
          | 'SERVER_ERROR'
          | 'UNKNOWN_SLIPPAGE'
          | 'CLIENT_PAUSED'
        >()
        expectTypeOf(error.metadata).toEqualTypeOf<undefined>()
      }
    }
    expect(type).toBe('REQUEST_FAILED')
  })

  test('throws every error as an SdkError named SdkError', async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({
      apiKey: 'test-key',
    })
    httpClient.getAllRoutes.mockRejectedValue(new Error('Network Error'))

    const error = await client
      .quotes(ETH, USDC, '1', { req })
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(SdkError)
    expect(error).toBeInstanceOf(Error)
    expect(error).toHaveProperty('name', 'SdkError')
  })

  test("types an entry's error as an optional SdkError", () => {
    expectTypeOf<Sdk.QuoteEntry['metadata']['error']>().toEqualTypeOf<
      Sdk.SdkError | undefined
    >()
    expectTypeOf<{
      data: Sdk.Quote
      metadata: {
        requestId: string
        warnings: Sdk.SdkWarning[]
        scores: []
        tags: []
      }
    }>().toExtend<Sdk.QuoteEntry>()
  })
})

describe('quotes(routeId)', () => {
  // How many route IDs and Quotes the client keeps.
  const KEPT_ROUTES = 10
  const KEPT_QUOTES = 100

  beforeEach(() => {
    vi.resetModules()
    resetHttpClient()
  })

  // Answers the next `quotes()` call with these request IDs under this route ID.
  function answerWith(routeId: string, requestIds: string[]) {
    httpClient.getAllRoutes.mockResolvedValueOnce(
      response({
        routeId,
        results: requestIds.map((requestId) => ({ ...result, requestId })),
      }),
    )
  }

  function requestIdsOf(quotes: Sdk.QuotesResult): string[] {
    return quotes.data.map((entry) => entry.metadata.requestId)
  }

  async function expectRouteNotFound(read: () => unknown) {
    const { SdkError } = await loadSdk()
    let caught: unknown
    try {
      read()
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(SdkError)
    expect(caught).toMatchObject({
      type: 'INVALID_INPUT',
      metadata: { field: 'routeId', reason: 'NOT_FOUND' },
    })
  }

  test("returns the fresh call's entries synchronously, in the server order, with the same warnings and errors, and makes no request", async () => {
    const { RangoClient, SdkError } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    httpClient.getAllRoutes.mockResolvedValueOnce(
      response({
        traceId: 7,
        results: [
          {
            ...result,
            requestId: 'second-best',
            swaps: [swap({ toAmount: '2400' })],
          },
          {
            ...result,
            requestId: 'too-small',
            swaps: [swap({ fromAmountMinValue: '2' })],
          },
          { ...result, requestId: 'best' },
        ],
      }),
    )
    const fresh = await client.quotes(ETH, USDC, '1', { req })
    httpClient.getAllRoutes.mockClear()

    const cached = client.quotes('route-1')

    expect(cached).not.toBeInstanceOf(Promise)
    expect(cached).toStrictEqual(fresh)
    expect(requestIdsOf(cached)).toEqual(['second-best', 'too-small', 'best'])
    expect(cached.metadata).toEqual({ traceId: 7, routeId: 'route-1' })
    expect(cached.data[0]?.metadata.warnings).toHaveLength(1)
    expect(cached.data[1]?.metadata.error).toBeInstanceOf(SdkError)
    expect(cached.data[1]?.metadata.error).toMatchObject({
      type: 'BRIDGE_LIMIT',
    })
    expect(httpClient.getAllRoutes).not.toHaveBeenCalled()
    // Never called: only their return types are checked.
    const read = () => client.quotes('route-1')
    const fetch = async () => client.quotes(ETH, USDC, '1')
    expectTypeOf(read).returns.toEqualTypeOf<Sdk.QuotesResult>()
    expectTypeOf(fetch).returns.toEqualTypeOf<Promise<Sdk.QuotesResult>>()
  })

  test('throws INVALID_INPUT NOT_FOUND synchronously for an unknown route ID', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })

    await expectRouteNotFound(() => client.quotes('route-1'))
    answerWith('route-1', ['request-1'])
    await client.quotes(ETH, USDC, '1', { req })
    await expectRouteNotFound(() => client.quotes('route-2'))
  })

  test('keeps the last 10 route IDs: the 11th call makes the first unreadable', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    for (let index = 0; index <= KEPT_ROUTES; index++) {
      answerWith(`route-${index}`, [`request-${index}`])
      await client.quotes(ETH, USDC, '1', { req })
    }

    await expectRouteNotFound(() => client.quotes('route-0'))
    expect(requestIdsOf(client.quotes('route-1'))).toEqual(['request-1'])
    expect(requestIdsOf(client.quotes('route-10'))).toEqual(['request-10'])
  })

  test('counts a repeated route ID as the newest, with its latest entries', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    answerWith('route-a', ['old'])
    await client.quotes(ETH, USDC, '1', { req })
    for (let index = 0; index < KEPT_ROUTES - 1; index++) {
      answerWith(`route-${index}`, [`request-${index}`])
      await client.quotes(ETH, USDC, '1', { req })
    }
    answerWith('route-a', ['new'])
    await client.quotes(ETH, USDC, '1', { req })
    answerWith('route-last', ['last'])
    await client.quotes(ETH, USDC, '1', { req })

    expect(requestIdsOf(client.quotes('route-a'))).toEqual(['new'])
    await expectRouteNotFound(() => client.quotes('route-0'))
  })

  test('skips the Quotes evicted past the last 100, and shows the rest', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    answerWith('route-old', ['old-1', 'old-2', 'old-3'])
    await client.quotes(ETH, USDC, '1', { req })
    answerWith(
      'route-new',
      Array.from({ length: KEPT_QUOTES - 2 }, (_, index) => `new-${index}`),
    )
    await client.quotes(ETH, USDC, '1', { req })

    expect(requestIdsOf(client.quotes('route-old'))).toEqual(['old-2', 'old-3'])
    expect(client.quotes('route-new').data).toHaveLength(KEPT_QUOTES - 2)
  })

  test('throws INVALID_INPUT NOT_FOUND synchronously once every Quote of the route is evicted', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    answerWith('route-old', ['old-1', 'old-2'])
    await client.quotes(ETH, USDC, '1', { req })
    answerWith(
      'route-new',
      Array.from({ length: KEPT_QUOTES }, (_, index) => `new-${index}`),
    )
    await client.quotes(ETH, USDC, '1', { req })

    await expectRouteNotFound(() => client.quotes('route-old'))
  })

  test.each([
    ['INVALID_INPUT', () => undefined, '0'],
    [
      'NO_RESULT',
      () =>
        httpClient.getAllRoutes.mockResolvedValueOnce(
          response({ routeId: 'route-thrown', results: [] }),
        ),
      '1',
    ],
    [
      'REQUEST_FAILED',
      () =>
        httpClient.getAllRoutes.mockRejectedValueOnce(
          new Error('Network Error'),
        ),
      '1',
    ],
  ])(
    'caches nothing from a call that throws %s',
    async (type, arrange, amount) => {
      const { RangoClient } = await loadSdk()
      const client = new RangoClient({ apiKey: 'test-key' })
      answerWith('route-kept', ['kept'])
      const kept = await client.quotes(ETH, USDC, '1', { req })
      arrange()

      const error = await client
        .quotes(ETH, USDC, amount, { req })
        .catch((e: unknown) => e)

      expect(error).toMatchObject({ type })
      await expectRouteNotFound(() => client.quotes('route-thrown'))
      expect(client.quotes('route-kept')).toStrictEqual(kept)
    },
  )

  test('never lets a mutated result change a later read, and never returns the same objects twice', async () => {
    const { RangoClient } = await loadSdk()
    const client = new RangoClient({ apiKey: 'test-key' })
    httpClient.getAllRoutes.mockResolvedValueOnce(
      response({
        to: { ...USDC },
        results: [
          {
            ...result,
            swaps: [swap()],
            scores: [...result.scores],
            tags: [...result.tags],
          },
        ],
      }),
    )
    const fresh = await client.quotes(ETH, USDC, '1', { req })
    const before = structuredClone(fresh)

    function mutate(quotes: Sdk.QuotesResult) {
      const [entry] = quotes.data
      if (!entry) {
        throw new Error('quotes() returned no entry')
      }
      entry.data.to.blockchain = 'X'
      entry.data.slippage = '99'
      const [firstSwap] = entry.data.swaps
      if (firstSwap) {
        firstSwap.toAmount = '0'
      }
      entry.metadata.requestId = 'mutated'
      entry.metadata.scores.length = 0
      entry.metadata.tags.length = 0
      entry.metadata.warnings.push({
        type: 'UNKNOWN_PRICE',
        message: 'mutated',
      })
      quotes.metadata.traceId = 99
      quotes.data.length = 0
    }
    mutate(fresh)
    const first = client.quotes('route-1')
    expect(first).toStrictEqual(before)
    mutate(first)
    const second = client.quotes('route-1')
    const third = client.quotes('route-1')

    expect(second).toStrictEqual(before)
    expect(third).not.toBe(second)
    expect(third.data[0]).not.toBe(second.data[0])
    expect(third.data[0]?.data.swaps).not.toBe(second.data[0]?.data.swaps)
    expect(third.data[0]?.metadata.scores).not.toBe(
      second.data[0]?.metadata.scores,
    )
  })

  test("doesn't find another client's route ID", async () => {
    const { RangoClient } = await loadSdk()
    const first = new RangoClient({ apiKey: 'test-key' })
    const second = new RangoClient({ apiKey: 'test-key' })
    answerWith('route-1', ['request-1'])

    await first.quotes(ETH, USDC, '1', { req })

    expect(requestIdsOf(first.quotes('route-1'))).toEqual(['request-1'])
    await expectRouteNotFound(() => second.quotes('route-1'))
  })
})

describe('quotes exports', () => {
  test('exposes no client.cache, and exports no cache types, Cache class or QuotesData', async () => {
    const sdk = await loadSdk()
    const client = new sdk.RangoClient({ apiKey: 'test-key' })

    expect('cache' in client).toBe(false)
    // @ts-expect-error the cache is private
    void client.cache
    expect('Cache' in sdk).toBe(false)
    expect(Object.keys(sdk).filter((name) => /KEY/i.test(name))).toEqual([])
    // @ts-expect-error Cache is not exported.
    void sdk.Cache
    // @ts-expect-error ReadonlyCache is removed.
    expectTypeOf<Sdk.ReadonlyCache>().not.toBeNever()
    // @ts-expect-error CacheSchema is internal.
    expectTypeOf<Sdk.CacheSchema>().not.toBeNever()
    // @ts-expect-error QuotesData is removed.
    expectTypeOf<Sdk.QuotesData>().not.toBeNever()
    // @ts-expect-error QuotesRequest is replaced by QuotesReq.
    expectTypeOf<Sdk.QuotesRequest>().not.toBeNever()
  })
})
