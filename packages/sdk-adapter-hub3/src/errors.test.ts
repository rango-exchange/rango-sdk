import type { WalletPortErrorType } from '@rango-dev/sdk-wallet-port-error'

import { Hub3Error } from '@hub3js/core'
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'
import { SignerError, SignerErrorCode } from 'rango-types'
import { describe, expect, test, vi } from 'vitest'

import { expectWalletPortError, signerError } from '../tests/support.js'

import {
  convertSignerErrorToWalletPortError,
  tryRunAndRejectWithWalletPortError,
} from './errors.js'

async function rejectionOf(error: unknown): Promise<unknown> {
  return tryRunAndRejectWithWalletPortError(async () => {
    throw error
  }).catch((rejection: unknown) => rejection)
}

const USER_REJECTED_MESSAGE = 'User rejected the transaction'

const rejectionLookalikes: [string, unknown][] = [
  [
    'an Error that says "User rejected" with no code',
    new Error('User rejected'),
  ],
  ['a plain object with `code: 4001` that hub3 did not wrap', { code: 4001 }],
  ['a string that says "User denied"', 'User denied'],
]

const unexpectedErrors: [string, Error, string][] = [
  [
    'another Hub3Error',
    new Hub3Error('PROVIDER_UNEXPECTED', 'The wallet crashed.'),
    'The wallet crashed.',
  ],
  [
    'an Error that only copies hub3’s user-rejected name and type',
    Object.assign(new Error('The wallet said no.'), {
      name: 'Hub3Error',
      type: 'PROVIDER_USER_REJECTED_REQUEST',
    }),
    'The wallet said no.',
  ],
  ['an Error', new Error('RPC down'), 'RPC down'],
]

const unexpectedNonErrors: [string, unknown][] = [
  ['a string', 'RPC down'],
  ['a number', 0],
  ['null', null],
  ['undefined', undefined],
  ['an object holding a BigInt', { value: BigInt(1) }],
]

const signerErrorCodes: [
  SignerErrorCode,
  WalletPortErrorType,
  string,
  string,
][] = [
  [
    SignerErrorCode.REJECTED_BY_USER,
    WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
    USER_REJECTED_MESSAGE,
    USER_REJECTED_MESSAGE,
  ],
  [
    SignerErrorCode.SIGN_TX_ERROR,
    'SIGN_TX_ERROR',
    'Error signing the transaction',
    'Wallet said no',
  ],
  [
    SignerErrorCode.SEND_TX_ERROR,
    'SEND_TX_ERROR',
    'Error sending the transaction',
    'Wallet said no',
  ],
  [
    SignerErrorCode.TX_FAILED_IN_BLOCKCHAIN,
    'TX_FAILED_IN_BLOCKCHAIN',
    'Transaction failed in blockchain',
    'Wallet said no',
  ],
  [
    SignerErrorCode.OPERATION_UNSUPPORTED,
    WalletPortErrorTypes.EIP1193.UNSUPPORTED_METHOD,
    'Unsupported operation',
    'Wallet said no',
  ],
  [
    SignerErrorCode.NOT_IMPLEMENTED,
    WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED,
    'Operation not implemented',
    'Wallet said no',
  ],
  [
    SignerErrorCode.UNEXPECTED_BEHAVIOUR,
    'UNEXPECTED',
    'Unexpected error',
    'Wallet said no',
  ],
]

describe('tryRunAndRejectWithWalletPortError', () => {
  test('answers what the call answers', async () => {
    await expect(
      tryRunAndRejectWithWalletPortError(async () => 'answer'),
    ).resolves.toBe('answer')
  })

  test('a WalletPortError rejects as it is', async () => {
    const error = new WalletPortError('SIGN_TX_ERROR', 'Wallet said no')

    await expect(rejectionOf(error)).resolves.toBe(error)
  })

  test('a WalletPortError from another copy of the package rejects as it is', async () => {
    vi.resetModules()
    const otherCopy = await import('@rango-dev/sdk-wallet-port-error')
    const error = new otherCopy.WalletPortError(
      'SIGN_TX_ERROR',
      'Wallet said no',
    )
    expect(error).not.toBeInstanceOf(WalletPortError)

    await expect(rejectionOf(error)).resolves.toBe(error)
  })

  test('hub3’s user-rejected error rejects as a WalletPortError 4001 with the user-rejected message as the metadata’s detail, and the original as the cause', async () => {
    const error = new Hub3Error(
      'PROVIDER_USER_REJECTED_REQUEST',
      'The wallet said no.',
    )

    const rejection = await rejectionOf(error)

    expectWalletPortError(rejection, {
      type: 4001,
      message: USER_REJECTED_MESSAGE,
      metadata: { detail: USER_REJECTED_MESSAGE },
      cause: error,
    })
  })

  test.each(rejectionLookalikes)(
    '%s rejects as a WalletPortError 4001 with the user-rejected message as the metadata’s detail, and the original as the cause',
    async (_, error) => {
      const rejection = await rejectionOf(error)

      expectWalletPortError(rejection, {
        type: 4001,
        message: USER_REJECTED_MESSAGE,
        metadata: { detail: USER_REJECTED_MESSAGE },
      })
      expect(rejection).toHaveProperty('cause', error)
    },
  )

  test.each(unexpectedErrors)(
    '%s rejects as a WalletPortError UNEXPECTED with its message as the metadata’s detail, and the original as the cause',
    async (_, error, detail) => {
      const rejection = await rejectionOf(error)

      expectWalletPortError(rejection, {
        type: 'UNEXPECTED',
        message: 'Unexpected error',
        metadata: { detail },
      })
      expect(rejection).toHaveProperty('cause', error)
    },
  )

  test.each(unexpectedNonErrors)(
    '%s rejects as a WalletPortError UNEXPECTED with no metadata, and the original as the cause',
    async (_, error) => {
      const rejection = await rejectionOf(error)

      expectWalletPortError(rejection, {
        type: 'UNEXPECTED',
        message: 'Unexpected error',
      })
      expect(rejection).not.toHaveProperty('metadata')
      expect(rejection).toHaveProperty('cause', error)
    },
  )

  test.each(signerErrorCodes)(
    'a SignerError %s rejects as a WalletPortError %s with its message, its detail as the metadata’s detail, and itself as the cause',
    async (code, type, message, detail) => {
      const error = signerError(code)

      const rejection = await rejectionOf(error)

      expectWalletPortError(rejection, {
        type,
        message,
        metadata: { detail },
      })
      expect(rejection).toHaveProperty('cause', error)
    },
  )

  test('a SignerError with no detail rejects with its own message and no metadata or cause', async () => {
    const error = new SignerError(SignerErrorCode.SEND_TX_ERROR)

    const rejection = await rejectionOf(error)

    expectWalletPortError(rejection, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
    })
    expect(rejection).not.toHaveProperty('metadata')
    expect(rejection).not.toHaveProperty('cause')
  })

  test('a SignerError whose detail cannot be read rejects with its own message and no metadata or cause', async () => {
    const error = signerError(SignerErrorCode.SIGN_TX_ERROR, BigInt(1))

    const rejection = await rejectionOf(error)

    expectWalletPortError(rejection, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
    })
    expect(rejection).not.toHaveProperty('metadata')
    expect(rejection).not.toHaveProperty('cause')
  })

  test('a SignerError from another copy of rango-types, known only by its `_isSignerError` property, is translated by its code', async () => {
    const error = Object.assign(new Error('Error sending the transaction'), {
      _isSignerError: true,
      code: 'SEND_TX_ERROR',
    })

    const rejection = await rejectionOf(error)

    expectWalletPortError(rejection, {
      type: 'SEND_TX_ERROR',
      message: 'Error sending the transaction',
    })
    expect(rejection).not.toHaveProperty('metadata')
    expect(rejection).not.toHaveProperty('cause')
  })
})

describe('convertSignerErrorToWalletPortError', () => {
  test.each(signerErrorCodes)(
    'turns a SignerError %s into a WalletPortError %s with its message, its detail as the metadata’s detail, and itself as the cause',
    (code, type, message, detail) => {
      const error = signerError(code)

      const converted = convertSignerErrorToWalletPortError(error)

      expectWalletPortError(converted, {
        type,
        message,
        metadata: { detail },
        cause: error,
      })
    },
  )

  test('turns a SignerError with no detail into a WalletPortError with its own message and no metadata or cause', () => {
    const converted = convertSignerErrorToWalletPortError(
      new SignerError(SignerErrorCode.SIGN_TX_ERROR),
    )

    expectWalletPortError(converted, {
      type: 'SIGN_TX_ERROR',
      message: 'Error signing the transaction',
    })
    expect(converted).not.toHaveProperty('metadata')
    expect(converted).not.toHaveProperty('cause')
  })
})
