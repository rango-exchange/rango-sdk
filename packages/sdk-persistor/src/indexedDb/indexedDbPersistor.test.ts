import { Status } from '@rango-dev/queue-manager-core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  buildExecution,
  DATABASE_NAME,
  recordUnhandledRejections,
  settle,
  stubIndexedDB,
  waitForRequest,
} from '../../tests/support.js'

import { buildIndexedDBPersistor } from './mod.js'

const FIRST_EXECUTION = buildExecution('request-1')
const SECOND_EXECUTION = buildExecution('request-2')
const OTHER_EXECUTION_WITH_FIRST_ID = buildExecution('request-1', {
  status: Status.CANCELED,
})
const UPDATE_FAILED_ERROR = `Rango SDK persistor: updating the Execution '${FIRST_EXECUTION.id}' failed.`

let factory: IDBFactory

beforeEach(() => {
  factory = stubIndexedDB()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the persistor contract', () => {
  test('add stores an Execution, and getAll answers every one', async () => {
    const persistor = buildIndexedDBPersistor()

    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)
    await persistor.add(SECOND_EXECUTION.id, SECOND_EXECUTION)

    expect(await persistor.getAll()).toEqual([
      FIRST_EXECUTION,
      SECOND_EXECUTION,
    ])
  })

  test('add skips an ID it already holds', async () => {
    const persistor = buildIndexedDBPersistor()
    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)

    await persistor.add(FIRST_EXECUTION.id, OTHER_EXECUTION_WITH_FIRST_ID)

    expect(await persistor.getAll()).toEqual([FIRST_EXECUTION])
  })

  test('update merges into the stored Execution', async () => {
    const persistor = buildIndexedDBPersistor()
    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)

    await persistor.update(FIRST_EXECUTION.id, { status: Status.FAILED })

    expect(await persistor.getAll()).toEqual([
      { ...FIRST_EXECUTION, status: Status.FAILED },
    ])
  })

  test('update skips a missing Execution', async () => {
    const persistor = buildIndexedDBPersistor()

    await persistor.update(FIRST_EXECUTION.id, { status: Status.FAILED })

    expect(await persistor.getAll()).toEqual([])
  })

  test('delete removes the Execution and skips a missing one', async () => {
    const persistor = buildIndexedDBPersistor()
    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)
    await persistor.add(SECOND_EXECUTION.id, SECOND_EXECUTION)

    await persistor.delete(FIRST_EXECUTION.id)
    await persistor.delete('missing-request')

    expect(await persistor.getAll()).toEqual([SECOND_EXECUTION])
  })

  test('the Executions survive a new persistor on the same database', async () => {
    await buildIndexedDBPersistor().add(FIRST_EXECUTION.id, FIRST_EXECUTION)

    const persistor = buildIndexedDBPersistor()

    expect(await persistor.getAll()).toEqual([FIRST_EXECUTION])
  })

  test('update resolves and logs an error when the database fails to open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const openError = new Error('The database failed to open.')
    vi.spyOn(factory, 'open').mockImplementation(() => {
      throw openError
    })
    const persistor = buildIndexedDBPersistor()

    await expect(
      persistor.update(FIRST_EXECUTION.id, { status: Status.FAILED }),
    ).resolves.toBeUndefined()
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [UPDATE_FAILED_ERROR, openError],
    ])
  })

  test('update resolves and logs an error when its write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const persistor = buildIndexedDBPersistor()
    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)
    const stopRecordingUnhandledRejections = recordUnhandledRejections()
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('The write failed.')
    })

    await expect(
      persistor.update(FIRST_EXECUTION.id, { status: Status.FAILED }),
    ).resolves.toBeUndefined()
    await settle()
    const unhandledRejections = stopRecordingUnhandledRejections()

    expect(unhandledRejections).toEqual([])
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [UPDATE_FAILED_ERROR, expect.any(Error)],
    ])
  })
})

describe('opening the database', () => {
  test('building with no indexedDB does not throw', () => {
    vi.stubGlobal('indexedDB', undefined)

    expect(() => buildIndexedDBPersistor()).not.toThrow()
  })

  test.each([[{}], [{ getInitialData: async () => [] }]])(
    'the call after a failed open opens the database again, with %o',
    async (options) => {
      vi.spyOn(factory, 'open').mockImplementationOnce(() => {
        throw new Error('The database failed to open.')
      })
      const persistor = buildIndexedDBPersistor(options)
      await expect(persistor.getAll()).rejects.toThrow(
        'The database failed to open.',
      )

      await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)

      expect(await persistor.getAll()).toEqual([FIRST_EXECUTION])
    },
  )

  test('a newer version opened in another tab is not blocked', async () => {
    const persistor = buildIndexedDBPersistor()
    await persistor.add(FIRST_EXECUTION.id, FIRST_EXECUTION)
    const newerVersionRequest = factory.open(DATABASE_NAME, 2)
    const onBlocked = vi.fn()
    newerVersionRequest.onblocked = onBlocked

    const newerVersionDatabase = await waitForRequest(newerVersionRequest)

    expect(onBlocked).not.toHaveBeenCalled()
    expect(newerVersionDatabase.version).toBe(2)
    newerVersionDatabase.close()
  })
})
