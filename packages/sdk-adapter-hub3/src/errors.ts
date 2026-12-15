import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'

import { Hub3Error } from '@hub3js/core'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { SignerError, SignerErrorCode } from 'rango-types'

const USER_REJECTED_MESSAGE = 'User rejected the transaction'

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
    if (WalletPortError.isWalletPortError(error)) {
      throw error
    }
    throw convertToWalletPortError(error)
  }
}

export function convertSignerErrorToWalletPortError(
  error: SignerError,
): WalletPortError {
  const type = WALLET_PORT_ERROR_TYPE_BY_SIGNER_ERROR_CODE[error.code]
  const errorDetail = getErrorDetail(error)
  return errorDetail === null
    ? new WalletPortError(type, error.message)
    : new WalletPortError(type, errorDetail.message, {
        metadata: { detail: errorDetail.detail },
        cause: error,
      })
}

export function convertToWalletPortError(error: unknown): WalletPortError {
  if (error != null && SignerError.isSignerError(error)) {
    return convertSignerErrorToWalletPortError(error)
  }
  if (isUserRejectedError(error)) {
    return new WalletPortError(
      WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
      USER_REJECTED_MESSAGE,
      {
        metadata: { detail: USER_REJECTED_MESSAGE },
        cause: error,
      },
    )
  }
  if (error instanceof Error) {
    return new WalletPortError('UNEXPECTED', 'Unexpected error', {
      metadata: { detail: error.message },
      cause: error,
    })
  }
  return new WalletPortError('UNEXPECTED', 'Unexpected error', {
    cause: error,
  })
}

function isUserRejectedError(error: unknown): boolean {
  if (
    error instanceof Hub3Error &&
    error.type === 'PROVIDER_USER_REJECTED_REQUEST'
  ) {
    return true
  }
  // `isRejectedError` stringifies the error, which might throw.
  try {
    return SignerError.isRejectedError(error)
  } catch {
    return false
  }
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
