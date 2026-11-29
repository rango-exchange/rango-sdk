import type {
  ErrorFields,
  Quote,
  Route,
  RouteResponse,
  SelectedWallets,
} from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { BridgeLimitMetadata } from '../../errors/mod.js'
import type { CacheSchema, LegacyClient } from '../../types.js'
import type {
  Asset,
  BestRouteRequest,
  BestRouteResponse,
  BlockchainMeta,
  SimulationResult,
  SwapResult,
} from 'rango-sdk'

import BigNumber from 'bignumber.js'

import {
  NO_RESULT_MESSAGE,
  SdkError,
  throwRequestError,
} from '../../errors/mod.js'

/*
 * The whole-response check of a routing response: REQUEST_FAILED for a server error, then NO_RESULT, with the first
 * diagnosis message when there is one, for a missing `result`. Returns the result.
 */
export function checkRoutingResult<T>(
  response: { error?: string | null; diagnosisMessages?: string[] | null },
  result: T | null | undefined,
): T {
  if (response.error) {
    throw new SdkError('REQUEST_FAILED', response.error, { cause: response })
  }
  if (result === null || result === undefined) {
    const diagnosisMessage = response.diagnosisMessages?.[0]
    throw new SdkError('NO_RESULT', NO_RESULT_MESSAGE, {
      metadata: diagnosisMessage === undefined ? {} : { diagnosisMessage },
    })
  }
  return result
}

// A server result as a Quote: the requested amount and assets, the result's type and swaps, and the slippage.
export function toQuote(
  request: Pick<Quote, 'requestAmount' | 'from' | 'to'>,
  result: Pick<Quote, 'resultType' | 'swaps'>,
  validationStatus: Quote['validationStatus'],
  slippage: string | undefined,
): Quote {
  return {
    requestAmount: request.requestAmount,
    from: request.from,
    to: request.to,
    resultType: result.resultType,
    swaps: result.swaps,
    validationStatus,
    ...(slippage === undefined ? {} : { slippage }),
  }
}

// Compares by blockchain, symbol and address; a missing and a null address are equal.
export function isSameAsset(a: Asset, b: Asset): boolean {
  return (
    a.blockchain === b.blockchain &&
    a.symbol === b.symbol &&
    (a.address ?? null) === (b.address ?? null)
  )
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

// A decimal string as a number, or null when it isn't one.
export function parseDecimal(value: string): number | null {
  if (!DECIMAL.test(value.trim())) {
    return null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

// Checks, in order: assets differ, then amount.
export function validateSwapRequest(request: {
  from: Asset
  to: Asset
  amount: string
}): void {
  if (isSameAsset(request.from, request.to)) {
    throw new SdkError('INVALID_INPUT', '`to` is the same asset as `from`.', {
      metadata: { field: 'to', reason: 'SAME_ASSET' },
    })
  }

  const amount = parseDecimal(request.amount)
  if (amount === null) {
    throw new SdkError('INVALID_INPUT', '`amount` is not a number.', {
      metadata: { field: 'amount', reason: 'NOT_A_NUMBER' },
    })
  }
  if (amount <= 0) {
    throw new SdkError('INVALID_INPUT', '`amount` is not greater than 0.', {
      metadata: { field: 'amount', reason: 'NOT_POSITIVE' },
    })
  }
}

/**
 * Loads the blockchain list through the client's cache: a hit makes no request, a miss fetches it with `getBlockchains` and stores it.
 * A failed load throws through `throwRequestError` and stores nothing, so the next call tries again.
 * The destination check calls it, and the execution tasks reach it through the Manager's context.
 */
export async function loadBlockchains(
  httpClient: LegacyClient,
  cache: Cache<CacheSchema>,
  signal?: AbortSignal,
): Promise<readonly BlockchainMeta[]> {
  const cached = cache.get('blockchains')
  if (cached !== undefined) {
    return cached
  }
  const blockchains = await httpClient
    .getBlockchains({ signal })
    .catch((cause: unknown) => throwRequestError(cause, signal))
  cache.set('blockchains', blockchains)
  return blockchains
}

export async function getBlockchainsAndValidateDestination(
  httpClient: LegacyClient,
  cache: Cache<CacheSchema>,
  destination: string | undefined,
  blockchain: string,
  signal?: AbortSignal,
): Promise<void> {
  if (destination === undefined || destination === '') {
    return
  }
  const blockchains = await loadBlockchains(httpClient, cache, signal)
  validateDestination(destination, blockchain, blockchains)
}

// Checks a destination against the address patterns, in the blockchain list, of the blockchain named `blockchain`.
function validateDestination(
  destination: string,
  blockchain: string,
  blockchains: readonly BlockchainMeta[],
): void {
  const patterns = blockchains.find(
    (meta) => meta.name === blockchain,
  )?.addressPatterns
  if (!patterns?.length) {
    throw new SdkError(
      'INVALID_INPUT',
      "`destination` can't be checked: the destination blockchain has no address patterns in the blockchain list.",
      { metadata: { field: 'destination', reason: 'NO_ADDRESS_PATTERNS' } },
    )
  }
  if (!patterns.some((pattern) => matches(pattern, destination))) {
    throw new SdkError(
      'INVALID_INPUT',
      "`destination` doesn't match the address patterns of the destination blockchain.",
      { metadata: { field: 'destination', reason: 'PATTERN_MISMATCH' } },
    )
  }
}

// A pattern that isn't a valid regular expression matches nothing.
function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value)
  } catch {
    return false
  }
}

// The highest positive recommendation of any swap, flagged or not.
export function getMinRequiredSlippage(swaps: SwapResult[]): string | null {
  const slippages = swaps.map((swap) => swap.recommendedSlippage)
  return (
    slippages
      ?.map((s) => s?.slippage || '0')
      ?.filter((s) => parseFloat(s) > 0)
      ?.sort((a, b) => parseFloat(b) - parseFloat(a))
      ?.find(() => true) || null
  )
}

// The swap checks: BRIDGE_LIMIT for the first swap outside its limits, then UNKNOWN_SLIPPAGE.
export function validateSwaps(swaps: SwapResult[]): void {
  for (const swap of swaps) {
    const brokenLimit = getBrokenLimit(swap)
    if (brokenLimit) {
      throw new SdkError(
        'BRIDGE_LIMIT',
        "The amount is outside a swap's limits.",
        { metadata: { swap, ...brokenLimit } },
      )
    }
  }
  if (checkSlippageErrors(swaps)) {
    throw new SdkError(
      'UNKNOWN_SLIPPAGE',
      "Rango failed to compute a swap's slippage.",
    )
  }
}

// Whether the server flags a swap as having no computed slippage.
function checkSlippageErrors(swaps: SwapResult[]): boolean {
  return swaps.some((swap) => swap.recommendedSlippage?.error)
}

type BrokenLimit = Omit<BridgeLimitMetadata, 'swap'>

/*
 * A falsy limit is no limit; EXCLUSIVE limits reject an amount equal to the limit.
 * The maximum is checked last, so MAX wins when both are broken.
 */
function getBrokenLimit(swap: SwapResult): BrokenLimit | null {
  const { fromAmount, fromAmountMinValue, fromAmountMaxValue } = swap
  const exclusive = swap.fromAmountRestrictionType === 'EXCLUSIVE'
  if (fromAmountMaxValue) {
    const maximum = new BigNumber(fromAmountMaxValue)
    if (exclusive ? maximum.lte(fromAmount) : maximum.lt(fromAmount)) {
      return { limit: 'MAX', limitValue: fromAmountMaxValue, exclusive }
    }
  }
  if (fromAmountMinValue) {
    const minimum = new BigNumber(fromAmountMinValue)
    if (exclusive ? minimum.gte(fromAmount) : minimum.gt(fromAmount)) {
      return { limit: 'MIN', limitValue: fromAmountMinValue, exclusive }
    }
  }
  return null
}

// A checked best-route response, or the confirm response's checked `result`, which lacks the error fields.
type CheckedRoute = Omit<BestRouteResponse, ErrorFields | 'result'> &
  Partial<Pick<BestRouteResponse, ErrorFields>> & { result: SimulationResult }

export function omitErrorFields<
  T extends Partial<Record<ErrorFields, unknown>>,
>(response: T): Omit<T, ErrorFields> {
  const {
    error: _error,
    errorCode: _errorCode,
    traceId: _traceId,
    ...rest
  } = response
  return rest
}

// The Route: a checked route response without its error fields and diagnosis messages.
export function omitRouteErrorFields(route: CheckedRoute): RouteResponse {
  const { diagnosisMessages: _diagnosisMessages, ...rest } =
    omitErrorFields(route)
  return rest
}

export function toRoute(
  route: CheckedRoute,
  selectedWallets: SelectedWallets,
  slippage: string | undefined,
): Route {
  return {
    ...omitRouteErrorFields(route),
    selectedWallets: Object.fromEntries(
      Object.entries(selectedWallets).map(([blockchain, wallet]) => [
        blockchain,
        { ...wallet },
      ]),
    ),
    ...(slippage === undefined ? {} : { slippage }),
  }
}

// What Rango takes as `selectedWallets`: each blockchain's address, with no Wallet ID.
export function buildSelectedWalletAddresses(
  selectedWallets: SelectedWallets,
): BestRouteRequest['selectedWallets'] {
  return Object.fromEntries(
    Object.entries(selectedWallets).map(([blockchain, { address }]) => [
      blockchain,
      address,
    ]),
  )
}
