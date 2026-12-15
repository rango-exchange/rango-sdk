import type { PersistedExecution } from '@rango-dev/sdk'
import type { Mock } from 'vitest'

import { Status } from '@rango-dev/queue-manager-core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  buildExecution,
  DATABASE_NAME,
  listDatabaseNames,
  recordUnhandledRejections,
  settle,
  stubIndexedDB,
} from '../../tests/support.js'

import { buildIndexedDBPersistor } from './mod.js'

const SUCCEEDED_EXECUTION = buildExecution('request-1')
const FAILED_EXECUTION = buildExecution('request-2', { status: Status.FAILED })
const CANCELED_EXECUTION = buildExecution('request-3', {
  status: Status.CANCELED,
})
const INITIAL_EXECUTIONS = [
  SUCCEEDED_EXECUTION,
  FAILED_EXECUTION,
  CANCELED_EXECUTION,
]
const SDK_EXECUTION = buildExecution('request-4', {
  createdAt: 1_700_000_100_000,
})
const SEED_FAILED_WARNING = expect.stringContaining(
  'seeding the initial data failed',
)

let factory: IDBFactory
let stopRecordingUnhandledRejections: () => unknown[]

beforeEach(() => {
  factory = stubIndexedDB()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  stopRecordingUnhandledRejections = recordUnhandledRejections()
})

afterEach(async () => {
  await settle()
  expect(stopRecordingUnhandledRejections()).toEqual([])
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// A getInitialData answering these executions.
function buildGetInitialData(
  executions: PersistedExecution[] = INITIAL_EXECUTIONS,
): Mock<() => Promise<PersistedExecution[]>> {
  return vi.fn(async (): Promise<PersistedExecution[]> => executions)
}

// Fails every seed put, as a full disk does.
function abortEverySeedPut(): void {
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
  ) {
    this.transaction.abort()
    throw new DOMException('The disk is full.', 'QuotaExceededError')
  })
}

describe('seeding a new database', () => {
  test('a new database holds every initial Persisted execution, and a deleted one stays deleted', async () => {
    const getInitialData = buildGetInitialData()
    const firstPersistor = buildIndexedDBPersistor({ getInitialData })

    const executions = await firstPersistor.getAll()
    await firstPersistor.delete(SUCCEEDED_EXECUTION.id)
    const executionsAfterDelete = await buildIndexedDBPersistor({
      getInitialData,
    }).getAll()

    expect(executions).toEqual(INITIAL_EXECUTIONS)
    expect(executionsAfterDelete).toEqual(INITIAL_EXECUTIONS.slice(1))
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('two persistors opening at once seed the database once', async () => {
    const getInitialData = buildGetInitialData()
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')

    const [firstExecutions, secondExecutions] = await Promise.all([
      buildIndexedDBPersistor({ getInitialData }).getAll(),
      buildIndexedDBPersistor({ getInitialData }).getAll(),
    ])

    expect(put).toHaveBeenCalledTimes(INITIAL_EXECUTIONS.length)
    expect(firstExecutions).toEqual(INITIAL_EXECUTIONS)
    expect(secondExecutions).toEqual(INITIAL_EXECUTIONS)
  })

  test('a later load opens the database once and never calls getInitialData', async () => {
    await buildIndexedDBPersistor({
      getInitialData: buildGetInitialData(),
    }).getAll()
    const getInitialData = buildGetInitialData()
    const open = vi.spyOn(factory, 'open')

    const executions = await buildIndexedDBPersistor({
      getInitialData,
    }).getAll()

    expect(open.mock.calls).toEqual([[DATABASE_NAME, 1]])
    expect(getInitialData).not.toHaveBeenCalled()
    expect(executions).toEqual(INITIAL_EXECUTIONS)
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('a first load probes, calls getInitialData, then creates the database', async () => {
    const calls: string[] = []
    const open = factory.open.bind(factory)
    vi.spyOn(factory, 'open').mockImplementation((name, version) => {
      calls.push(`open ${name}`)
      return open(name, version)
    })
    const getInitialData = vi.fn(async (): Promise<PersistedExecution[]> => {
      calls.push('getInitialData')
      return INITIAL_EXECUTIONS
    })

    await buildIndexedDBPersistor({ getInitialData }).getAll()

    expect(calls).toEqual([
      `open ${DATABASE_NAME}`,
      'getInitialData',
      `open ${DATABASE_NAME}`,
    ])
  })

  test('with no getInitialData, the database is created empty without a probe', async () => {
    const open = vi.spyOn(factory, 'open')

    const executions = await buildIndexedDBPersistor().getAll()

    expect(executions).toEqual([])
    expect(open.mock.calls).toEqual([[DATABASE_NAME, 1]])
    expect(await listDatabaseNames(factory)).toEqual([DATABASE_NAME])
  })
})

describe('a seed that fails', () => {
  test('a rejecting getInitialData rejects the load, and the next load calls it again', async () => {
    const getInitialData = buildGetInitialData()
    getInitialData.mockRejectedValueOnce(new Error('The read failed.'))
    const persistor = buildIndexedDBPersistor({ getInitialData })

    await expect(persistor.getAll()).rejects.toThrow('The read failed.')
    const databaseNamesAfterFailure = await listDatabaseNames(factory)
    const executions = await persistor.getAll()

    expect(databaseNamesAfterFailure).toEqual([])
    expect(getInitialData).toHaveBeenCalledTimes(2)
    expect(executions).toEqual(INITIAL_EXECUTIONS)
  })

  test('one Persisted execution that fails to put does not stop the others', async () => {
    const putThrowingExecution = buildExecution('request-5')
    const putFailingExecution = buildExecution('request-6')
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value: { id: string },
      key?: IDBValidKey,
    ) {
      if (value.id === putThrowingExecution.id) {
        throw new DOMException('The value cannot be cloned.', 'DataCloneError')
      }
      // A key the store already holds fails `add` asynchronously, with a ConstraintError.
      if (value.id === putFailingExecution.id) {
        return this.add({ ...value, id: SUCCEEDED_EXECUTION.id })
      }
      return put.call(this, value, key)
    })

    const executions = await buildIndexedDBPersistor({
      getInitialData: buildGetInitialData([
        SUCCEEDED_EXECUTION,
        putThrowingExecution,
        putFailingExecution,
        CANCELED_EXECUTION,
      ]),
    }).getAll()

    expect(executions).toEqual([SUCCEEDED_EXECUTION, CANCELED_EXECUTION])
    expect(console.warn).not.toHaveBeenCalled()
  })

  test('a seed that throws rolls back, and the next load seeds the database', async () => {
    const createObjectStore = IDBDatabase.prototype.createObjectStore
    vi.spyOn(IDBDatabase.prototype, 'createObjectStore')
      .mockImplementationOnce(() => {
        throw new Error('The seed failed.')
      })
      .mockImplementationOnce(() => {
        throw new Error('The seed failed again.')
      })
      .mockImplementation(function (
        this: IDBDatabase,
        name: string,
        options?: IDBObjectStoreParameters,
      ) {
        return createObjectStore.call(this, name, options)
      })
    const persistor = buildIndexedDBPersistor({
      getInitialData: buildGetInitialData(),
    })

    await expect(persistor.getAll()).rejects.toMatchObject({
      name: 'AbortError',
    })
    const databaseNamesAfterFailure = await listDatabaseNames(factory)
    const executions = await persistor.getAll()

    expect(databaseNamesAfterFailure).toEqual([])
    expect(executions).toEqual(INITIAL_EXECUTIONS)
  })

  test('a seed that keeps failing opens an empty database, with a warning', async () => {
    abortEverySeedPut()
    const persistor = buildIndexedDBPersistor({
      getInitialData: buildGetInitialData(),
    })

    const executions = await persistor.getAll()
    await persistor.add(SDK_EXECUTION.id, SDK_EXECUTION)

    expect(executions).toEqual([])
    expect(await persistor.getAll()).toEqual([SDK_EXECUTION])
    expect(await listDatabaseNames(factory)).toEqual([DATABASE_NAME])
    expect(vi.mocked(console.warn).mock.calls).toEqual([
      [SEED_FAILED_WARNING, expect.objectContaining({ name: 'AbortError' })],
    ])
  })
})
