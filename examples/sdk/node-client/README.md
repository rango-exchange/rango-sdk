## Node.js Example for configuring the `@rango-dev/sdk` client

- `rango.ts` creates the client with `new RangoClient({ apiKey })` and exports it.
- `quotes.ts` fetches **Quotes** for a swap, with the affiliate fields in `req`, and prints them.
- `confirm.ts` confirms the first **Quote** without an `error` for the wallets in `selectedWallets`, by its entry's `metadata.requestId`, and prints the confirmed **Quote**.
- `quote.ts` fetches the single best **Quote** for the same swap and reads it again by its request ID.
- `warnings.ts` describes each warning by its `type`; for `QUOTE_CONFIRMED`, the **Quote** as first fetched, to compare with the confirmed one.
- `invalid-input.ts` points at the `field` of an `INVALID_INPUT`.

Execution (`execute()` and the other [execution methods](../../../packages/sdk/README.md#execution)) is browser only, so this example doesn't run swaps.

Each module handles `SdkError` by `type`. For what the client caches, see [the cache](../../../packages/sdk/README.md#the-cache).

### Requirements:

- @rango-dev/sdk
- Node.js >= 24

### How to run the code?

Set your API key in `rango.ts`, your affiliate in `quotes.ts` (or remove it) and your wallet addresses in `confirm.ts`, then run following commands in the root:

```sh
yarn
yarn build
cd /path/to/example/
node --import=tsx index.ts
```
