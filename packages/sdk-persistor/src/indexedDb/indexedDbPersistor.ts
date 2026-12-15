import type { PersistorOptions } from '../types.js'
import type { ExecutionsDatabase } from './types.js'
import type { ExecutionPersistor, PersistedExecution } from '@rango-dev/sdk'

import { LOG_PREFIX, STORE_NAME } from './constants.js'
import { getOrCreateDatabase } from './helpers.js'

/**
 * Builds an `ExecutionPersistor` that keeps the Executions in IndexedDB, opened on its first call, and seeds
 * `'rango-sdk-persistor'` from `getInitialData` once, when it is created.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-persistor/README.md#buildindexeddbpersistoroptions
 */
export function buildIndexedDBPersistor(
  options: PersistorOptions = {},
): ExecutionPersistor {
  let databasePromise: Promise<ExecutionsDatabase> | undefined

  async function getDatabase(): Promise<ExecutionsDatabase> {
    if (databasePromise !== undefined) {
      return databasePromise
    }
    databasePromise = getOrCreateDatabase(options.getInitialData, () => {
      databasePromise = undefined
    }).catch((error: unknown) => {
      databasePromise = undefined
      throw error
    })
    return databasePromise
  }

  return {
    async add(id: string, data: PersistedExecution): Promise<void> {
      const database = await getDatabase()
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const addUnlessStored = async (): Promise<void> => {
        if ((await transaction.store.getKey(id)) === undefined) {
          await transaction.store.add(data)
        }
      }
      await Promise.all([addUnlessStored(), transaction.done])
    },

    // Never rejects, as the SDK doesn't await it: a failure is logged instead.
    async update(id: string, data: Partial<PersistedExecution>): Promise<void> {
      const mergeIntoStoredExecution = async (): Promise<void> => {
        const database = await getDatabase()
        const transaction = database.transaction(STORE_NAME, 'readwrite')
        const mergeUnlessMissing = async (): Promise<void> => {
          const storedExecution = await transaction.store.get(id)
          if (storedExecution !== undefined) {
            await transaction.store.put({ ...storedExecution, ...data })
          }
        }
        await Promise.all([mergeUnlessMissing(), transaction.done])
      }
      await mergeIntoStoredExecution().catch((error: unknown) => {
        console.error(
          `${LOG_PREFIX} updating the Execution '${id}' failed.`,
          error,
        )
      })
    },

    async delete(id: string): Promise<void> {
      const database = await getDatabase()
      await database.delete(STORE_NAME, id)
    },

    async getAll(): Promise<PersistedExecution[]> {
      const database = await getDatabase()
      return database.getAll(STORE_NAME)
    },
  }
}
