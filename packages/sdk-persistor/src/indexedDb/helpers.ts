import type {
  ExecutionsDatabase,
  ExecutionsDatabaseSchema,
  ExecutionsUpgradeTransaction,
} from './types.js'
import type { PersistedExecution } from '@rango-dev/sdk'

import { openDB, unwrap } from 'idb'

import {
  DATABASE_NAME,
  DATABASE_VERSION,
  LOG_PREFIX,
  STORE_NAME,
} from './constants.js'

export async function getOrCreateDatabase(
  getInitialData: (() => Promise<PersistedExecution[]>) | undefined,
  onClose: () => void,
): Promise<ExecutionsDatabase> {
  if (getInitialData === undefined) {
    return openOrCreateDatabase([], onClose)
  }
  const existingDatabase = await getExistingDatabase(onClose)
  if (existingDatabase !== null) {
    return existingDatabase
  }
  const initialData = await getInitialData()
  if (initialData.length === 0) {
    return openOrCreateDatabase([], onClose)
  }
  let hasSeedStarted = false
  try {
    return await openOrCreateDatabase(initialData, onClose, () => {
      hasSeedStarted = true
    })
  } catch (error) {
    if (!hasSeedStarted) {
      throw error
    }
    console.warn(
      `${LOG_PREFIX} seeding the initial data failed, so '${DATABASE_NAME}' is created empty.`,
      error,
    )
    return openOrCreateDatabase([], onClose)
  }
}

async function getExistingDatabase(
  onClose: () => void,
): Promise<ExecutionsDatabase | null> {
  let upgradedFromVersion: number | undefined
  try {
    return await openDatabase((_upgradingDatabase, oldVersion, transaction) => {
      upgradedFromVersion = oldVersion
      transaction.abort()
    }, onClose)
  } catch (error) {
    if (upgradedFromVersion === 0) {
      return null
    }
    if (upgradedFromVersion !== undefined) {
      throw new Error(
        `${LOG_PREFIX} '${DATABASE_NAME}' is at version ${upgradedFromVersion}, which this persistor can't upgrade.`,
        { cause: error },
      )
    }
    throw error
  }
}

async function openOrCreateDatabase(
  initialData: PersistedExecution[],
  onClose: () => void,
  onSeedStart: () => void = () => undefined,
): Promise<ExecutionsDatabase> {
  return openDatabase((upgradingDatabase, _oldVersion, transaction) => {
    onSeedStart()
    upgradingDatabase.createObjectStore(STORE_NAME, { keyPath: 'id' })
    storeInitialData(transaction, initialData)
  }, onClose)
}

async function openDatabase(
  onCreate: (
    upgradingDatabase: ExecutionsDatabase,
    oldVersion: number,
    transaction: ExecutionsUpgradeTransaction,
  ) => void,
  onClose: () => void,
): Promise<ExecutionsDatabase> {
  const database: ExecutionsDatabase = await openDB<ExecutionsDatabaseSchema>(
    DATABASE_NAME,
    DATABASE_VERSION,
    {
      upgrade(upgradingDatabase, oldVersion, _newVersion, transaction): void {
        // An aborted upgrade rejects `done`, and the open rejects too.
        transaction.done.catch(() => undefined)
        onCreate(upgradingDatabase, oldVersion, transaction)
      },
      // Called only once the open resolved. Closing lets another tab open a newer version instead of being blocked.
      blocking(): void {
        database.close()
        onClose()
      },
      terminated: onClose,
    },
  )
  return database
}

// A failed put is kept from aborting the upgrade.
function storeInitialData(
  transaction: ExecutionsUpgradeTransaction,
  initialData: PersistedExecution[],
): void {
  const store = unwrap(transaction.objectStore(STORE_NAME))
  for (const execution of initialData) {
    try {
      const putRequest = store.put(execution)
      putRequest.onerror = (event): void => {
        event.preventDefault()
        event.stopPropagation()
      }
    } catch {
      // Skipped.
    }
  }
}
