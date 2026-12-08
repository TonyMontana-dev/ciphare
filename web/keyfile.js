// v1: magic | salt (16) | IV (12) | AES-GCM encrypted ML-KEM keygen seed + tag
const prefix = new TextEncoder().encode('CPKEY1')
const headerSize = prefix.length + 16 + 12
export const KEYFILE_BYTES = headerSize + 64 + 16

async function wrappingKey(password, header, usage) {
  const bytes = new TextEncoder().encode(password)
  try {
    const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey'])
    return await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        iterations: 600000,
        salt: header.subarray(prefix.length, -12)
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage]
    )
  } finally {
    bytes.fill(0)
  }
}

export async function lockKey(seed, password) {
  if (password.length < 15) throw new Error('Use at least 15 characters for your passphrase.')
  const header = crypto.getRandomValues(new Uint8Array(headerSize))
  header.set(prefix)
  const key = await wrappingKey(password, header, 'encrypt')
  const wrapped = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: header.subarray(-12), additionalData: header },
    key,
    seed
  )
  return new Blob([header, wrapped])
}

export async function unlockKey(bytes, password) {
  if (bytes.length !== KEYFILE_BYTES || !prefix.every((b, i) => bytes[i] === b))
    throw new Error('Invalid private key file.')
  const header = bytes.subarray(0, headerSize)
  const key = await wrappingKey(password, header, 'decrypt')
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: header.subarray(-12),
          additionalData: header
        },
        key,
        bytes.subarray(headerSize)
      )
    )
  } catch {
    throw new Error('Incorrect passphrase or damaged key file.')
  }
}
