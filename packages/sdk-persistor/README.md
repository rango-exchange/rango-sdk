# Rango SDK persistor

[![license](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk-persistor/LICENSE)

Ready-made persistors for the `execution.persistor` of [`@rango-dev/sdk`](https://github.com/rango-exchange/rango-sdk/blob/main/packages/sdk/README.md#persistor). A persistor keeps each **Execution** as a `PersistedExecution`, so it survives a reload. This package has one, backed by IndexedDB.

## Install

```shell
yarn add @rango-dev/sdk-persistor # or: npm install @rango-dev/sdk-persistor
```

`@rango-dev/sdk` is a peer dependency: install the version this package's release names.

## Usage

```ts
import { RangoClient } from '@rango-dev/sdk'
import { buildIndexedDBPersistor } from '@rango-dev/sdk-persistor'

export const client = new RangoClient({
  apiKey: 'YOUR_API_KEY',
  execution: {
    getWallet, // your wallet port; see @rango-dev/sdk's README
    persistor: buildIndexedDBPersistor(),
  },
})
```

## `buildIndexedDBPersistor(options)`

Returns an `ExecutionPersistor` that keeps the **Executions** in the IndexedDB database `'rango-sdk-persistor'`. It works in the browser only.

- `update` never rejects, as the SDK doesn't await it: it logs a failure with `console.error`.
- `options` is an optional [`PersistorOptions`](#persistoroptions).

## `PersistorOptions`

The options every `build*Persistor` takes. Each is optional:

- `getInitialData` (`() => Promise<PersistedExecution[]>`): answers the `PersistedExecution`s a new database is seeded with. Without it, a new database starts empty.
  - It is called once, when the database is created.
  - It must only read, and it must settle.
  - If it rejects, that call of the persistor rejects too, and the next call tries again.
  - A `PersistedExecution` that can't be stored is skipped. If the seed fails as a whole, the database is created empty, with a `console.warn`.
  - To seed again, delete the database.
