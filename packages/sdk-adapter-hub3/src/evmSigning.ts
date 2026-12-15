import type { FindProxiedNamespace } from '@hub3js/core'
import type { EvmActions, TypedDataDefinition } from '@hub3js/evm'
import type { mainAPI } from 'rango-types'

import { Hub3Error } from '@hub3js/core'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { SignerError } from 'rango-types'

import {
  convertSignerErrorToWalletPortError,
  convertToWalletPortError,
} from './errors.js'
import { getFirstAccount, isRecord } from './utils.js'

export type EvmNamespaces = { evm: EvmActions }
export type EvmNamespace = FindProxiedNamespace<'evm', EvmNamespaces>

type Hex = `0x${string}`
type SendTransactionRequest = NonNullable<
  Parameters<EvmActions['sendTransaction']>[0]
>
type ViemTypedData = TypedDataDefinition<Record<string, unknown>, string>
type TypedDataDomain = NonNullable<ViemTypedData['domain']>
type EvmWalletErrorType = 'SEND_TX_ERROR' | 'SIGN_TX_ERROR'

// Optional action (e.g. Safe) resolving the wallet's returned hash to the on-chain one.
const RESOLVE_TRANSACTION_HASH_ACTION = 'resolveTransactionHash'
const USER_REJECTED_REQUEST_CODE = 4001
const MAX_ERROR_CHAIN_DEPTH = 10
// viem derives this type from `domain`.
const EIP712_DOMAIN_TYPE = 'EIP712Domain'
// 65-byte `0x` signature: length, `v` start, legacy `v` offset.
const SIGNATURE_LENGTH = 132
const SIGNATURE_V_START = 130
const SIGNATURE_V_LEGACY_OFFSET = 27
const HEX_RADIX = 16
const USER_REJECTED_MESSAGE = 'User rejected the transaction'
const UNEXPECTED_MESSAGE = 'Unexpected error'
const DEFAULT_MESSAGE_BY_EVM_WALLET_ERROR_TYPE: Readonly<
  Record<EvmWalletErrorType, string>
> = {
  SEND_TX_ERROR: 'Error sending the transaction',
  SIGN_TX_ERROR: 'Error signing the transaction',
}

export async function trySignAndSendEvmTransaction(
  namespace: EvmNamespace,
  tx: mainAPI.EvmTransaction,
  address: string,
  chainId: string | null,
): Promise<{ hash: Hex }> {
  if (!('sendTransaction' in namespace)) {
    throw new WalletPortError(
      WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
      "'executeEvmTransaction' is not supported by the signer",
    )
  }

  try {
    await throwIfWalletDoesNotMatch(namespace, address, chainId)
    const account = parseHex(address)

    try {
      const hash = await namespace.sendTransaction(
        buildEvmTransactionRequest(tx, account),
      )
      throwIfNotTransactionHash(hash)
      return { hash }
    } catch (error) {
      const isEip1559Error = getErrorChain(error).some(
        (item) =>
          typeof item.message === 'string' && item.message.includes('EIP-1559'),
      )
      if (!isEip1559Error) {
        throw error
      }
      // Some wallets reject EIP-1559 fees: retry with a legacy gas price.
      console.log('retrying EIP-1559 error without v2 fields ...')
      const hash = await namespace.sendTransaction(
        buildEvmTransactionRequest(tx, account, {
          shouldUseLegacyGasPrice: true,
        }),
      )
      throwIfNotTransactionHash(hash)
      return { hash }
    }
  } catch (error) {
    throw convertToEvmWalletPortError(error)
  }
}

export async function trySignEvmTypedData(
  namespace: EvmNamespace,
  typedData: ViemTypedData,
  address: string,
): Promise<Hex> {
  try {
    return await namespace.signTypedData({
      ...typedData,
      account: parseHex(address),
    })
  } catch (error) {
    throw convertToEvmWalletPortError(error, 'SIGN_TX_ERROR')
  }
}

export async function tryWaitForEvmTransaction(
  namespace: EvmNamespace,
  hash: string,
  chainId: string | undefined,
): Promise<{ hash: string }> {
  let txHash = hash

  try {
    if (
      RESOLVE_TRANSACTION_HASH_ACTION in namespace &&
      typeof namespace[RESOLVE_TRANSACTION_HASH_ACTION] === 'function'
    ) {
      const resolvedHash: unknown =
        await namespace[RESOLVE_TRANSACTION_HASH_ACTION](hash)
      if (typeof resolvedHash !== 'string') {
        throw new Error(`The wallet resolved "${hash}" to no hash.`)
      }
      txHash = resolvedHash
    }

    // The wallet only sees its current chain; a switched network is left to Rango's status check.
    const [getState] = namespace.state()
    if (!getState('connected') || !chainId) {
      return { hash: txHash }
    }
    const walletChainId = await namespace.getChainId()
    if (
      Number(walletChainId) !== Number(chainId) ||
      !('waitForTransactionReceipt' in namespace)
    ) {
      return { hash: txHash }
    }

    let replacementReason: string | undefined
    const receipt = await namespace.waitForTransactionReceipt({
      hash: parseHex(txHash),
      onReplaced: (replacement) => {
        replacementReason = replacement.reason
      },
    })

    if (replacementReason === 'cancelled') {
      throw new WalletPortError(
        'SEND_TX_ERROR',
        DEFAULT_MESSAGE_BY_EVM_WALLET_ERROR_TYPE.SEND_TX_ERROR,
        { metadata: { detail: 'Transaction replaced and canceled by user' } },
      )
    }

    if (receipt.status === 'reverted') {
      const tenderlyRevertReason = await askTenderlyForRevertReason(
        chainId,
        receipt.transactionHash,
      )
      if (tenderlyRevertReason !== undefined) {
        throw SignerError.isRejectedError(tenderlyRevertReason)
          ? buildUserRejectedWalletPortError()
          : new WalletPortError(
              'TX_FAILED_IN_BLOCKCHAIN',
              'Transaction failed in blockchain',
              { metadata: { detail: tenderlyRevertReason } },
            )
      }
    }

    return { hash: receipt.transactionHash }
  } catch (error) {
    if (WalletPortError.isWalletPortError(error)) {
      throw error
    }
    if (error != null && SignerError.isSignerError(error)) {
      throw convertSignerErrorToWalletPortError(error)
    }
    // RPCs sometimes fail even when the transaction succeeded, so Rango's status check carries on.
    return { hash: txHash }
  }
}

export function convertToViemTypedData(typedData: unknown): ViemTypedData {
  if (!isRecord(typedData) || !isRecord(typedData.types)) {
    throw new WalletPortError(
      'UNEXPECTED',
      'Unexpected Error: Could not infer typed data from message.',
    )
  }
  const { types, value } = typedData
  const primaryTypes = Object.keys(types).filter(
    (type) => type !== EIP712_DOMAIN_TYPE,
  )
  const primaryType = primaryTypes[0]
  if (primaryTypes.length !== 1 || primaryType === undefined) {
    throw new WalletPortError(
      'UNEXPECTED',
      `Unexpected Error: Expected one primary type in typed data, got ${primaryTypes.length}.`,
    )
  }
  if (!isRecord(value)) {
    throw new WalletPortError(
      'UNEXPECTED',
      'Unexpected Error: Could not infer typed data from message.',
    )
  }
  return {
    domain: convertToViemTypedDataDomain(typedData.domain),
    types: { [primaryType]: types[primaryType] },
    primaryType,
    message: value,
  }
}

export function throwIfHyperliquidSignatureIsInvalid(signature: string): void {
  if (signature.length !== SIGNATURE_LENGTH) {
    throw new WalletPortError(
      'UNEXPECTED',
      `Expected 65-byte signature (132 hex chars), got ${signature.length}`,
    )
  }
  let v = parseInt(
    signature.slice(SIGNATURE_V_START, SIGNATURE_LENGTH),
    HEX_RADIX,
  )
  if (v === 0 || v === 1) {
    v += SIGNATURE_V_LEGACY_OFFSET
  }
  const isValidV =
    v === SIGNATURE_V_LEGACY_OFFSET || v === SIGNATURE_V_LEGACY_OFFSET + 1
  if (!isValidV) {
    throw new WalletPortError(
      'UNEXPECTED',
      `Invalid signature recovery value: ${v}, expected 27 or 28`,
    )
  }
}

async function throwIfWalletDoesNotMatch(
  namespace: EvmNamespace,
  address: string,
  chainId: string | null,
): Promise<void> {
  if (chainId !== null) {
    const walletChainId = await namespace.getChainId()
    if (walletChainId && Number(walletChainId) !== Number(chainId)) {
      throw new WalletPortError('UNEXPECTED', UNEXPECTED_MESSAGE, {
        metadata: {
          detail: `Wallet chainId: '${Number(walletChainId)}' doesn't match with required chainId: '${Number(chainId)}' for tx.`,
        },
      })
    }
  }

  const walletAddress = getFirstAccount(namespace)
  if (
    walletAddress !== null &&
    walletAddress.toLowerCase() !== address.toLowerCase()
  ) {
    throw new WalletPortError('UNEXPECTED', UNEXPECTED_MESSAGE, {
      metadata: {
        detail: `Wallet address: '${walletAddress.toLowerCase()}' doesn't match with required address: '${address.toLowerCase()}' for tx.`,
      },
    })
  }
}

function parseHex(value: string): Hex {
  if (!value.startsWith('0x')) {
    throw new Error(`Expected a 0x-prefixed hex string, got "${value}".`)
  }
  return `0x${value.slice(2)}`
}

// Holds bigints, so never stored.
function buildEvmTransactionRequest(
  tx: mainAPI.EvmTransaction,
  account: Hex,
  options: { shouldUseLegacyGasPrice?: boolean } = {},
): SendTransactionRequest {
  const baseRequest = {
    account,
    // Chain is checked before sending; hub3's wallet client has none.
    chain: null,
    to: parseHex(tx.to),
    // `0x` rather than undefined: https://github.com/WalletConnect/web3modal/issues/1082#issuecomment-1637793242
    data: parseHex(tx.data || '0x'),
    // Some wallets reject a missing value, so a zero value is sent explicitly.
    value: BigInt(tx.value || 0),
    ...(tx.nonce ? { nonce: Number(BigInt(tx.nonce)) } : {}),
    ...(tx.gasLimit ? { gas: BigInt(tx.gasLimit) } : {}),
  }
  if (
    options.shouldUseLegacyGasPrice !== true &&
    tx.maxFeePerGas &&
    tx.maxPriorityFeePerGas
  ) {
    return {
      ...baseRequest,
      maxFeePerGas: BigInt(tx.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
    }
  }
  return tx.gasPrice
    ? { ...baseRequest, gasPrice: BigInt(tx.gasPrice) }
    : baseRequest
}

// Some wallets (e.g. Rainbow over WalletConnect) resolve `'null'` instead of throwing on rejection.
function throwIfNotTransactionHash(hash: unknown): void {
  if (typeof hash !== 'string' || !hash.startsWith('0x')) {
    throw new Error(
      `Received an invalid hash on signing the transaction. (hash=${String(hash)})`,
    )
  }
}

// viem wraps the wallet's error, so a rejection is looked for along the `cause` chain, then in the wallet's message.
function convertToEvmWalletPortError(
  error: unknown,
  type: EvmWalletErrorType = 'SEND_TX_ERROR',
): WalletPortError {
  if (WalletPortError.isWalletPortError(error)) {
    return error
  }
  if (error != null && SignerError.isSignerError(error)) {
    return convertSignerErrorToWalletPortError(error)
  }
  if (!error) {
    return new WalletPortError(
      type,
      DEFAULT_MESSAGE_BY_EVM_WALLET_ERROR_TYPE[type],
    )
  }
  if (getErrorChain(error).some(isRejectionItem)) {
    return buildUserRejectedWalletPortError({ cause: error })
  }

  const walletErrorMessage = getWalletErrorMessage(error)
  let isRejectedMessage: boolean
  try {
    isRejectedMessage = SignerError.isRejectedError(walletErrorMessage)
  } catch (rejectionCheckError) {
    // `isRejectedError` throws on a bigint or a cycle; that error is reported instead.
    return convertToWalletPortError(rejectionCheckError)
  }
  if (isRejectedMessage) {
    return buildUserRejectedWalletPortError({ cause: error })
  }

  const detail = getWalletErrorDetail(walletErrorMessage)
  return new WalletPortError(
    type,
    DEFAULT_MESSAGE_BY_EVM_WALLET_ERROR_TYPE[type],
    {
      ...(detail === undefined ? {} : { metadata: { detail } }),
      cause: error,
    },
  )
}

function buildUserRejectedWalletPortError(
  options: ErrorOptions = {},
): WalletPortError {
  return new WalletPortError(
    WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
    USER_REJECTED_MESSAGE,
    { metadata: { detail: USER_REJECTED_MESSAGE }, ...options },
  )
}

// The last link is usually the wallet's raw EIP-1193 error, a plain object.
function getErrorChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = []
  let current = error
  while (isRecord(current) && chain.length < MAX_ERROR_CHAIN_DEPTH) {
    chain.push(current)
    current = current.cause
  }
  return chain
}

/*
 * Some wallets (e.g. Bitget) reject with a generic -32603, so messages are checked too. Only strings reach
 * `isRejectedError`, which throws on bigints.
 */
function isRejectionItem(item: Record<string, unknown>): boolean {
  if (
    item.code === USER_REJECTED_REQUEST_CODE ||
    item.name === 'UserRejectedRequestError' ||
    (item instanceof Hub3Error &&
      item.type === 'PROVIDER_USER_REJECTED_REQUEST')
  ) {
    return true
  }
  return [item.message, item.details].some(
    (text) => typeof text === 'string' && SignerError.isRejectedError(text),
  )
}

// viem keeps the wallet's own message in `details`, behind a generic `shortMessage`.
function getWalletErrorMessage(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return error
  }
  if (
    'details' in error &&
    typeof error.details === 'string' &&
    error.details
  ) {
    return error.details
  }
  if (
    'shortMessage' in error &&
    typeof error.shortMessage === 'string' &&
    error.shortMessage
  ) {
    return error.shortMessage
  }
  return error.message
}

function getWalletErrorDetail(walletErrorMessage: unknown): string | undefined {
  if (typeof walletErrorMessage === 'string') {
    return walletErrorMessage
  }
  if (walletErrorMessage instanceof Error) {
    // Wallets may set `message` to anything.
    const message: unknown = walletErrorMessage.message
    return typeof message === 'string' ? message : undefined
  }
  if (isRecord(walletErrorMessage) && walletErrorMessage.error) {
    return typeof walletErrorMessage.error === 'string'
      ? walletErrorMessage.error
      : undefined
  }
  try {
    // Typed with `undefined`, since `JSON.stringify` answers `undefined` for a function or a symbol.
    const json: string | undefined = JSON.stringify(walletErrorMessage)
    return json
  } catch {
    return undefined
  }
}

async function askTenderlyForRevertReason(
  chainId: string,
  hash: string,
): Promise<string | undefined> {
  try {
    const tenderlyResponse = await fetch(
      `https://api.tenderly.co/api/v1/public-contract/${parseInt(chainId)}/tx/${hash}`,
      { method: 'GET' },
    )
    if (!tenderlyResponse.ok) {
      return undefined
    }
    const tenderlyAnswer: unknown = await tenderlyResponse.json()
    return isRecord(tenderlyAnswer) &&
      typeof tenderlyAnswer.error_message === 'string' &&
      tenderlyAnswer.error_message
      ? tenderlyAnswer.error_message
      : undefined
  } catch {
    return undefined
  }
}

// Some viem versions drop a string `chainId` from the signed domain.
function convertToViemTypedDataDomain(
  domain: unknown,
): TypedDataDomain | undefined {
  if (domain === undefined) {
    return undefined
  }
  if (!isRecord(domain)) {
    throw new WalletPortError(
      'UNEXPECTED',
      'Unexpected Error: Could not infer typed data from message.',
    )
  }
  const { chainId, name, version, verifyingContract, salt } = domain
  const isValidDomain =
    (chainId === undefined ||
      typeof chainId === 'string' ||
      typeof chainId === 'number' ||
      typeof chainId === 'bigint') &&
    (name === undefined || typeof name === 'string') &&
    (version === undefined || typeof version === 'string') &&
    (verifyingContract === undefined || isHex(verifyingContract)) &&
    (salt === undefined || isHex(salt))
  if (!isValidDomain) {
    throw new WalletPortError(
      'UNEXPECTED',
      'Unexpected Error: Could not infer typed data from message.',
    )
  }
  return {
    ...(name === undefined ? {} : { name }),
    ...(version === undefined ? {} : { version }),
    ...(chainId === undefined
      ? {}
      : {
          chainId:
            typeof chainId === 'string' ? Number(BigInt(chainId)) : chainId,
        }),
    ...(verifyingContract === undefined ? {} : { verifyingContract }),
    ...(salt === undefined ? {} : { salt }),
  }
}

function isHex(value: unknown): value is Hex {
  return typeof value === 'string' && value.startsWith('0x')
}
