import type { WalletPortErrorMetadata } from './definition.js'

/**
 * A `WalletPortError` type: an EIP-1193 or EIP-1474 code, or a custom string; see `WalletPortErrorTypes`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorType = keyof WalletPortErrorMetadata

/**
 * The options a `WalletPortError` of type `T` takes: its metadata, required when `T` takes some, and an optional
 * `cause`, the value that caused the failure, which `Error` keeps as its `cause`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorOptions<
  T extends WalletPortErrorType = WalletPortErrorType,
> = (undefined extends WalletPortErrorMetadata[T]
  ? {
      /**
       * The metadata `T` takes, which may be left out because `T` takes none.
       * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
       */
      metadata?: WalletPortErrorMetadata[T]
    }
  : {
      /**
       * The metadata `T` takes, which is required because `T` takes some.
       * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
       */
      metadata: WalletPortErrorMetadata[T]
    }) &
  ErrorOptions

/**
 * A `WalletPortError` of any type, on which checking `type` narrows `metadata`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type AnyWalletPortError = {
  [K in WalletPortErrorType]: WalletPortError<K>
}[WalletPortErrorType]

// The third argument is optional only for the types without metadata.
type WalletPortErrorArgs<T extends WalletPortErrorType> =
  undefined extends WalletPortErrorMetadata[T]
    ? [options?: WalletPortErrorOptions<T>]
    : [options: WalletPortErrorOptions<T>]

/**
 * The error for a WalletPort method to reject with, whose `type` says why it failed.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export class WalletPortError<
  T extends WalletPortErrorType = WalletPortErrorType,
> extends Error {
  /**
   * Type-only: `instanceof WalletPortError` narrows to `AnyWalletPortError`, so checking `type` then narrows
   * `metadata` (TypeScript 5.3+).
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  declare static readonly [Symbol.hasInstance]: (
    value: unknown,
  ) => value is AnyWalletPortError

  /**
   * Always `'WalletPortError'`.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  override readonly name = 'WalletPortError'
  /**
   * Why the method failed, exactly as the error's creator gave it.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  readonly type: T
  /**
   * The metadata `type` takes, or `undefined` when it takes none; `declare` emits no field, so it is a property only
   * when metadata is given.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  declare readonly metadata: WalletPortErrorMetadata[T]

  /**
   * Creates a `WalletPortError` of the given type, with options required only when the type takes metadata.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  constructor(type: T, message: string, ...args: WalletPortErrorArgs<T>)
  constructor(
    type: T,
    message: string,
    options?: { metadata?: WalletPortErrorMetadata[T] } & ErrorOptions,
  ) {
    const { metadata, ...errorOptions } = options ?? {}
    super(message, errorOptions)
    this.type = type
    if (metadata !== undefined) {
      this.metadata = metadata
    }
  }
}
