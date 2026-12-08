// Version 1 fixes the algorithms and sizes. Integers are unsigned, big-endian.
export const MAGIC = new Uint8Array([67, 73, 80, 72, 1])
export const KEM_BYTES = 1568 // ML-KEM-1024 encapsulation
export const HEADER_BYTES = MAGIC.length + KEM_BYTES + 12
export const MAX_FILE = 2 * 1024 * 1024
export const MAX_NAME = 1024
export const MIN_ENVELOPE = HEADER_BYTES + 16 + 2 + 1
export const MAX_ENVELOPE = HEADER_BYTES + 16 + 2 + MAX_NAME + MAX_FILE
export const SHARE_ID = /^\d{13}-[0-9a-f]{48}$/
export const TTL_SECONDS = [600, 3600, 86400, 604800]

export function validEnvelope(bytes) {
  return (
    bytes.length >= MIN_ENVELOPE &&
    bytes.length <= MAX_ENVELOPE &&
    MAGIC.every((byte, index) => byte === bytes[index])
  )
}
