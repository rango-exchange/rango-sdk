# Rango SDK WalletPort error

`WalletPortError` is for a Rango SDK WalletPort method to reject with to say why it failed.

## Install

```shell
yarn add @rango-dev/sdk-wallet-port-error
```

## Usage

```ts
import {
  WalletPortError,
  WalletPortErrorTypes,
} from '@rango-dev/sdk-wallet-port-error'

const rejected = new WalletPortError(
  WalletPortErrorTypes.EIP1193.USER_REJECTED_REQUEST,
  'The user rejected the request',
)

const failed = new WalletPortError(
  WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR,
  'The wallet failed to send the transaction',
  { metadata: { detail: 'insufficient funds for gas' } },
)

function sendFailureDetail(error: unknown): string | undefined {
  if (
    WalletPortError.isWalletPortError(error) &&
    error.type === WalletPortErrorTypes.CUSTOM.SEND_TX_ERROR
  )
    return error.metadata?.detail
  return undefined
}
```

`instanceof WalletPortError` accepts only this copy of the package's errors, and `WalletPortError.isWalletPortError` accepts any copy's. Both narrow `metadata` once you check `type`.
