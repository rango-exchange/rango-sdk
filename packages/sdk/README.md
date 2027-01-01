# Rango Exchange SDK

[![npm version](https://badge.fury.io/js/@rango-dev%2Fsdk.svg)](https://badge.fury.io/js/@rango-dev%2Fsdk)
[![license](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/LICENSE)

> Under development: it provides the client, `quotes()`, `confirm()` and `quote()`, and, in the browser, the [execution](#execution) methods `execute()`, `cancel()`, `history`, `delete()`, `pause()` and `resume()`.

## Install

```shell
yarn add @rango-dev/sdk # or: npm install @rango-dev/sdk
```

## Usage

```ts
import { RangoClient } from '@rango-dev/sdk'

const client = new RangoClient({ apiKey: 'YOUR_API_KEY' })
```

`baseUrl` defaults to `https://api.rango.exchange`. To run swaps, add an `execution` config with a `getWallet` and a `persistor`; see [Execution](#execution).

The package keeps no client of its own. To share one, export it from a module of yours and import it where you need it:

```ts
// rango.ts
import { RangoClient } from '@rango-dev/sdk'

export const client = new RangoClient({ apiKey: 'YOUR_API_KEY' })
```

```ts
// anywhere else
import { client } from './rango.js'
```

## Methods

`quote()`, `quotes()` and `confirm()` resolve to `{ data, metadata }`: `quote()`'s and `confirm()`'s `metadata` holds their warnings, and `quotes()` has warnings on each entry. Build on `data`; `warnings` are the [warnings](#warnings) that apply. `quote()` and `confirm()` both return a `QuoteResult`, so one piece of code renders either. Results are plain JSON, except an entry's `error`, which is an `SdkError`.

`quote()`, `quotes()` and `confirm()` take their required inputs, then an optional `{ req, signal }`.

### `quotes()`

Every available **Quote** for a swap, without a wallet.

```ts
const { data, metadata } = await client.quotes(
  { blockchain: 'ETH', symbol: 'ETH', address: null },
  {
    blockchain: 'BSC',
    symbol: 'USDC',
    address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  },
  '1',
  { req: { slippage: '1' } },
)
```

`req` (`QuotesReq`) takes the request's optional fields, such as `slippage`, `maxLength` (the maximum number of steps in a route), swapper filters and the affiliate fields.

`data` has one entry per server result, in its order; one bad **Quote** never fails the call. Each entry is `{ data, metadata }`: `data` is the **Quote** (`requestAmount`, `resultType` and `swaps`), and `metadata` holds its `requestId`, `warnings`, `scores`, `tags` and an optional `error`. An entry's `error` (the first of `NO_RESULT`, `BRIDGE_LIMIT` or `UNKNOWN_SLIPPAGE` that fails) is attached, not thrown: disable that **Quote**, since `confirm()` doesn't check it. The top-level `metadata` holds the call's `routeId`.

A **Quote** has no fields for the requested assets or slippage, so remember them in your app. `confirm()` still uses the slippage the **Quote** was fetched with.

A successful call caches every returned **Quote** by its request ID for `confirm()`, and the call's route ID; see [the cache](#the-cache). Pass a cached route ID alone to read the result again, synchronously and without a request:

```ts
const again = client.quotes(metadata.routeId) // the same QuotesResult
```

Each entry shows its current cached **Quote**, run through the same checks as a fresh call. Entries whose **Quote** the cache has dropped are left out.

- Throws (from `quotes(routeId)`, synchronously): `INVALID_INPUT` (`routeId`: `NOT_FOUND`) when the route ID isn't cached, or none of its **Quotes** are.

- Throws: `INVALID_INPUT`, `REQUEST_CANCELED`, `NO_RESULT`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `TOO_MANY_REQUESTS`, `SERVER_ERROR`, `REQUEST_FAILED`.
- Warnings per entry: those of `quote()`; once its **Quote** is confirmed, `quotes(routeId)` shows those of `confirm()`.

### `confirm()`

Confirms the chosen **Quote** for the user's wallets and returns the confirmed **Quote**. Pass its entry's `metadata.requestId`; `confirm()` reads the **Quote** from the [cache](#the-cache), and calls the server even when that **Quote**'s own checks fail.

```ts
const chosen = data.find((entry) => !entry.metadata.error)
if (!chosen) throw new Error('No usable Quote')
const selectedWallets = {
  ETH: { address: '0x...', walletId: 'metamask' },
  BSC: { address: '0x...', walletId: 'metamask' },
}
const {
  data: quote,
  metadata: { requestId, warnings },
} = await client.confirm(chosen.metadata.requestId, selectedWallets)
```

`selectedWallets` (`SelectedWallets`) holds each blockchain's address and the ID of the wallet that holds it. Rango gets only the addresses; the **Route** `execute()` runs keeps each Wallet ID.

`req` (`ConfirmReq`) takes an optional `destination`, checked against the destination asset's blockchain in the [blockchain list](#the-cache), fetched with the call's `signal` if not yet cached; a failed fetch caches nothing.

`data` is the confirmed **Quote**: the confirm's `requestAmount`, `resultType` and `swaps`. `metadata` holds its `requestId` and its `warnings`. The client privately keeps the **Original data**, the first fetch's `requestAmount` and `swaps`, and measures the confirmed output against it for `EXCESSIVE_OUTPUT_AMOUNT_CHANGE`.

A confirm whose checks pass replaces the cached **Quote**, so `quote(requestId)` and `quotes(routeId)` show the confirmed **Quote** and its warnings, and keeps a **Route** (the confirm's full swap plan, with your `selectedWallets` and the **Quote**'s slippage) for [`execute()`](#execute), for the last 10 confirms. Confirming the same **Quote** again replaces both and keeps the first fetch's **Original data**. A confirm that fails its checks stores nothing.

- Throws: `INVALID_INPUT` (`requestId`: `NOT_FOUND`, when the **Quote** isn't among the last 100 the client cached), then those of `quote()`.
- Warnings: those of `quote()`, plus `INSUFFICIENT_BALANCE` and `EXCESSIVE_OUTPUT_AMOUNT_CHANGE`.

### `quote()`

The best **Quote** for a swap, without a wallet. It takes the same arguments as `quotes()`.

```ts
const { data: quote, metadata } = await client.quote(from, to, '1', {
  req: { slippage: '1' },
})
```

`data` is the **Quote**, as in a `quotes()` entry. `metadata` holds its `requestId` and its `warnings`. No wallet is sent, so balances aren't checked: `confirm()` the **Quote** to check them and to execute it.

A successful call caches the **Quote** by its request ID, for `confirm()`; see [the cache](#the-cache). Pass a cached request ID alone to read the result again, synchronously and without a request:

```ts
const again = client.quote(metadata.requestId) // the same QuoteResult
```

It runs the same checks as a fresh call. Once the **Quote** is confirmed, its warnings are those of `confirm()`.

- Throws (from `quote(requestId)`, synchronously): `INVALID_INPUT` (`requestId`: `NOT_FOUND`) when the request ID isn't cached; or `NO_RESULT`, `BRIDGE_LIMIT` or `UNKNOWN_SLIPPAGE` when the cached **Quote** fails its checks.
- Throws: `INVALID_INPUT`, `REQUEST_CANCELED`, `NO_RESULT`, `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `TOO_MANY_REQUESTS`, `SERVER_ERROR`, `REQUEST_FAILED`, `BRIDGE_LIMIT`, `UNKNOWN_SLIPPAGE`.
- Warnings: `HIGH_VALUE_LOSS`, `UNKNOWN_PRICE`, `INSUFFICIENT_SLIPPAGE`, `HIGH_SLIPPAGE`, `HIGH_FEE`, `LONG_DURATION`.

### The cache

Each client keeps its own private, in-memory cache, which the SDK fills and reads; nothing outside the client can read or change it.

- **Quotes**: the last 100 **Quotes** of successful `quote()` and `quotes()` calls, by request ID, for `confirm()` and `quote(requestId)`. A successful `confirm()` replaces its **Quote** with the confirmed one. The oldest is dropped first.
- **Route IDs**: the last 10 route IDs of successful `quotes()` calls, for `quotes(routeId)`. A repeated route ID replaces its entry and becomes the newest.
- **Confirmed Routes**: the **Route** of each successful `confirm()` call, by request ID: the **Routes** `execute()` can start. The client keeps the last 10 and drops the oldest; confirming a request ID again replaces its entry and makes it the newest. `execute()` drops an entry once it has stored the **Execution**; the confirmed **Quote** stays, for `quote(requestId)`.
- **Blockchain list**: the list `confirm()` checks a `destination` against. It is fetched on first need, kept for the client's lifetime and never refetched; a failed fetch caches nothing.

Everything is copied in and out, so changing a result never changes what the client keeps.

## Execution

The execution methods run a confirmed **Route** to a finished swap, in the browser. For each step, `execute()` creates its transaction, has your wallet sign it, and follows its status until it succeeds, then starts the next step. Each **Execution** is stored by your [persistor](#persistor) under the **Route**'s request ID, so it survives a reload when the persistor does; progress arrives as [events](#events) and in [`history`](#history).

### Setup

```ts
export const client = new RangoClient({
  apiKey: 'YOUR_API_KEY',
  execution: {
    getWallet,
    persistor: buildIndexedDBPersistor(),
    emitter: mitt<ExecutionEvents>(),
  },
})
```

`execution` (`ExecutionConfig`) takes:

- `getWallet` (`GetWallet`), required: answers the user's wallet for a namespace; see [Wallet port](#wallet-port).
- `persistor` (`ExecutionPersistor`), required: keeps the **Executions**; see [Persistor](#persistor).
- `emitter` (`Emitter<ExecutionEvents>`), optional: receives the [events](#events) of every **Execution**; a mitt emitter fits as it is.
- `pauseOnStart`, optional: `true` builds the execution engine paused, for an app in several tabs; see [`pause()` and `resume()`](#pause-and-resume).

### Persistor

The SDK keeps no **Executions** itself: the `persistor` keeps each **Execution** as a `PersistedExecution`, whose `storage` is the `ExecutionRecord` that [`history`](#history) reads. `update` isn't awaited: a failure is ignored, so log it yourself.

For IndexedDB, [`@rango-dev/sdk-persistor`](https://www.npmjs.com/package/@rango-dev/sdk-persistor)'s `buildIndexedDBPersistor()` returns a ready persistor:

```ts
import { buildIndexedDBPersistor } from '@rango-dev/sdk-persistor'

const persistor = buildIndexedDBPersistor()
```

Any other `ExecutionPersistor` works as well.

### Wallet port

The SDK has no wallet code: `getWallet` answers the wallet for a **Namespace**, holding the methods the SDK calls for it. Implement only the namespaces your app supports; within one, every method is required except `evm`'s `wait` and `signTypedData`.

```ts
import type { EvmWallet, GetWallet, WalletByNamespace } from '@rango-dev/sdk'

// `MyEvmWallet`, `metamask` and `solana` are your code: your app's wallets.
function evmWallet(wallet: MyEvmWallet): EvmWallet {
  return {
    getAccount: async () => wallet.account(), // null when not connected
    getChainId: async () => wallet.getChainId(),
    switchChain: async (req) => wallet.switchChain(req.chainId, req.chain),
    signAndSend: async (req) => wallet.signAndSend(req.tx),
    getAllowance: async (req) => wallet.allowance(req.prerequisite),
    buildTransaction: async (req) => wallet.buildApprove(req.prerequisite),
    getTransactionInfo: async (req) => {
      const receipt = await wallet.getTransactionReceipt(req.hash)
      if (receipt === null) return 'pending' // an ethers receipt
      return receipt.status === 1 ? 'success' : 'failed'
    },
    signTypedData: async (req) =>
      wallet.signTypedData(req.typedData, req.chainId), // optional, Hyperliquid actions
  }
}

const wallets: Partial<WalletByNamespace> = {
  evm: evmWallet(metamask),
  solana: {
    getAccount: async () => solana.account(),
    signAndSend: async (req) => solana.signAndSend(req.tx),
  },
}

const getWallet: GetWallet = ({ namespace }) => wallets[namespace]
```

`getWallet` gets a `WalletQuery`: the `namespace`, the entry's `blockchain` (`HYPERLIQUID` for a Hyperliquid action, asked as `evm`) and that blockchain's `walletId` from `selectedWallets`. It is called on every use, so answer the current wallet, and register every wallet you support before calling `execute()`. Answering `undefined` fails the **Execution**; only `getAccount` makes it `BLOCKED` `NOT_CONNECTED`.

| Namespace                          | Methods                                                                                                                                       | Signs                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `evm`                              | `getAccount`, `getChainId`, `switchChain`, `signAndSend`, `wait?`, `getAllowance`, `buildTransaction`, `getTransactionInfo`, `signTypedData?` | EVM transactions and EVM approves, on every EVM blockchain, and Hyperliquid actions, on their `signatureChainId`. |
| `tron`                             | `getAccount`, `signAndSend`, `getAllowance`, `buildTransaction`, `getTransactionInfo`                                                         | TRON transactions and TRON approves.                                                                              |
| `xrpl`                             | `getAccount`, `signAndSend`, `getTrustline`, `buildTransaction`, `getTransactionInfo`                                                         | XRPL payments and trustlines.                                                                                     |
| `stellar`                          | `getAccount`, `signAndSend`, `getTrustline`, `buildTransaction`                                                                               | Stellar transactions and trustlines.                                                                              |
| `bip122`                           | `getAccount`, `signAndSend`                                                                                                                   | Transfers on every UTXO blockchain.                                                                               |
| `solana`, `starknet`, `ton`, `sui` | `getAccount`, `signAndSend`                                                                                                                   | Their own transactions.                                                                                           |

No request carries the address: sign with the wallet's active account. A method that fails rejects with a `WalletPortError` from [`@rango-dev/sdk-wallet-port-error`](https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-wallet-port-error/README.md). Its `type` makes the reason code, its `message` is stored as it is, and its `metadata.detail`, if any, is the detail and the reason reported to Rango. A `WalletPortError` from any copy of the package is recognised, and one whose `type` this SDK doesn't map, such as one from a newer version, is stored as `CLIENT_UNEXPECTED_BEHAVIOUR` and still reported. Any other rejection is stored as `CLIENT_UNEXPECTED_BEHAVIOUR` but not reported to Rango.

- `getAccount`: answer the account the wallet will sign with, or `null` when it isn't connected. Never prompt.
- `getChainId`: answer the wallet's chain ID, hex or decimal.
- `switchChain`: switch to `chainId`, or reject when the wallet can't. On `evm`, `chain` describes the chain as EIP-3085 does without `chainId`, so a wallet that doesn't know the chain can add `{ chainId, ...chain }` first.
- `signAndSend`: sign and send `tx` and resolve with `{ hash, hashRequiringUpdate? }`; a Stellar `signAndSend` resolves only once the network accepted it.
- `signTypedData`: optional, called only for Hyperliquid actions. Sign ethers' `{ domain, types, value }` on `chainId` and answer the `0x` signature. Without it, a Hyperliquid entry fails.
- `wait`: resolve with the hash to follow, or the same `hash` when you have no signer for it, such as after a reload. `chainId` is the step's chain ID from the Blockchain list, hex, so you can wait on the step's chain rather than the wallet's current one; it's absent when the SDK couldn't load the list.
- `getAllowance` and `getTrustline`: answer what the wallet already grants as a decimal string, or `null` for nothing.
- `buildTransaction`: on `evm` and `tron`, build the approve; on `xrpl` and `stellar`, build the trustline with the `limit` given. Build it as plain data, without prompting.
- `getTransactionInfo`: on `evm`, answer `'pending'`, `'success'` or `'failed'` from the receipt; on `tron` and `xrpl`, answer what the chain says, as it is.

### Hub3 adapters

If your wallets run on hub3 (`@hub3js/*`), build the wallet `getWallet` answers for each namespace from a hub3 provider with an adapter instead of writing it; see [Wallet port](#wallet-port).
The adapters ship separately, in [`@rango-dev/sdk-adapter-hub3`](https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-adapter-hub3/README.md).

### `execute()`

Runs a confirmed **Route** to its end, or unblocks its stored **Execution**.

```ts
await client.execute(requestId, {
  transactionOptions: {
    slippage: '1',
    validations: { balance: true, fee: true },
  },
})
```

`ExecutionOptions`: `transactionOptions` is sent to `/tx/create` for every step (`slippage` required, `infiniteApprove` and `validations` sent as given); `swapMode`, `'swap'` (the default) or `'refuel'`, is only stored. `derivationPaths`, the derivation path of each blockchain's selected wallet, keyed by blockchain, is only stored too. The SDK reads the options only when it creates the **Execution**, and stores a copy, so changing the object afterwards changes nothing.

```ts
await client.execute(requestId, {
  transactionOptions: {
    slippage: '1',
    validations: { balance: true, fee: true },
  },
  derivationPaths: { ETH: "m/44'/60'/0'/0/1" },
})
```

- **A new Execution:** pass the `metadata.requestId` of a `confirm()` result; the latest confirm of that request ID runs. It resolves once the **Execution** is stored and its first task has started, and the **Route** leaves the [cache](#the-cache).
- **A `BLOCKED` Execution:** call `execute(requestId)` with no options to run its wallet checks again. Call it on every wallet event (connect, account, network), never from a `stepEvent` or `changed` handler, so unblocking never loops into network prompts.
- **Any other stored Execution** is left as it is, and given options are ignored. An ended one is final: a new attempt starts from a new **Quote**.

Within one client, EVM wallets are prompted one at a time: an EVM transaction, approve or Hyperliquid action waits until the prompt before it is signed or ended. An approve keeps the others waiting until it is confirmed. For non-EVM wallets, and across separate clients or tabs, run one **Execution** per wallet at a time.

- Throws: `INVALID_INPUT` (`execution`: `MISSING`; `requestId`: `NOT_FOUND`; `options`: `MISSING`; `derivationPaths`: `NOT_SELECTED`), `CLIENT_PAUSED`, `REQUEST_FAILED`; see [Errors and failures](#errors-and-failures).

### Managing Executions

`cancel()` throws `CLIENT_PAUSED` in a paused client, for any `requestId`. Otherwise `cancel()`, `delete()`, `pause()` and `resume()` throw `INVALID_INPUT` with no `execution` config, and otherwise only `REQUEST_FAILED`, when the execution engine can't be loaded (or, for `pause()`, can't pause, as in Node; for `delete()`, can't remove it).

#### `cancel()`

Ends a `PENDING`, `RUNNING` or `BLOCKED` **Execution** `CANCELED`, with a `USER_CANCEL` failure, as `await client.cancel(requestId)`; any other is left as it is. It can't close a wallet prompt already open or stop a request in flight.

#### `delete()`

Removes an ended **Execution** from storage, as `await client.delete(requestId)`; any other is left as it is. It emits no event, so refresh your list yourself.

#### `pause()` and `resume()`

```ts
await (isActiveTab ? client.resume() : client.pause()) // at mount
onElectionChange((isActive) => (isActive ? client.resume() : client.pause()))
```

Call `resume()` at mount in every app: it builds the execution engine and resumes the stored `RUNNING` **Executions** after a reload. With several tabs, your election picks the **Active tab**: build with `pauseOnStart: true`, `resume()` the active tab and `pause()` the others at mount and on every election change, and call `execute()` only in the active tab.

### `history`

```ts
const item = await client.history.get(requestId) // a HistoryItem, or undefined
const items = await client.history.getAll()
```

Each stored **Execution** as a `HistoryItem`, read fresh on each call; read `getAll()` again on each [`loaded`](#events) event. Its shape may still change, as the underscores mark:

- `_queue`: `id` (the request ID), `createdAt`, `status` (`PENDING`, `RUNNING`, `BLOCKED`, `SUCCESS`, `FAILED` or `CANCELED`) and `blocked`, which is `{ reason, metadata: { blockchain, address, requiredChainId? } }` while `BLOCKED`, else `null`.
  - `NOT_CONNECTED`: `getAccount` gives `null`, `''` or rejects. Ask the user to connect. A `getWallet` answering `undefined` fails the **Execution** instead.
  - `ACCOUNT_MISMATCH`: `address` isn't the wallet's active account. Ask the user to switch to it.
  - `NETWORK_MISMATCH` (EVM/Hyperliquid only): the wallet is still on the wrong chain after one `switchChain`. Ask the user to switch to `requiredChainId`.
- `_storage` (`ExecutionRecord`), a copy of what is stored: the **Route** (`data`), `options`, `transactions` (`s<step>` for a step's main transaction, `s<step>.p<i>` for its **Prerequisites**), `finishedSwapSteps`, `failure` and `finishedAt`. A failed swap failed at step `finishedSwapSteps + 1`.

It throws `INVALID_INPUT` with no `execution` config, and otherwise only `REQUEST_FAILED`, when the execution engine can't be loaded.

### Events

The `emitter` gets four events. Every one but `loaded` carries the current `HistoryItem`, as `view` or as the payload:

- `routeEvent` `{ event, view }`: `started` when step 1 starts, `succeeded` once it ends `SUCCESS`, `failed` once a failure, a cancel included, is stored.
- `stepEvent` `{ event, step, transactionId, view }`: `started` when a step starts; `tx_execution` with `create_tx`, `switch_network`, `send_tx` or `tx_sent` as its transaction is made, signed and sent, and with `wait_for_evm_wallet` when it has to wait for the EVM wallet and `evm_wallet_free` when that wait ends (a wait ended by a cancel or `pause()` emits no `evm_wallet_free`); `check_status` or `output_revealed` on each status answer; `approval_tx_succeeded` when an approve is proved; `tx_execution_blocked` when it becomes `BLOCKED`; `succeeded` and `failed` when the step ends.
- `changed`: after every stored change, with the `HistoryItem` as the payload.
- `loaded`: after each load of storage, every 5 s in a paused tab, with no payload. Read `history.getAll()` again.

Events may fire again when a task runs again after a reload, so make your handlers idempotent.

### Errors and failures

Each execution method throws only `SdkError`, apart from an error your `emitter` throws:

- `INVALID_INPUT`: `execution` `MISSING` from every execution method on a client built with no `execution` config. From `execute()`: `requestId` `NOT_FOUND` (no confirmed **Route** and no stored **Execution**, such as a **Quote** from `quote()` that was never confirmed), `options` `MISSING`, or `derivationPaths` `NOT_SELECTED` (a key with no selected wallet, as `metadata.key`).
- `CLIENT_PAUSED`, from `execute()` of a new **Route** or from `cancel()`, in a paused client: nothing is stored and a **Route** stays confirmed, so call `resume()`, then call the method again.
- `REQUEST_FAILED`: the execution engine can't be loaded, `execute()` can't store the **Execution**, `pause()` can't pause, or `delete()` can't remove it, with core's error as `cause`. When `execute()` can't store the **Execution**, nothing runs, so call it again with the same options.

A swap that fails while it runs is never thrown: the **Execution** ends `FAILED` (or `CANCELED`) with `{ reasonCode, message, detail }` (`ExecutionFailure`) in `_storage.failure`.

| `reasonCode`                  | When                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `FETCH_TX_FAILED`             | `/tx/create` fails or answers no transaction, or a Cosmos or unknown transaction type.                                                                                   |
| `CLIENT_UNEXPECTED_BEHAVIOUR` | The SDK refuses the transaction, a **Prerequisite**'s read or build rejects or it fails on chain, a status answer has a `newTx`, or a method rejects with anything else. |
| `TX_EXPIRED`                  | After a reload, a main transaction was being signed.                                                                                                                     |
| `USER_REJECT`                 | The user rejected: a `WalletPortError` of type `4001` (`USER_REJECTED_REQUEST`).                                                                                         |
| `CALL_WALLET_FAILED`          | A `WalletPortError` of type `'SIGN_TX_ERROR'`.                                                                                                                           |
| `SEND_TX_FAILED`              | A `WalletPortError` of type `'SEND_TX_ERROR'`.                                                                                                                           |
| `TX_FAILED_IN_BLOCKCHAIN`     | A `WalletPortError` of type `'TX_FAILED_IN_BLOCKCHAIN'`.                                                                                                                 |
| `INSUFFICIENT_APPROVE`        | A signed approve's allowance isn't confirmed within 30 s.                                                                                                                |
| `TX_FAIL`                     | Rango's status answer says the step failed on chain.                                                                                                                     |
| `USER_CANCEL`                 | `cancel()` ended it.                                                                                                                                                     |

**Warning: `newTx` leaves funds mid-route.** A step whose status answer has a `newTx` fails mid-route, with the funds in the intermediate token. Tell the user where their funds are.

## Errors

Methods reject with an `SdkError`; the cached reads, `quote(requestId)` and `quotes(routeId)`, throw it synchronously. Switch on `type` to narrow `metadata` (TypeScript 5.3+). `AnySdkError` is an `SdkError` of any type, and the type of a `quotes()` entry's `error`. `cause` holds the transport error, or the API response for a `REQUEST_FAILED` the server reported. When a request is rejected, `message` is the response body's `error`, or `The request failed.` when there is none. `HttpErrorType` is the set of types a rejected request can get from its HTTP status: `BAD_REQUEST` to `REQUEST_FAILED` in the table below. `REQUEST_FAILED` also covers failures without an HTTP response. An error from checking a response, such as `NO_RESULT` for a result with no swaps, `BRIDGE_LIMIT` or `UNKNOWN_SLIPPAGE`, has no `cause`. A swap that fails while it runs is not thrown: it is stored on its **Execution**; see [Errors and failures](#errors-and-failures).

```ts
try {
  await client.quote(from, to, amount)
} catch (error) {
  if (error instanceof SdkError && error.type === 'BRIDGE_LIMIT')
    console.log(error.metadata.swap.fromAmountMaxValue)
}
```

| Type                | Thrown when                                                                                                                                                                                                                                                                                                                                      | `metadata`                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `INVALID_INPUT`     | An input is invalid, before any request except `destination`'s blockchain list fetch. `to`: `SAME_ASSET`; `amount`: `NOT_A_NUMBER`, `NOT_POSITIVE`; `requestId`: `NOT_FOUND`; `routeId`: `NOT_FOUND`; `destination`: `NO_ADDRESS_PATTERNS`, `PATTERN_MISMATCH`; `options`: `MISSING`; `derivationPaths`: `NOT_SELECTED`; `execution`: `MISSING`. | `{ field, reason }`                      |
| `REQUEST_CANCELED`  | The `signal` aborted, including a timeout.                                                                                                                                                                                                                                                                                                       | none                                     |
| `NO_RESULT`         | No route: no result, or a result with no swaps.                                                                                                                                                                                                                                                                                                  | `{ diagnosisMessage? }`                  |
| `BAD_REQUEST`       | HTTP 400.                                                                                                                                                                                                                                                                                                                                        | none                                     |
| `UNAUTHORIZED`      | HTTP 401.                                                                                                                                                                                                                                                                                                                                        | none                                     |
| `FORBIDDEN`         | HTTP 403.                                                                                                                                                                                                                                                                                                                                        | none                                     |
| `NOT_FOUND`         | HTTP 404.                                                                                                                                                                                                                                                                                                                                        | none                                     |
| `TOO_MANY_REQUESTS` | HTTP 429.                                                                                                                                                                                                                                                                                                                                        | none                                     |
| `SERVER_ERROR`      | HTTP 500 to 599.                                                                                                                                                                                                                                                                                                                                 | none                                     |
| `REQUEST_FAILED`    | Any other HTTP, network or API error; its code and trace ID are on `cause`. For an [execution method](#execution), the execution engine can't be loaded, paused or store the **Execution**, or `delete()` can't remove it, with core's error as `cause`.                                                                                         | none                                     |
| `BRIDGE_LIMIT`      | A swap's input amount is outside its limits.                                                                                                                                                                                                                                                                                                     | `{ swap, limit, limitValue, exclusive }` |
| `UNKNOWN_SLIPPAGE`  | Rango failed to compute a swap's slippage.                                                                                                                                                                                                                                                                                                       | `{ swapIndex }`                          |
| `CLIENT_PAUSED`     | `execute()` of a new **Route**, or `cancel()`, in a paused client.                                                                                                                                                                                                                                                                               | none                                     |

`UNKNOWN_SLIPPAGE`'s `swapIndex` is the zero-based index of the first swap whose slippage Rango failed to compute. On a `quotes()` entry, it's an index in the entry's `data.swaps`; thrown by `quote(requestId)`, in the cached **Quote**'s swaps. Thrown by any other `quote()` or by `confirm()`, it's an index in the new response's swaps, which aren't returned: after a `confirm()`, don't use it on the **Quote** you're showing, since the swaps can differ.

The metadata types are exported, and their fields are documented in your editor.

## Warnings

A warning means the result is usable but risky. Every warning that applies is returned, never thrown, as `{ type, message, metadata }` (`SdkWarning`): switch on `type` to read `metadata`. `message` is an English sentence for developers, like `Error.message`; a UI words and translates a warning from `type` and `metadata`. The price, slippage, fee and duration warnings are the same whichever of `quote()`, `quotes()` or `confirm()` fetched the **Quote**, and they value the output as the last swap's `toAmount`.

| Type                             | Raised when                                                           | `metadata`                                                                   | Returned by           |
| -------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------- |
| `HIGH_VALUE_LOSS`                | The price impact matches a high value loss threshold.                 | `inputUsdValue`, `outputUsdValue`, `priceImpact`, `totalFee`, `warningLevel` | all                   |
| `UNKNOWN_PRICE`                  | The input's or output's USD value is unknown.                         | none                                                                         | all                   |
| `INSUFFICIENT_SLIPPAGE`          | The slippage is below what a swap recommends.                         | `recommendedSlippages`, `minRequiredSlippage`                                | all                   |
| `HIGH_SLIPPAGE`                  | The slippage is above the high slippage and the minimum needed.       | `slippage`                                                                   | all                   |
| `HIGH_FEE`                       | The total fee is at or above the high fee.                            | `totalFee`                                                                   | all                   |
| `LONG_DURATION`                  | The estimated time is at or above the long duration.                  | `estimatedTimeInSeconds`                                                     | all                   |
| `INSUFFICIENT_BALANCE`           | A wallet lacks an asset (one warning per asset).                      | `blockchain`, `address`, `asset`, `required`, `current`, `reason`            | a confirmed **Quote** |
| `EXCESSIVE_OUTPUT_AMOUNT_CHANGE` | The confirmed output is worth much less than the **Original data**'s. | `usdValueChange`, `percentageChange`                                         | a confirmed **Quote** |

A confirmed **Quote** is one from `confirm()`, or from `quote(requestId)` and `quotes(routeId)` after a confirm. One that was never confirmed has neither of the last two.

The [thresholds](#thresholds) are fixed; how each figure is computed is in the JSDoc of `SdkWarningMetadata` and the `…WarningMetadata` types, in your editor.

```ts
function describe(warning: SdkWarning): string {
  switch (warning.type) {
    case 'HIGH_VALUE_LOSS':
      return `You lose ${(-warning.metadata.priceImpact).toFixed(2)}% of the value.`
    case 'INSUFFICIENT_BALANCE':
      return `Top up ${warning.metadata.asset.symbol} on ${warning.metadata.blockchain}.`
    case 'EXCESSIVE_OUTPUT_AMOUNT_CHANGE':
      return `The output dropped ${(-warning.metadata.percentageChange).toFixed(2)}% since the first quote.`
    default:
      return warning.type
  }
}
```

## Thresholds

| Threshold               | Value                                                      | Used by                                            |
| ----------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| Price impact levels     | `low` at `-3`, `high` at `-10`                             | `HIGH_VALUE_LOSS`'s `warningLevel` (%)             |
| High value loss         | `-10` on an input of 400 USD or more, `-5` on 1000 or more | `HIGH_VALUE_LOSS` (price impact %)                 |
| Excessive output change | `-1` on an input of 1000 USD or more, `-2` on 500 or more  | `EXCESSIVE_OUTPUT_AMOUNT_CHANGE` (output change %) |
| High slippage           | `5`                                                        | `HIGH_SLIPPAGE` (%)                                |
| High fee                | `30`                                                       | `HIGH_FEE` (USD)                                   |
| Long duration           | `900`                                                      | `LONG_DURATION` (seconds)                          |

The values are fixed and can't be configured.

## Refreshing, retries and timeouts

- **Refreshing:** call `confirm()` again with the same request ID; if the **Quote** is stale, call `quotes()` again.
- **Retries:** the SDK never retries; catch the error and call again, for example on `REQUEST_FAILED`.
- **Timeouts:** none built in. Pass `signal: AbortSignal.timeout(10_000)`; it throws `REQUEST_CANCELED`.
