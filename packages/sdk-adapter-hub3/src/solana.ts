import type { Provider } from '@hub3js/core'
// TODO(hub3): drop @hub3js/solana ^0.7.0 from the peer range once rango-client ships hub3 1.x.
import type { SolanaActions } from '@hub3js/solana'
import type { SolanaWallet } from '@rango-dev/sdk'

import { TransactionType } from 'rango-types'

import { buildSingleChainWallet } from './utils.js'

export function hub3SolanaAdapter(
  provider: Provider<{ solana: SolanaActions }>,
): SolanaWallet {
  return buildSingleChainWallet(provider, {
    key: 'solana',
    type: TransactionType.SOLANA,
  })
}
