/**
 * The EIP-1193 provider error codes, by name, to use as a `WalletPortError` type.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
const EIP1193 = {
  /**
   * `4001`: the user rejected the request.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  USER_REJECTED_REQUEST: 4001,
  /**
   * `4100`: the user hasn't authorized the requested method or account.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  UNAUTHORIZED: 4100,
  /**
   * `4200`: the wallet doesn't support the requested method.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  UNSUPPORTED_METHOD: 4200,
  /**
   * `4900`: the wallet is disconnected from all chains.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  DISCONNECTED: 4900,
  /**
   * `4901`: the wallet isn't connected to the requested chain.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  CHAIN_DISCONNECTED: 4901,
} as const

/**
 * The EIP-1474 JSON-RPC error codes, by name, to use as a `WalletPortError` type.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
const EIP1474 = {
  /**
   * `-32700`: the request is invalid JSON.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  PARSE_ERROR: -32700,
  /**
   * `-32600`: the JSON isn't a valid request object.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  INVALID_REQUEST: -32600,
  /**
   * `-32601`: the method doesn't exist.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  METHOD_NOT_FOUND: -32601,
  /**
   * `-32602`: the method's parameters are invalid.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  INVALID_PARAMS: -32602,
  /**
   * `-32603`: an internal JSON-RPC error happened.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  INTERNAL_ERROR: -32603,
  /**
   * `-32000`: parameters are missing or invalid.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  INVALID_INPUT: -32000,
  /**
   * `-32001`: the requested resource wasn't found.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  RESOURCE_NOT_FOUND: -32001,
  /**
   * `-32002`: the requested resource isn't available.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  RESOURCE_UNAVAILABLE: -32002,
  /**
   * `-32003`: creating the transaction failed.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  TRANSACTION_REJECTED: -32003,
  /**
   * `-32004`: the method isn't implemented.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  METHOD_NOT_SUPPORTED: -32004,
  /**
   * `-32005`: the request exceeds a defined limit.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  LIMIT_EXCEEDED: -32005,
  /**
   * `-32006`: the JSON-RPC protocol version isn't supported.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  JSON_RPC_VERSION_NOT_SUPPORTED: -32006,
} as const

/**
 * The custom `WalletPortError` types that aren't EIP codes, by name.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
const CUSTOM = {
  /**
   * `'SIGN_TX_ERROR'`: the wallet failed to sign the transaction.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  SIGN_TX_ERROR: 'SIGN_TX_ERROR',
  /**
   * `'SEND_TX_ERROR'`: the wallet failed to send the transaction.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  SEND_TX_ERROR: 'SEND_TX_ERROR',
  /**
   * `'TX_FAILED_IN_BLOCKCHAIN'`: the transaction failed on chain.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  TX_FAILED_IN_BLOCKCHAIN: 'TX_FAILED_IN_BLOCKCHAIN',
  /**
   * `'UNEXPECTED'`: something failed that no other type describes.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  UNEXPECTED: 'UNEXPECTED',
} as const

/**
 * Every `WalletPortError` type, by name, grouped into EIP-1193 codes, EIP-1474 codes and custom strings.
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
 */
export const WalletPortErrorTypes = {
  /**
   * The EIP-1193 provider error codes, by name, to use as a `WalletPortError` type.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  EIP1193,
  /**
   * The EIP-1474 JSON-RPC error codes, by name, to use as a `WalletPortError` type.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  EIP1474,
  /**
   * The custom `WalletPortError` types that aren't EIP codes, by name.
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md#usage
   */
  CUSTOM,
} as const
