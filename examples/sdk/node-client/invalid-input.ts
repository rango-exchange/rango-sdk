import type { InvalidInputMetadata } from '@rango-dev/sdk'

// Points at the input to fix, the way an app would highlight a form field.
export function describeInvalidInput({
  field,
  reason,
}: InvalidInputMetadata): string {
  switch (field) {
    case 'requestId':
      return 'This Quote is no longer cached. Fetch the quotes again.'
    case 'routeId':
      return 'These quotes are no longer cached. Fetch them again.'
    case 'to':
      return 'Choose two different assets.'
    case 'amount':
      return reason === 'NOT_POSITIVE'
        ? 'Enter an amount greater than 0.'
        : 'Enter a valid amount.'
    case 'options':
      return 'Pass `options` to start a new execution.'
    case 'execution':
      return 'Pass an `execution` config to the client to execute.'
    case 'destination':
      switch (reason) {
        case 'NO_ADDRESS_PATTERNS':
          return "The destination can't be checked for this blockchain."
        case 'PATTERN_MISMATCH':
          return 'The destination is not a valid address on the destination blockchain.'
      }
  }
}
