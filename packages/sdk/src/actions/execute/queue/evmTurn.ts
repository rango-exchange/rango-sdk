import type { EvmTurn, SdkActions } from './types.js'

import { isCanceledOrPaused } from './executionFailure.js'

export function createEvmTurn(): EvmTurn {
  const startTurnByRequestId = new Map<string, () => void>()
  const startFirstTurn = (): void => {
    startTurnByRequestId.values().next().value?.()
  }
  return {
    isTaken: () => startTurnByRequestId.size > 0,
    take: async (requestId) =>
      new Promise((resolve) => {
        startTurnByRequestId.set(requestId, resolve)
        startFirstTurn()
      }),
    release(requestId) {
      startTurnByRequestId.get(requestId)?.()
      startTurnByRequestId.delete(requestId)
      startFirstTurn()
    },
    releaseAll() {
      startTurnByRequestId.forEach((startTurn) => startTurn())
      startTurnByRequestId.clear()
    },
  }
}

export async function runInEvmTurn<T>(
  actions: SdkActions<'SDK_EXECUTE_TRANSACTION'>,
  run: () => Promise<T>,
): Promise<T | null> {
  const { emit, evmTurn, runController } = actions.context
  const { transactionId } = actions.getCurrentTask().payload
  const { data, transactions } = actions.getStorage()
  const { requestId } = data
  const { step } = transactions[transactionId]
  const hasToWait = evmTurn.isTaken()
  if (hasToWait) {
    emit.stepEvent(requestId, step, transactionId, {
      type: 'tx_execution',
      status: 'wait_for_evm_wallet',
    })
  }
  await evmTurn.take(requestId)
  try {
    if (isCanceledOrPaused(actions)) {
      return null
    }
    if (hasToWait) {
      emit.stepEvent(requestId, step, transactionId, {
        type: 'tx_execution',
        status: 'evm_wallet_free',
      })
    }
    return await run()
  } finally {
    if (!runController.signal.aborted) {
      evmTurn.release(requestId)
    }
  }
}
