import type { BlockReason, StepEvent } from '../mod.js'
import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'
import type { APIErrorCode, TransactionPrerequisiteType } from 'rango-types'

import { WalletPortErrorTypes } from '@rango-dev/sdk-wallet-port-error'
import { TransactionType } from 'rango-types'

export const QUEUE_NAME = 'sdk-swap'

export const HEX = 16

export const POLL_INTERVAL_MS = 5_000

export const ALLOWANCE_CONSECUTIVE_SUFFICIENT_READS = 2

export const ALLOWANCE_READ_INTERVAL_MS = 3_000

export const ALLOWANCE_TIMEOUT_MS = 30_000

// The trustline limit the SDK sets, and a trustline's need in the met test, per blockchain.
export const TRUSTLINE_LIMIT_BY_BLOCKCHAIN: Readonly<{
  XRPL: string
  STELLAR: string
}> = {
  XRPL: '10000000000000',
  STELLAR: '922337203685.4775807',
}

export const BLOCKED_EVENT_STATUS_BY_BLOCK_REASON: Readonly<
  Record<
    BlockReason['reason'],
    Extract<StepEvent, { type: 'tx_execution_blocked' }>['status']
  >
> = {
  NOT_CONNECTED: 'waiting_for_wallet_connect',
  ACCOUNT_MISMATCH: 'waiting_for_change_wallet_account',
  NETWORK_MISMATCH: 'waiting_for_network_change',
}

export const REASON_CODE_BY_WALLET_PORT_ERROR_TYPE: Readonly<
  Record<WalletPortErrorType, APIErrorCode>
> = {
  [WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST]: 'USER_REJECT',
  [WalletPortErrorTypes.EIP1193.UNAUTHORIZED]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1193.DISCONNECTED]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1193.CHAIN_DISCONNECTED]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.PARSE_ERROR]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.INVALID_REQUEST]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_FOUND]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.INVALID_PARAMS]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.INTERNAL_ERROR]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.INVALID_INPUT]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.RESOURCE_NOT_FOUND]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.RESOURCE_UNAVAILABLE]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.TRANSACTION_REJECTED]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.LIMIT_EXCEEDED]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.EIP1474.JSON_RPC_VERSION_NOT_SUPPORTED]:
    'CLIENT_UNEXPECTED_BEHAVIOUR',
  [WalletPortErrorTypes.CUSTOM.SIGN_TX_ERROR]: 'CALL_WALLET_FAILED',
  [WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR]: 'SEND_TX_FAILED',
  [WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN]:
    'TX_FAILED_IN_BLOCKCHAIN',
  [WalletPortErrorTypes.CUSTOM.UNEXPECTED]: 'CLIENT_UNEXPECTED_BEHAVIOUR',
}

export const PREREQUISITE_READ_FAILURE_MESSAGE_BY_TYPE: Readonly<
  Record<TransactionPrerequisiteType, string>
> = {
  EVM_APPROVE: 'Could not read the current allowance from the node.',
  TRON_APPROVE: 'Could not read the current allowance from the node.',
  XRPL_CHANGE_TRUSTLINE: 'Could not get account lines from XRPL.',
  STELLAR_CHANGE_TRUSTLINE: 'Could not get account lines from Stellar.',
}

// A Prerequisite type that isn't a key is refused.
export const TX_TYPE_BY_PREREQUISITE_TYPE = {
  EVM_APPROVE: TransactionType.EVM,
  TRON_APPROVE: TransactionType.TRON,
  XRPL_CHANGE_TRUSTLINE: TransactionType.XRPL,
  STELLAR_CHANGE_TRUSTLINE: TransactionType.STELLAR,
} satisfies Readonly<Record<TransactionPrerequisiteType, TransactionType>>

export const SUPPORTED_HYPERLIQUID_ACTION_TYPES: ReadonlySet<string> = new Set([
  'withdraw3',
  'usdSend',
])

export const HYPERLIQUID_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange'

export const HYPERLIQUID_EXPLORER_URL = 'https://rpc.hyperliquid.xyz/explorer'
