import type * as Constants from './constants.js'
import type { PersistedExecution } from '@rango-dev/sdk'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  DATABASE_NAME,
  recordUnhandledRejections,
  settle,
  stubIndexedDB,
  waitForRequest,
} from '../../tests/support.js'

import { buildIndexedDBPersistor } from './mod.js'

vi.mock('./constants.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Constants>()),
  DATABASE_VERSION: 2,
}))

const getInitialData = vi.fn(async (): Promise<PersistedExecution[]> => [])

let factory: IDBFactory
let stopRecordingUnhandledRejections: () => unknown[]

beforeEach(async () => {
  factory = stubIndexedDB()
  getInitialData.mockClear()
  stopRecordingUnhandledRejections = recordUnhandledRejections()
  const createRequest = factory.open(DATABASE_NAME, 1)
  createRequest.onupgradeneeded = () => {
    createRequest.result.createObjectStore('executions', { keyPath: 'id' })
  }
  const olderVersionDatabase = await waitForRequest(createRequest)
  olderVersionDatabase.close()
})

afterEach(async () => {
  await settle()
  expect(stopRecordingUnhandledRejections()).toEqual([])
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('an existing database at an older version', () => {
  test('is rejected with its version, not upgraded, with getInitialData', async () => {
    const persistor = buildIndexedDBPersistor({ getInitialData })

    await expect(persistor.getAll()).rejects.toThrow('is at version 1')
    const databases = await factory.databases()

    expect(databases).toEqual([{ name: DATABASE_NAME, version: 1 }])
    expect(getInitialData).not.toHaveBeenCalled()
  })

  test('is rejected, not upgraded, without getInitialData', async () => {
    const persistor = buildIndexedDBPersistor()

    await expect(persistor.getAll()).rejects.toThrow()
    const databases = await factory.databases()

    expect(databases).toEqual([{ name: DATABASE_NAME, version: 1 }])
  })
})
