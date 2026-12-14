import type { PersistedExecution } from '@rango-dev/sdk'

import { Status } from '@rango-dev/queue-manager-core'
import * as FakeIndexedDB from 'fake-indexeddb'
import { RoutingResultType } from 'rango-types'
import { vi } from 'vitest'

export const DATABASE_NAME = 'rango-sdk-persistor'

// A fresh fake IndexedDB, with the IDB* globals idb checks.
export function stubIndexedDB(): IDBFactory {
  const factory = new FakeIndexedDB.IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  for (const [name, value] of Object.entries(FakeIndexedDB)) {
    if (name.startsWith('IDB')) {
      vi.stubGlobal(name, value)
    }
  }
  return factory
}

// A request's result, or its error.
export async function waitForRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// The factory's database names.
export async function listDatabaseNames(
  factory: IDBFactory,
): Promise<(string | undefined)[]> {
  const databases = await factory.databases()
  return databases.map(({ name }) => name).sort()
}

// An ended one-step EVM Persisted execution.
export function buildExecution(
  id: string,
  overrides: Partial<PersistedExecution> = {},
): PersistedExecution {
  return {
    id,
    createdAt: 1_700_000_000_000,
    name: 'sdk-swap',
    status: Status.SUCCESS,
    state: { status: Status.SUCCESS, activeTaskIndex: 0, tasks: {} },
    tasks: [],
    storage: {
      data: {
        requestId: id,
        requestAmount: '1',
        from: { blockchain: 'ETH', symbol: 'ETH', address: null },
        to: { blockchain: 'ETH', symbol: 'USDC', address: '0xusdc' },
        result: {
          outputAmount: '3000',
          resultType: RoutingResultType.OK,
          swaps: [],
        },
        validationStatus: [],
        missingBlockchains: [],
        walletNotSupportingFromBlockchain: false,
        selectedWallets: {
          ETH: { address: '0xaccount', walletId: 'metamask' },
        },
      },
      options: {
        transactionOptions: {
          slippage: '1.5',
          validations: { balance: true, fee: true },
        },
        swapMode: 'swap',
      },
      transactions: {},
      finishedSwapSteps: 1,
      failure: null,
      finishedAt: 1_700_000_060_000,
    },
    ...overrides,
  }
}

const SETTLE_ROUNDS = 5

// Lets fake-indexeddb run its queued work.
export async function settle(): Promise<void> {
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

// Records unhandled rejections; the returned stop answers them.
export function recordUnhandledRejections(): () => unknown[] {
  const reasons: unknown[] = []
  const record = (reason: unknown): void => {
    reasons.push(reason)
  }
  process.on('unhandledRejection', record)
  return () => {
    process.off('unhandledRejection', record)
    return reasons
  }
}
