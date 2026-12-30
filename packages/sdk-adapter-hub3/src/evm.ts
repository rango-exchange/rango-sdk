import type { EvmNamespaces } from './evmSigning.js'
import type { Provider } from '@hub3js/core'
import type { EvmWallet } from '@rango-dev/sdk'

import { utils } from '@hub3js/evm'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { TransactionType } from 'rango-types'

import { tryRunAndRejectWithWalletPortError } from './errors.js'
import {
  convertToViemTypedData,
  RESOLVE_TRANSACTION_HASH_ACTION,
  throwIfHyperliquidSignatureIsInvalid,
  trySignAndSendEvmTransaction,
  trySignEvmTypedData,
  tryWaitForEvmTransaction,
} from './evmSigning.js'
import { getFirstAccount, getNamespace } from './utils.js'

export type { EvmNamespaces } from './evmSigning.js'
export type EvmProvider = Provider<EvmNamespaces>

const NAMESPACE_KEY = 'evm'

/*
 * The EVM wallet a hub3 **Host**'s `getWallet` answers for `evm`, on every EVM blockchain, Hyperliquid (blockchain
 * `HYPERLIQUID`) included.
 */
export function hub3EvmAdapter(provider: EvmProvider): EvmWallet {
  return {
    async getAccount() {
      return tryRunAndRejectWithWalletPortError(async () => {
        return getFirstAccount(provider.get(NAMESPACE_KEY))
      })
    },
    async getChainId() {
      return tryRunAndRejectWithWalletPortError(async () => {
        return getNamespace(provider, NAMESPACE_KEY).getChainId()
      })
    },
    async switchChain({ chainId, chain }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        await getNamespace(provider, NAMESPACE_KEY).connect(
          chain === undefined ? chainId : { chainId, ...chain },
        )
      })
    },
    async signAndSend({ tx }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        const namespace = getNamespace(provider, NAMESPACE_KEY)
        const address = getFirstAccount(namespace)
        if (address === null) {
          throw new Error(
            `The hub3 provider "${provider.id}" has no connected "${NAMESPACE_KEY}" account to sign with.`,
          )
        }
        const { hash } = await trySignAndSendEvmTransaction(
          namespace,
          tx,
          address,
        )
        return RESOLVE_TRANSACTION_HASH_ACTION in namespace
          ? { hash, hashRequiringUpdate: true }
          : { hash }
      })
    },
    async wait({ hash, chainId }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        return tryWaitForEvmTransaction(
          getNamespace(provider, NAMESPACE_KEY),
          hash,
          chainId,
        )
      })
    },
    async getAllowance({ prerequisite }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        return getNamespace(provider, NAMESPACE_KEY).getAllowance({
          token: prerequisite.token,
          owner: prerequisite.wallet,
          spender: prerequisite.spender,
        })
      })
    },
    async buildTransaction({ prerequisite }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        return {
          type: TransactionType.EVM,
          blockChain: prerequisite.blockChain,
          from: prerequisite.wallet,
          to: prerequisite.token,
          data: utils.encodeApproveCallData(
            prerequisite.spender,
            prerequisite.amount,
          ),
          value: null,
          nonce: null,
          gasLimit: null,
          gasPrice: null,
          maxPriorityFeePerGas: null,
          maxFeePerGas: null,
          isApprovalTx: true,
          prerequisites: [],
        }
      })
    },
    async getTransactionInfo({ hash }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        const prefixedHash: `0x${string}` = hash.startsWith('0x')
          ? `0x${hash.slice(2)}`
          : `0x${hash}`
        try {
          const { status } = await getNamespace(
            provider,
            NAMESPACE_KEY,
          ).getTransactionReceipt({ hash: prefixedHash })
          return status === 'reverted' ? 'failed' : 'success'
        } catch (error) {
          if (isReceiptNotFound(error)) {
            return 'pending'
          }
          throw error
        }
      })
    },
    async signTypedData({ typedData }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        const namespace = getNamespace(provider, NAMESPACE_KEY)
        // The request carries no swap wallet, so the Active account signs.
        const address = getFirstAccount(namespace)
        if (address === null) {
          throw new Error(
            `The hub3 provider "${provider.id}" has no connected "${NAMESPACE_KEY}" account to sign with.`,
          )
        }
        if (!('signTypedData' in namespace)) {
          throw new WalletPortError(
            WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
            'The wallet’s hub3 "evm" namespace cannot sign typed data.',
          )
        }
        const signature = await trySignEvmTypedData(
          namespace,
          convertToViemTypedData(typedData),
          address,
        )
        throwIfHyperliquidSignatureIsInvalid(signature)
        return signature
      })
    },
  }
}

// Matches viem's error by name, not `instanceof`, so it still holds when the app bundles another copy of viem.
function isReceiptNotFound(error: unknown): boolean {
  let cause = error
  while (cause instanceof Error) {
    if (cause.name === 'TransactionReceiptNotFoundError') {
      return true
    }
    cause = cause.cause
  }
  return false
}
