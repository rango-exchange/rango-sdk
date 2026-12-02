/*
 * To add a type:
 * 1. Add it to `WalletPortErrorMetadata` with its metadata type, or `undefined` when it takes none, and give it one
 *    sentence of TSDoc and the README link.
 * 2. When it takes metadata, define the metadata type here, and export it from `mod.ts`.
 * 3. Name it first in the matching group of `WalletPortErrorTypes` in `constants.ts`: `EIP1193` or `EIP1474` for an
 *    EIP code, `CUSTOM` for a string, and key it here by that name.
 */

import type { WalletPortErrorTypes } from './constants.js'

/**
 * The metadata each `WalletPortError` type takes, or `undefined` when it takes none.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorMetadata = {
  /**
   * `WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST]: undefined
  /**
   * `WalletPortErrorTypes.EIP1193.UNAUTHORIZED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.UNAUTHORIZED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD]: undefined
  /**
   * `WalletPortErrorTypes.EIP1193.DISCONNECTED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.DISCONNECTED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1193.CHAIN_DISCONNECTED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.CHAIN_DISCONNECTED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.PARSE_ERROR` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.PARSE_ERROR]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_REQUEST` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_REQUEST]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.METHOD_NOT_FOUND` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_FOUND]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_PARAMS` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_PARAMS]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INTERNAL_ERROR` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INTERNAL_ERROR]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_INPUT` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_INPUT]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.RESOURCE_NOT_FOUND` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.RESOURCE_NOT_FOUND]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.RESOURCE_UNAVAILABLE` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.RESOURCE_UNAVAILABLE]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.LIMIT_EXCEEDED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.LIMIT_EXCEEDED]: undefined
  /**
   * `WalletPortErrorTypes.EIP1474.JSON_RPC_VERSION_NOT_SUPPORTED` takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.JSON_RPC_VERSION_NOT_SUPPORTED]: undefined
  /**
   * The wallet failed to sign the transaction; it takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.SIGN_TX_ERROR]: undefined
  /**
   * The wallet failed to send the transaction; it takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR]: undefined
  /**
   * The transaction failed on chain; it takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN]: undefined
  /**
   * Something failed that no other type describes; it takes no metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.UNEXPECTED]: undefined
}
