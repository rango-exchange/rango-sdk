import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'

import { Hub3Error } from '@hub3js/core'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { SignerError, SignerErrorCode } from 'rango-types'

const WALLET_PORT_ERROR_TYPE_BY_SIGNER_ERROR_CODE: Readonly<
  Record<SignerErrorCode, WalletPortErrorType>
> = {
  [SignerErrorCode.REJECTED_BY_USER]:
    WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
  [SignerErrorCode.SIGN_TX_ERROR]: WalletPortErrorTypes.CUSTOM.SIGN_TX_ERROR,
  [SignerErrorCode.SEND_TX_ERROR]: WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR,
  [SignerErrorCode.TX_FAILED_IN_BLOCKCHAIN]:
    WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN,
  [SignerErrorCode.OPERATION_UNSUPPORTED]:
    WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
  [SignerErrorCode.NOT_IMPLEMENTED]:
    WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED,
  [SignerErrorCode.UNEXPECTED_BEHAVIOUR]:
    WalletPortErrorTypes.CUSTOM.UNEXPECTED,
}

// Rejects only with a `WalletPortError`, as the SDK's WalletPort requires, so a synchronous throw is caught too.
export async function tryRunAndRejectWithWalletPortError<T>(
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (error instanceof WalletPortError) {
      throw error
    }
    throw convertToWalletPortError(error)
  }
}

function convertToWalletPortError(error: unknown): WalletPortError {
  if (
    error instanceof Hub3Error &&
    error.type === 'PROVIDER_USER_REJECTED_REQUEST'
  ) {
    return new WalletPortError(
      WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
      'User rejected the transaction',
      {
        cause: error,
      },
    )
  }
  if (error != null && SignerError.isSignerError(error)) {
    const type = WALLET_PORT_ERROR_TYPE_BY_SIGNER_ERROR_CODE[error.code]
    const errorDetail = getErrorDetail(error)
    return errorDetail === null
      ? new WalletPortError(type, error.message)
      : new WalletPortError(type, errorDetail.message, {
          cause: new Error(errorDetail.detail, { cause: error }),
        })
  }
  return new WalletPortError('UNEXPECTED', 'Unexpected error', {
    cause: error,
  })
}

function getErrorDetail(
  signerError: SignerError,
): { message: string; detail: string } | null {
  try {
    const { message, detail } = signerError.getErrorDetail()
    return typeof detail === 'string' ? { message, detail } : null
  } catch {
    return null
  }
}
