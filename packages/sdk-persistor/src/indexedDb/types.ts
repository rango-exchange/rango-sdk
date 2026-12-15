import type { PersistedExecution } from '@rango-dev/sdk'
import type { IDBPDatabase, IDBPTransaction } from 'idb'

export type ExecutionsDatabaseSchema = {
  executions: { key: string; value: PersistedExecution }
}
export type ExecutionsDatabase = IDBPDatabase<ExecutionsDatabaseSchema>
export type ExecutionsUpgradeTransaction = IDBPTransaction<
  ExecutionsDatabaseSchema,
  'executions'[],
  'versionchange'
>
