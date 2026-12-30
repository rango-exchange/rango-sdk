import type { PersistedExecution } from '@rango-dev/sdk'

/**
 * The options every `build*Persistor` takes.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-persistor/README.md#persistoroptions
 */
export type PersistorOptions = {
  /**
   * Answers the Persisted executions a new Persistor starts with.
   *
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-persistor/README.md#persistoroptions
   */
  getInitialData?: () => Promise<PersistedExecution[]>
}
