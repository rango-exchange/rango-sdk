import type { Emit, SdkContext, StoredQueue } from './queue/mod.js'
import type {
  BlockReason,
  ExecutionConfig,
  ExecutionEngine,
  ExecutionPersistor,
  HistoryItem,
} from './types.js'
import type { Cache } from '../../cache/mod.js'
import type { CacheSchema, LegacyClient } from '../../types.js'
import type { Manager } from '@rango-dev/queue-manager-core'

import { loadBlockchains } from '../quote/mod.js'

import { createEvmTurn, queueDefinition } from './queue/mod.js'

export async function createExecutionEngine(
  config: ExecutionConfig,
  httpClient: LegacyClient,
  cache: Cache<CacheSchema>,
): Promise<ExecutionEngine> {
  // A dynamic import, so apps that never execute don't bundle core.
  const { Manager } = await import('@rango-dev/queue-manager-core')
  const { getWallet, emitter, pauseOnStart, persistor } = config
  let resolveFirstLoad = (): void => undefined
  const firstLoadDone = new Promise<void>((resolve) => {
    resolveFirstLoad = resolve
  })
  // Core runs a queue's next task even while paused, so every task checks this first.
  let isClientPaused = pauseOnStart === true

  /*
   * Read from the Manager on every call, since every status change and every paused load replaces core's queue object.
   * The clones keep a change to the item from reaching the stored record and block reason.
   */
  const view = (requestId: string): HistoryItem | undefined => {
    const queue: StoredQueue | undefined = manager.get(requestId)
    if (queue === undefined) {
      return undefined
    }
    const { status, list } = queue
    // Typed with `undefined`, since an array index and an index signature return a value for any key.
    const activeTask: { id: string } | undefined =
      list.tasks[list.state.activeTaskIndex]
    const activeTaskState: { blockedFor: BlockReason | null } | undefined =
      activeTask === undefined ? undefined : list.state.tasks[activeTask.id]
    return {
      _storage: structuredClone(queue.actions.getStorage()),
      _queue: {
        id: requestId,
        createdAt: queue.createdAt,
        status,
        // Read only while `BLOCKED`, since core never clears a task's block reason.
        blocked:
          status === 'BLOCKED'
            ? structuredClone(activeTaskState?.blockedFor ?? null)
            : null,
      },
    }
  }

  // An emitter error isn't caught: inside a task it fails the task, and elsewhere it reaches the caller.
  const emit: Emit = {
    routeEvent(requestId, event) {
      const historyItem = view(requestId)
      if (historyItem !== undefined) {
        emitter?.emit('routeEvent', { event, view: historyItem })
      }
    },
    stepEvent(requestId, step, transactionId, event) {
      const historyItem = view(requestId)
      if (historyItem !== undefined) {
        emitter?.emit('stepEvent', {
          event,
          step,
          transactionId,
          view: historyItem,
        })
      }
    },
    changed(requestId) {
      const historyItem = view(requestId)
      if (historyItem !== undefined) {
        emitter?.emit('changed', historyItem)
      }
    },
    loaded() {
      emitter?.emit('loaded', undefined)
    },
  }

  const context: SdkContext = {
    httpClient,
    getWallet,
    loadBlockchainsMeta: async () => loadBlockchains(httpClient, cache),
    emit,
    isPaused: () => isClientPaused,
    runController: new AbortController(),
    evmTurn: createEvmTurn(),
    view,
    getQueueStatus: (requestId) => {
      const queue: StoredQueue | undefined = manager.get(requestId)
      return queue?.status
    },
  }

  /*
   * Core keeps this very object and reads its `current` at the start of each run, for that run's tasks. `pause()`
   * swaps the controller here.
   */
  const managerContext: { current: SdkContext } = { current: context }

  const guardedPersistor: ExecutionPersistor = {
    add: async (data) => persistor.add(data),
    update: async (id, data) => {
      const update = async (): Promise<void> => persistor.update(id, data)
      await update().catch(() => undefined)
    },
    delete: async (id) => persistor.delete(id),
    getAll: async () => persistor.getAll(),
  }

  const manager: Manager = new Manager({
    queuesDefs: [queueDefinition],
    isPaused: isClientPaused,
    context: managerContext,
    events: {
      onStorageUpdate: (requestId) => {
        emit.changed(requestId)
      },
      onUpdateQueue: (requestId) => {
        emit.changed(requestId)
      },
      // After each load, also a paused tab's, in place of a `changed` per ID: the host reads `history` again.
      onPersistedDataLoaded: () => {
        resolveFirstLoad()
        emit.loaded()
      },
    },
    persistor: guardedPersistor,
  })

  // The flag is set first: `pause()` syncs on `window.setInterval`, which throws where there is no `window`.
  const pause = (): void => {
    isClientPaused = true
    managerContext.current.runController.abort()
    context.evmTurn.releaseAll()
    managerContext.current = {
      ...managerContext.current,
      runController: new AbortController(),
    }
    manager.pause()
  }

  // The flag is cleared first: `run()` reloads storage and resumes every `RUNNING` Execution.
  const resume = (): void => {
    isClientPaused = false
    manager.run()
  }

  // `firstLoadDone` resolves after the first load, also after a load error, and never rejects.
  await firstLoadDone
  return { manager, context, pause, resume }
}
