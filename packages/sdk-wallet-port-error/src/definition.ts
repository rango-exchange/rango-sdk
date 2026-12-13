/*
 * To add a type:
 * 1. Add it to `WalletPortErrorMetadata` with its metadata type, or `WalletPortErrorDetailMetadata | undefined` when it
 *    takes only an optional detail, and give it one sentence of TSDoc and the README link.
 * 2. When it takes metadata of its own, define the metadata type here, and export it from `mod.ts`.
 * 3. Name it first in the matching group of `WalletPortErrorTypes` in `constants.ts`: `EIP1193` or `EIP1474` for an
 *    EIP code, `CUSTOM` for a string, and key it here by that name.
 */

import type { WalletPortErrorTypes } from './constants.js'

/**
 * The metadata a `WalletPortError` takes when it has only the wallet's own explanation of the failure to give.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorDetailMetadata = {
  /**
   * The wallet's own explanation of the failure, such as what the chain or wallet said; optional.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  detail?: string
}

/**
 * The metadata each `WalletPortError` type takes, which is optional when it includes `undefined`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorMetadata = {
  /**
   * `WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1193.UNAUTHORIZED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.UNAUTHORIZED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1193.DISCONNECTED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.DISCONNECTED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1193.CHAIN_DISCONNECTED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1193.CHAIN_DISCONNECTED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.PARSE_ERROR` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.PARSE_ERROR]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_REQUEST` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_REQUEST]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.METHOD_NOT_FOUND` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_FOUND]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_PARAMS` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_PARAMS]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INTERNAL_ERROR` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INTERNAL_ERROR]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.INVALID_INPUT` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.INVALID_INPUT]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.RESOURCE_NOT_FOUND` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.RESOURCE_NOT_FOUND]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.RESOURCE_UNAVAILABLE` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.RESOURCE_UNAVAILABLE]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.LIMIT_EXCEEDED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.LIMIT_EXCEEDED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * `WalletPortErrorTypes.EIP1474.JSON_RPC_VERSION_NOT_SUPPORTED` takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.EIP1474.JSON_RPC_VERSION_NOT_SUPPORTED]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * The wallet failed to sign the transaction; it takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.SIGN_TX_ERROR]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * The wallet failed to send the transaction; it takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * The transaction failed on chain; it takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN]:
    | WalletPortErrorDetailMetadata
    | undefined
  /**
   * Something failed that no other type describes; it takes an optional detail.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  [WalletPortErrorTypes.CUSTOM.UNEXPECTED]:
    | WalletPortErrorDetailMetadata
    | undefined
}
