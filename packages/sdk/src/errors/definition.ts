/*
 * To add an error:
 * 1. Add its type to `SdkErrorMetadata` with its metadata type, or `undefined` when it has none.
 * 2. Define the metadata type here, and export it from this folder's `mod.ts` and from the package entry.
 * 3. Document it in the README's Errors table and in the error list of each method that throws it, and how its
 *    fields are read or computed as JSDoc on its metadata type here.
 */

import type { SwapResult } from 'rango-sdk'

export type NoResultMetadata = {
  /**
   * The server's reason, when it gives one: the response's first diagnosis message. A Quote with no swaps and a
   * confirm response with no result give none.
   */
  diagnosisMessage?: string
}

export type BridgeLimitMetadata = {
  /**
   * The first swap whose input amount is outside its limits: `fromAmountMinValue` and `fromAmountMaxValue`.
   * With a `fromAmountRestrictionType` of `EXCLUSIVE`, an amount equal to a limit is out of range; with any other
   * value, or none, it's in range. A missing or empty limit is no limit.
   */
  swap: SwapResult
  /**
   * The limit the amount breaks. `MIN`: the amount must go up. `MAX`: the amount must go down.
   * When an amount breaks both, it's `MAX`.
   */
  limit: 'MIN' | 'MAX'
  /** The broken limit as the server sends it: `fromAmountMinValue` for `MIN`, `fromAmountMaxValue` for `MAX`. */
  limitValue: string
  /**
   * Whether an amount equal to `limitValue` is out of range: the swap's `fromAmountRestrictionType` is `EXCLUSIVE`.
   * For `MIN`, the amount must be greater than `limitValue` when true, and at least `limitValue` when false.
   * For `MAX`, it must be less than `limitValue` when true, and at most `limitValue` when false.
   */
  exclusive: boolean
}

export type UnknownSlippageMetadata = {
  /**
   * The zero-based index of the first checked swap whose `recommendedSlippage.error` is set.
   * - On a `quotes()` entry, it's an index in the entry's `data.swaps`.
   * - Thrown by `quote(requestId)`, it's an index in the cached Quote's swaps.
   * - Thrown by any other `quote()` or by `confirm()`, it's an index in the new response's swaps, which aren't
   *   returned. After a `confirm()`, they can differ from the cached Quote's swaps.
   */
  swapIndex: number
}

/**
 * The input field that fails a check, and why:
 * - `quote()` and `quotes()`: `to` (`SAME_ASSET` as `from`) and `amount` (`NOT_A_NUMBER` or `NOT_POSITIVE`).
 * - `quote(requestId)` and `confirm()`: `requestId` (`NOT_FOUND`: no cached Quote has it).
 * - `quotes(routeId)`: `routeId` (`NOT_FOUND`: it isn't cached, or none of its Quotes are).
 * - `confirm()`: a set `destination`, against the blockchain list (`NO_ADDRESS_PATTERNS` or `PATTERN_MISMATCH`).
 * - Every execution method: `execution` (`MISSING`: the client has no `execution` config).
 * - `execute()`: `requestId` (`NOT_FOUND`: no confirmed Route or stored Execution has it) and, for a new Execution,
 *   `options` (`MISSING`) and `derivationPaths` (`NOT_SELECTED`: the confirmed Route has no selected wallet for the
 *   blockchain `key`).
 */
export type InvalidInputMetadata =
  | { field: 'requestId'; reason: 'NOT_FOUND' }
  | { field: 'routeId'; reason: 'NOT_FOUND' }
  | { field: 'to'; reason: 'SAME_ASSET' }
  | { field: 'amount'; reason: 'NOT_A_NUMBER' | 'NOT_POSITIVE' }
  | { field: 'destination'; reason: 'NO_ADDRESS_PATTERNS' | 'PATTERN_MISMATCH' }
  | { field: 'options'; reason: 'MISSING' }
  | { field: 'derivationPaths'; reason: 'NOT_SELECTED'; key: string }
  | { field: 'execution'; reason: 'MISSING' }

export type SdkErrorMetadata = {
  NO_RESULT: NoResultMetadata
  REQUEST_FAILED: undefined
  REQUEST_CANCELED: undefined
  BAD_REQUEST: undefined
  UNAUTHORIZED: undefined
  FORBIDDEN: undefined
  NOT_FOUND: undefined
  TOO_MANY_REQUESTS: undefined
  SERVER_ERROR: undefined
  INVALID_INPUT: InvalidInputMetadata
  BRIDGE_LIMIT: BridgeLimitMetadata
  UNKNOWN_SLIPPAGE: UnknownSlippageMetadata
  CLIENT_PAUSED: undefined
}
