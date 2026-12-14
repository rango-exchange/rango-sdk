import type { Provider } from '@hub3js/core'
import type { EvmActions } from '@hub3js/evm'
import type { EvmWallet, SignAndSendResult } from '@rango-dev/sdk'
import type { mainAPI } from 'rango-types'

import { utils } from '@hub3js/evm'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { TransactionType } from 'rango-types'

import { tryRunAndRejectWithWalletPortError } from './errors.js'
import { findSigner, getFirstAccount, getNamespace } from './utils.js'

export type EvmNamespaces = { evm: EvmActions }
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
        const signer = await findSigner<EvmNamespaces, mainAPI.EvmTransaction>(
          provider,
          TransactionType.EVM,
        )
        const { hash, response } = await signer.signAndSendTx(
          tx,
          address,
          await namespace.getChainId(),
        )
        return buildSignAndSendResult(hash, response)
      })
    },
    async wait({ hash, response }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        const signer = await findSigner<EvmNamespaces, mainAPI.EvmTransaction>(
          provider,
          TransactionType.EVM,
        )
        if (signer.wait === undefined) {
          return { hash }
        }
        const chainId = await getNamespace(provider, NAMESPACE_KEY).getChainId()
        return signer.wait(hash, chainId, response)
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
    async signTypedData({ typedData, chainId }) {
      return tryRunAndRejectWithWalletPortError(async () => {
        const namespace = getNamespace(provider, NAMESPACE_KEY)
        // The request carries no swap wallet; hub3's EVM signer signs with the active account anyway.
        const address = getFirstAccount(namespace)
        if (address === null) {
          throw new Error(
            `The hub3 provider "${provider.id}" has no connected "${NAMESPACE_KEY}" account to sign with.`,
          )
        }
        const signer = await findSigner<EvmNamespaces, mainAPI.EvmTransaction>(
          provider,
          TransactionType.EVM,
        )
        if (signer.signTypedData === undefined) {
          throw new WalletPortError(
            WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
            'The wallet’s EVM signer cannot sign typed data.',
          )
        }
        return signer.signTypedData(typedData, address, chainId)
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

// A signer may answer a provisional hash (`hashRequiringUpdate: true` in `response`); `wait` then answers the real one.
function buildSignAndSendResult(
  hash: string,
  response: unknown,
): SignAndSendResult {
  const isHashRequiringUpdate =
    typeof response === 'object' &&
    response !== null &&
    'hashRequiringUpdate' in response &&
    response.hashRequiringUpdate === true
  return isHashRequiringUpdate
    ? { hash, response, hashRequiringUpdate: true }
    : { hash, response }
}
