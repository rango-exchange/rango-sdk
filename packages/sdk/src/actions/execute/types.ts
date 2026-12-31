import type { SdkContext } from './queue/mod.js'
import type { Route } from '../quote/mod.js'
import type { Manager, PersistedQueue } from '@rango-dev/queue-manager-core'
import type { Transaction } from 'rango-sdk'
import type {
  APIErrorCode,
  TransactionPrerequisite,
  TransactionType,
} from 'rango-types'

/**
 * The client config's `execution`: the wallets and settings the execution methods run with.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#setup
 */
export type ExecutionConfig = {
  /**
   * Answers the user's current wallet for a namespace, blockchain and Wallet ID, or `undefined` for none.
   *
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
   */
  getWallet: GetWallet
  /**
   * Receives the events of every Execution.
   *
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#events
   */
  emitter?: Emitter<ExecutionEvents>
  /**
   * `true` builds the client paused, for an app in several tabs; defaults to `false`.
   *
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#pause-and-resume
   */
  pauseOnStart?: boolean
  /**
   * Keeps the Executions, in memory, IndexedDB or anywhere, and gives them back when the client starts.
   *
   * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#persistor
   */
  persistor: ExecutionPersistor
}

/**
 * One Execution as the persistor holds it.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#persistor
 */
export type PersistedExecution = Omit<PersistedQueue, 'storage'> & {
  storage: ExecutionRecord
}

/**
 * Where the Host keeps Executions: memory, IndexedDB, anywhere.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#persistor
 */
export interface ExecutionPersistor {
  /** Skips an id it already holds. */
  add(data: PersistedExecution): Promise<void>
  /** Merges into the row; skips a missing one. Not awaited: a failure is ignored, so log it yourself. */
  update(id: string, data: Partial<PersistedExecution>): Promise<void>
  /** Skips a missing row. */
  delete(id: string): Promise<void>
  getAll(): Promise<PersistedExecution[]>
}

/**
 * How an Execution runs, given to the `execute()` call that creates it.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#execute
 */
export type ExecutionOptions = {
  /** Sent to `/tx/create` for every Step. */
  transactionOptions: {
    /** Required to create an Execution; the Route's own slippage is not used. */
    slippage: string
    /** Sent as given; the server reads an absent one as `false`. */
    infiniteApprove?: boolean
    /** Sent as given, with `approve: false`. */
    validations: { balance: boolean; fee: boolean }
  }
  /** Not read by the SDK: stored as given, or as `'swap'` when absent. */
  swapMode?: 'swap' | 'refuel'
  /** Not read by the SDK: the derivation path of each blockchain's selected wallet, keyed by blockchain. */
  derivationPaths?: { [blockchain: string]: string }
}

/**
 * Reads the stored Executions, each as a `HistoryItem`.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
 */
export type ExecutionHistory = {
  /** The Execution with this request ID, or `undefined` when none is stored. */
  get(requestId: string): Promise<HistoryItem | undefined>
  /** Every stored Execution. */
  getAll(): Promise<HistoryItem[]>
}

/**
 * A stored Execution as `history` and the events return it, in a provisional shape the underscores mark.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
 */
export type HistoryItem = {
  /** A copy of the stored record, which you can keep or change. */
  _storage: ExecutionRecord
  /** The queue's state. */
  _queue: {
    /** The Route's request ID, which is also the Execution's ID. */
    id: string
    /** When the Execution was stored, in milliseconds since the epoch. */
    createdAt: number
    /** The Execution's status. */
    status:
      | 'PENDING'
      | 'RUNNING'
      | 'BLOCKED'
      | 'SUCCESS'
      | 'FAILED'
      | 'CANCELED'
    /** Why the Execution waits while `status` is `BLOCKED`, else `null`. */
    blocked: BlockReason | null
  }
}

/**
 * Why an Execution is `BLOCKED`: the wallet of `blockchain` isn't connected, doesn't hold `address`, or isn't on
 * `requiredChainId`.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
 */
export type BlockReason =
  | {
      reason: 'NOT_CONNECTED'
      metadata: { blockchain: string; address: string }
    }
  | {
      reason: 'ACCOUNT_MISMATCH'
      metadata: { blockchain: string; address: string }
    }
  | {
      reason: 'NETWORK_MISMATCH'
      metadata: { blockchain: string; address: string; requiredChainId: string }
    }

/**
 * What is stored for an Execution.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
 */
export type ExecutionRecord = {
  /** The `confirm()` result's `data`, with `selectedWallets`. */
  data: Route
  /** A copy of what `execute()` was given, with an absent `swapMode` stored as `'swap'`. */
  options: ExecutionOptions
  /** One entry per fetched transaction: `s<step>` for a Step's main transaction, `s<step>.p<i>` for its Prerequisites. */
  transactions: { [id: string]: ExecutionTransaction }
  /** The number of Steps whose transaction succeeded. */
  finishedSwapSteps: number
  /** Why the Execution failed or was canceled, else `null`. */
  failure: ExecutionFailure | null
  /** When the Execution succeeded, failed or was canceled, in milliseconds since the epoch. */
  finishedAt: number | null
}

/**
 * Why an Execution failed or was canceled, stored and never thrown.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#errors-and-failures
 */
export type ExecutionFailure = {
  /** The failure's reason code. */
  reasonCode: APIErrorCode
  /** The failing error's message, or `Swap canceled by user.` for a cancel. */
  message: string
  /** What the signer or Rango said about the failure, or `null`. */
  detail: string | null
}

/**
 * A fetched transaction of an Execution, a Step's main transaction or a Prerequisite, and how far it has run.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#history
 */
export type ExecutionTransaction = {
  /** The transaction or Prerequisite as Rango sent it. */
  data:
    | { type: 'tx'; value: Transaction }
    | { type: 'prerequisite'; value: TransactionPrerequisite }
  /** The 1-based Step it belongs to. */
  step: number
  /** How far the transaction has run, and what came of it. */
  execution: {
    /** Where the transaction stands, from `not_started` to `completed`. */
    status: 'not_started' | 'sign_requested' | 'signed' | 'completed'
    /** What signing and Rango's status answers gave. */
    result: {
      /** The signed transaction's hash, or `null` until it is known. */
      walletResult: { hash: string } | null
      /** The signed transaction's explorer links and what Rango's status answers said about it, or `null` before any. */
      checkResult: {
        /** The step's output amount, once Rango knows it. */
        outputAmount: string | null
        /** The explorer links for the step. */
        explorerUrl: { url: string; description: string | null }[]
        /** Rango's page diagnosing the step, when it has one. */
        diagnosisUrl: string | null
      } | null
    }
  }
}

// A namespace's transaction, and a Prerequisite of one type, as the Rango types define them.
type TxOf<T extends TransactionType> = Extract<Transaction, { type: T }>
type PrerequisiteOf<T extends TransactionPrerequisite['type']> = Extract<
  TransactionPrerequisite,
  { type: T }
>

/**
 * What a namespace's `signAndSend` resolves with.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type SignAndSendResult = {
  /** The sent transaction's hash. */
  hash: string
  /** `true` when the hash is provisional and `wait` will return the real one. */
  hashRequiringUpdate?: boolean
}

/**
 * An EVM chain's EIP-3085 description, without `chainId` and `iconUrls`.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type EvmChainDescription = {
  chainName: string
  nativeCurrency: { name: string; symbol: string; decimals: number }
  rpcUrls: string[]
  blockExplorerUrls: string[]
}

/**
 * The EVM namespace, for every EVM blockchain.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface EvmWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Answer the wallet's chain ID, hex or decimal, or `null` when it isn't ready. */
  getChainId(): Promise<string | null>
  /** Switch the wallet to `chainId`, first adding `{ chainId, ...chain }` when it doesn't know the chain, or reject when it can't. */
  switchChain(req: {
    chainId: string
    chain?: EvmChainDescription
  }): Promise<void>
  /** Sign and send `tx`, an approve `buildTransaction` built included, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.EVM>
  }): Promise<SignAndSendResult>
  /** Resolve with the hash to follow, or the same `hash` when you have no signer for it. */
  wait?(req: {
    hash: string
    /** The step's chain ID from the Blockchain list, hex as in its EVM `chainId`; absent when the SDK couldn't resolve it. */
    chainId?: string
  }): Promise<{ hash: string }>
  /** Answer the allowance the wallet already grants as a decimal string, or `null` for nothing. */
  getAllowance(req: {
    prerequisite: PrerequisiteOf<'EVM_APPROVE'>
  }): Promise<string | null>
  /** Build the approve that meets `prerequisite` as plain data, without prompting. */
  buildTransaction(req: {
    prerequisite: PrerequisiteOf<'EVM_APPROVE'>
  }): Promise<TxOf<TransactionType.EVM>>
  /** Answer `'pending'`, `'success'` or `'failed'` for a signed approve, from its receipt. */
  getTransactionInfo(req: {
    hash: string
  }): Promise<'pending' | 'success' | 'failed'>
  /** Sign ethers' `{ domain, types, value }` on `chainId`, resolving the `0x` signature; called only for Hyperliquid. */
  signTypedData?(req: { typedData: unknown; chainId: string }): Promise<string>
}

/**
 * The TRON namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface TronWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, an approve `buildTransaction` built included, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.TRON>
  }): Promise<SignAndSendResult>
  /** Answer the allowance the wallet already grants as a decimal string, or `null` for nothing. */
  getAllowance(req: {
    prerequisite: PrerequisiteOf<'TRON_APPROVE'>
  }): Promise<string | null>
  /** Build the approve that meets `prerequisite` as plain data, without prompting. */
  buildTransaction(req: {
    prerequisite: PrerequisiteOf<'TRON_APPROVE'>
  }): Promise<TxOf<TransactionType.TRON>>
  /** Answer the node's transaction info for a signed approve, as it is. */
  getTransactionInfo(req: {
    hash: string
  }): Promise<{ blockNumber?: number; receipt?: { result?: string } }>
}

/**
 * The XRPL namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface XrplWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, a trustline `buildTransaction` built included, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.XRPL>
  }): Promise<SignAndSendResult>
  /** Answer the trustline's limit the wallet already holds as a decimal string, or `null` for none. */
  getTrustline(req: {
    prerequisite: PrerequisiteOf<'XRPL_CHANGE_TRUSTLINE'>
  }): Promise<string | null>
  /** Build a `TrustSet` with the given `limit` as plain data, without prompting. */
  buildTransaction(req: {
    prerequisite: PrerequisiteOf<'XRPL_CHANGE_TRUSTLINE'>
    limit: string
  }): Promise<TxOf<TransactionType.XRPL>>
  /** Answer the ledger's transaction for a signed `TrustSet`, as it is. */
  getTransactionInfo(req: {
    hash: string
  }): Promise<{ validated: boolean; meta?: { TransactionResult: string } }>
}

/**
 * The Stellar namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface StellarWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, a trustline `buildTransaction` built included, and resolve once the network accepted it. */
  signAndSend(req: {
    tx: TxOf<TransactionType.STELLAR>
  }): Promise<SignAndSendResult>
  /** Answer the trustline's limit the wallet already holds as a decimal string, or `null` for none. */
  getTrustline(req: {
    prerequisite: PrerequisiteOf<'STELLAR_CHANGE_TRUSTLINE'>
  }): Promise<string | null>
  /** Build a `changeTrust` with the given `limit` as plain data, without prompting. */
  buildTransaction(req: {
    prerequisite: PrerequisiteOf<'STELLAR_CHANGE_TRUSTLINE'>
    limit: string
  }): Promise<TxOf<TransactionType.STELLAR>>
}

/**
 * The BIP-122 namespace, for transfers on every UTXO blockchain.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface Bip122Wallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.TRANSFER>
  }): Promise<SignAndSendResult>
}

/**
 * The Solana namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface SolanaWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.SOLANA>
  }): Promise<SignAndSendResult>
}

/**
 * The Starknet namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface StarknetWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.STARKNET>
  }): Promise<SignAndSendResult>
}

/**
 * The TON namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface TonWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.TON>
  }): Promise<SignAndSendResult>
}

/**
 * The Sui namespace.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export interface SuiWallet {
  /** Answer the active account, the one the wallet will sign with, or `null` when it isn't connected, without prompting. */
  getAccount(): Promise<string | null>
  /** Sign and send `tx`, and resolve with its hash. */
  signAndSend(req: {
    tx: TxOf<TransactionType.SUI>
  }): Promise<SignAndSendResult>
}

/**
 * Each namespace's wallet, holding the methods the SDK calls for it.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type WalletByNamespace = {
  /** EVM transactions, approves and Hyperliquid actions. */
  evm: EvmWallet
  /** TRON transactions and approves. */
  tron: TronWallet
  /** XRPL payments and trustlines. */
  xrpl: XrplWallet
  /** Stellar transactions and trustlines. */
  stellar: StellarWallet
  /** UTXO transfers. */
  bip122: Bip122Wallet
  /** Solana transactions. */
  solana: SolanaWallet
  /** Starknet transactions. */
  starknet: StarknetWallet
  /** TON transactions. */
  ton: TonWallet
  /** Sui transactions. */
  sui: SuiWallet
}

/**
 * A kind of wallet, serving one or more blockchains.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type Namespace = keyof WalletByNamespace

/**
 * What `getWallet` is asked: the namespace, the blockchain (`HYPERLIQUID` for Hyperliquid) and its selected Wallet ID.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type WalletQuery<N extends Namespace> = {
  namespace: N
  blockchain: string
  walletId: string
}

/**
 * Answers the current registered wallet for a query, called on every use; `undefined` fails the Execution.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#wallet-port
 */
export type GetWallet = <N extends Namespace>(
  query: WalletQuery<N>,
) => WalletByNamespace[N] | undefined

/**
 * Receives the execution events; a mitt emitter fits as it is.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#events
 */
export interface Emitter<Events extends Record<string, unknown>> {
  /** Called with each event's name and payload. */
  emit<K extends keyof Events>(type: K, event: Events[K]): void
}

/**
 * The events the `emitter` receives.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#events
 */
export type ExecutionEvents = {
  /** An Execution started, succeeded or failed. */
  routeEvent: { event: RouteEvent; view: HistoryItem }
  /** A Step's progress, with the entry's ID as `transactionId`, or `null` when none is involved yet. */
  stepEvent: {
    event: StepEvent
    step: number
    transactionId: string | null
    view: HistoryItem
  }
  /** A fresh `HistoryItem` after every stored change. */
  changed: HistoryItem
  /** Storage was loaded: read `history.getAll()` again. */
  loaded: undefined
}

/**
 * What a `routeEvent` reports.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#events
 */
export type RouteEvent = { type: 'started' | 'succeeded' | 'failed' }

/**
 * What a `stepEvent` reports.
 *
 * @see https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#events
 */
export type StepEvent =
  | {
      type:
        | 'started'
        | 'succeeded'
        | 'failed'
        | 'check_status'
        | 'output_revealed'
        | 'approval_tx_succeeded'
    }
  | {
      type: 'tx_execution'
      status:
        | 'create_tx'
        | 'wait_for_evm_wallet'
        | 'evm_wallet_free'
        | 'switch_network'
        | 'send_tx'
        | 'tx_sent'
    }
  | {
      type: 'tx_execution_blocked'
      status:
        | 'waiting_for_wallet_connect'
        | 'waiting_for_change_wallet_account'
        | 'waiting_for_network_change'
    }

export type ExecutionEngine = {
  // Its first load is done, also after a load error.
  manager: Manager
  // The context every task gets, for what an execution method does outside a task.
  context: SdkContext
  // Core's `pause()`, a no-op when the execution engine is already paused.
  pause: () => void
  // Core's `run()`, a no-op when the execution engine isn't paused.
  resume: () => void
}
