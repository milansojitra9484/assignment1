let fallbackCounter = 0

export function createId(prefix = 'id') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  fallbackCounter += 1
  return `${prefix}-${Date.now()}-${fallbackCounter}-${Math.random().toString(36).slice(2, 8)}`
}

export function createIdempotencyKey() {
  return createId('bill')
}

