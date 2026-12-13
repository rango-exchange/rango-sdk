import type {
  AnyWalletPortError,
  WalletPortErrorDetailMetadata,
  WalletPortErrorType,
} from './mod.js'

import { describe, expect, expectTypeOf, test, vi } from 'vitest'

import * as mod from './mod.js'
import { WalletPortError, WalletPortErrorTypes } from './mod.js'

// EIP-3326's unrecognized chain, which neither EIP-1193 nor EIP-1474 has.
const UNRECOGNIZED_CHAIN_CODE = 4902
const EIP1193_CODES = {
  USER_REJECTED_REQUEST: 4001,
  UNAUTHORIZED: 4100,
  UNSUPPORTED_METHOD: 4200,
  DISCONNECTED: 4900,
  CHAIN_DISCONNECTED: 4901,
} as const
const EIP1474_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  INVALID_INPUT: -32000,
  RESOURCE_NOT_FOUND: -32001,
  RESOURCE_UNAVAILABLE: -32002,
  TRANSACTION_REJECTED: -32003,
  METHOD_NOT_SUPPORTED: -32004,
  LIMIT_EXCEEDED: -32005,
  JSON_RPC_VERSION_NOT_SUPPORTED: -32006,
} as const
const CUSTOM_CODES = {
  SIGN_TX_ERROR: 'SIGN_TX_ERROR',
  SEND_TX_ERROR: 'SEND_TX_ERROR',
  TX_FAILED_IN_BLOCKCHAIN: 'TX_FAILED_IN_BLOCKCHAIN',
  UNEXPECTED: 'UNEXPECTED',
} as const

describe('WalletPortError', () => {
  test('is an Error named WalletPortError, with its type and message and no metadata or cause', () => {
    const error = new WalletPortError(
      WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
      'The user rejected the request',
    )

    expect(error).toBeInstanceOf(WalletPortError)
    expect(error).toBeInstanceOf(Error)
    expect(error).toMatchObject({
      name: 'WalletPortError',
      type: 4001,
      message: 'The user rejected the request',
    })
    expect(error).not.toHaveProperty('metadata')
    expect(error).not.toHaveProperty('cause')
  })

  test('keeps the given type and cause when the message and cause both look like a user rejection', () => {
    const cause = { code: 4001, message: 'User rejected the request.' }

    const error = new WalletPortError(
      WalletPortErrorTypes.EIP1474.METHOD_NOT_SUPPORTED,
      'User rejected the request.',
      { cause },
    )

    expect(error).toMatchObject({
      type: -32004,
      message: 'User rejected the request.',
      cause,
    })
    expect(error).not.toHaveProperty('metadata')
  })

  test.each([
    'SIGN_TX_ERROR',
    'SEND_TX_ERROR',
    'TX_FAILED_IN_BLOCKCHAIN',
    'UNEXPECTED',
  ] as const)('builds %s without options', (type) => {
    const error = new WalletPortError(type, 'The wallet failed')

    expect(error).toMatchObject({ name: 'WalletPortError', type })
    expect(error).not.toHaveProperty('metadata')
  })

  test('has exactly the 17 EIP codes, as numbers, and the 4 string types', () => {
    expectTypeOf<WalletPortErrorType>().toEqualTypeOf<
      | (typeof EIP1193_CODES)[keyof typeof EIP1193_CODES]
      | (typeof EIP1474_CODES)[keyof typeof EIP1474_CODES]
      | 'SIGN_TX_ERROR'
      | 'SEND_TX_ERROR'
      | 'TX_FAILED_IN_BLOCKCHAIN'
      | 'UNEXPECTED'
    >()
  })

  test('rejects unsupported types and metadata other than a detail', () => {
    // @ts-expect-error 4902 is in neither EIP.
    void new WalletPortError(UNRECOGNIZED_CHAIN_CODE, 'Unrecognized chain')
    // @ts-expect-error Numeric types are numbers, not strings.
    void new WalletPortError('-32700', 'Parse error')
    // @ts-expect-error Use 4001.
    void new WalletPortError('REJECTED_BY_USER', 'Rejected')
    // @ts-expect-error Use 4200.
    void new WalletPortError('OPERATION_UNSUPPORTED', 'Unsupported')
    // @ts-expect-error Use -32004.
    void new WalletPortError('NOT_IMPLEMENTED', 'Not implemented')
    // @ts-expect-error Use 'UNEXPECTED'.
    void new WalletPortError('UNEXPECTED_BEHAVIOUR', 'Unexpected')

    void new WalletPortError(
      WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
      'Rejected',
      {
        // @ts-expect-error 4001 takes only a detail.
        metadata: { hash: '0x5c50' },
      },
    )
    void new WalletPortError('TX_FAILED_IN_BLOCKCHAIN', 'Failed', {
      // @ts-expect-error TX_FAILED_IN_BLOCKCHAIN takes only a detail.
      metadata: { hash: '0x5c50' },
    })
  })

  test.each([
    WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
    WalletPortErrorTypes.EIP1474.INTERNAL_ERROR,
    'SIGN_TX_ERROR',
    'TX_FAILED_IN_BLOCKCHAIN',
  ] as const)('keeps a detail given as %s metadata', (type) => {
    const cause = new Error('execution reverted')

    const error = new WalletPortError(type, 'The wallet failed', {
      metadata: { detail: 'execution reverted: insufficient balance' },
      cause,
    })

    expect(error).toMatchObject({
      type,
      metadata: { detail: 'execution reverted: insufficient balance' },
      cause,
    })
  })

  test('narrows to AnyWalletPortError after instanceof WalletPortError, with an optional detail on every type', () => {
    const caught: unknown = new WalletPortError(
      'TX_FAILED_IN_BLOCKCHAIN',
      'The transaction failed on chain',
    )
    if (!(caught instanceof WalletPortError)) {
      throw caught
    }

    expectTypeOf(caught).toEqualTypeOf<AnyWalletPortError>()
    expectTypeOf(caught.metadata).toEqualTypeOf<
      WalletPortErrorDetailMetadata | undefined
    >()
    if (caught.type === WalletPortErrorTypes.CUSTOM.TX_FAILED_IN_BLOCKCHAIN) {
      expectTypeOf(caught.metadata).toEqualTypeOf<
        WalletPortErrorDetailMetadata | undefined
      >()
    }
    expect(caught).not.toHaveProperty('metadata')
  })
})

describe('WalletPortError.isWalletPortError', () => {
  test('accepts a WalletPortError, and narrows to AnyWalletPortError', () => {
    const caught: unknown = new WalletPortError(
      'SEND_TX_ERROR',
      'The wallet failed to send the transaction',
    )

    expect(WalletPortError.isWalletPortError(caught)).toBe(true)
    if (WalletPortError.isWalletPortError(caught)) {
      expectTypeOf(caught).toEqualTypeOf<AnyWalletPortError>()
    }
  })

  test('accepts a WalletPortError from another copy of the package, which instanceof rejects', async () => {
    vi.resetModules()
    const otherCopy = await import('./mod.js')
    const caught = new otherCopy.WalletPortError(
      EIP1193_CODES.USER_REJECTED_REQUEST,
      'User rejected',
    )

    expect(caught).not.toBeInstanceOf(WalletPortError)
    expect(WalletPortError.isWalletPortError(caught)).toBe(true)
    expect(
      otherCopy.WalletPortError.isWalletPortError(
        new WalletPortError(
          EIP1193_CODES.USER_REJECTED_REQUEST,
          'User rejected',
        ),
      ),
    ).toBe(true)
  })

  test.each([
    ['an Error', new Error('Wallet said no')],
    [
      'a lookalike',
      {
        name: 'WalletPortError',
        type: EIP1193_CODES.USER_REJECTED_REQUEST,
        message: 'User rejected',
      },
    ],
    [
      'a spread copy',
      {
        ...new WalletPortError(
          EIP1193_CODES.USER_REJECTED_REQUEST,
          'User rejected',
        ),
      },
    ],
    ['a string', 'WalletPortError'],
    ['null', null],
    ['undefined', undefined],
  ])('rejects %s', (_, value) => {
    expect(WalletPortError.isWalletPortError(value)).toBe(false)
  })

  test('adds no own property, so equality checks are unchanged', () => {
    const error = new WalletPortError(
      EIP1193_CODES.USER_REJECTED_REQUEST,
      'User rejected',
    )

    expect(Object.keys(error)).toEqual(['name', 'type'])
    expect(Object.getOwnPropertySymbols(error)).toEqual([])
  })
})

describe('WalletPortErrorTypes', () => {
  test('names every EIP-1193 code, EIP-1474 code and custom string type', () => {
    const expected = {
      EIP1193: EIP1193_CODES,
      EIP1474: EIP1474_CODES,
      CUSTOM: CUSTOM_CODES,
    } as const

    expect(WalletPortErrorTypes).toEqual(expected)
    expectTypeOf(WalletPortErrorTypes).toEqualTypeOf<typeof expected>()
  })

  test('has only WalletPortError types as custom strings', () => {
    expectTypeOf<
      (typeof WalletPortErrorTypes.CUSTOM)[keyof typeof WalletPortErrorTypes.CUSTOM]
    >().toExtend<WalletPortErrorType>()
  })

  test('replaces the EIP1193 and EIP1474 exports', () => {
    expect(mod).not.toHaveProperty('EIP1193')
    expect(mod).not.toHaveProperty('EIP1474')
  })
})
