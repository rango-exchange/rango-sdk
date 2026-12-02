import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    passWithNoTests: true,
    // Loaded once, as in an app: `vi.resetModules()` would otherwise give the SDK a `WalletPortError` class of its own.
    server: {
      deps: {
        external: [/(packages|@rango-dev)[\\/]sdk-wallet-port-error[\\/]/],
      },
    },
    typecheck: {
      enabled: true,
      include: ['src/**/*.test.ts'],
    },
  },
})
