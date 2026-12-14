import type { WalletPortErrorMetadata } from './definition.js'

/**
 * A `WalletPortError` type: an EIP-1193 or EIP-1474 code, or a custom string; see `WalletPortErrorTypes`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorType = keyof WalletPortErrorMetadata

/**
 * The options a `WalletPortError` of type `T` takes: its metadata, required only when `T` requires it, and an optional
 * `cause`, the value that caused the failure, which `Error` keeps as its `cause`.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export type WalletPortErrorOptions<
  T extends WalletPortErrorType = WalletPortErrorType,
> = (undefined extends WalletPortErrorMetadata[T]
  ? {
      /**
       * The metadata `T` takes, which may be left out because it is optional for `T`.
       * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
       */
      metadata?: WalletPortErrorMetadata[T]
    }
  : {
      /**
       * The metadata `T` takes, which is required because `T` requires it.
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

// The third argument is optional only for the types whose metadata is optional.
type WalletPortErrorArgs<T extends WalletPortErrorType> =
  undefined extends WalletPortErrorMetadata[T]
    ? [options?: WalletPortErrorOptions<T>]
    : [options: WalletPortErrorOptions<T>]

const WALLET_PORT_ERROR_BRAND = Symbol.for(
  '@rango-dev/sdk-wallet-port-error/WalletPortError',
)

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
   * The metadata given for `type`, or `undefined` when none is given; `declare` emits no field, so it is a property only
   * when metadata is given.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  declare readonly metadata: WalletPortErrorMetadata[T]

  static {
    Object.defineProperty(WalletPortError.prototype, WALLET_PORT_ERROR_BRAND, {
      value: true,
    })
  }

  /**
   * Creates a `WalletPortError` of the given type, with options required only when the type requires metadata.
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

  /**
   * Whether `value` is a `WalletPortError` from any copy of this package.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  static isWalletPortError(value: unknown): value is AnyWalletPortError {
    return (
      typeof value === 'object' &&
      value !== null &&
      WALLET_PORT_ERROR_BRAND in value
    )
  }
}
