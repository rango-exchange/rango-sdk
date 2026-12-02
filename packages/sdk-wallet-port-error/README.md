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
```
