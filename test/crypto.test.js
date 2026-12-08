import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDecipheriv, decapsulate, generateKeyPairSync } from 'node:crypto'
import { createKeys, recipientKeys, seal, unseal } from '../web/crypto.js'
import { lockKey, unlockKey } from '../web/keyfile.js'
import { HEADER_BYTES, MAGIC, KEM_BYTES, MAX_FILE } from '../shared/format.js'

test('binary file, Unicode name, empty file, tampering and wrong recipient', async () => {
  const keys = createKeys()
  const { secretKey } = recipientKeys(keys.seed)
  for (const data of [new Uint8Array(), Uint8Array.of(0, 255, 13, 10)]) {
    const file = new File([data], '資料.bin')
    const bytes = await seal(file, keys.publicKey)
    const result = await unseal(bytes, secretKey)
    assert.equal(result.name, file.name)
    assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()), data)
    assert.ok(!Buffer.from(bytes).includes(Buffer.from(file.name)))
    await assert.rejects(unseal(bytes, recipientKeys(createKeys().seed).secretKey))
    for (const index of [0, MAGIC.length, HEADER_BYTES - 1, bytes.length - 1]) {
      const altered = bytes.slice()
      altered[index] ^= 1
      await assert.rejects(unseal(altered, secretKey))
    }
  }
  await assert.rejects(seal(new File([new Uint8Array(MAX_FILE + 1)], 'big'), keys.publicKey))
})

test('an independent OpenSSL ML-KEM-1024 recipient can decrypt the envelope', () => {
  // Native ML-KEM arrived in Node 24.7. The deployment pins Node 24.
  const { publicKey, privateKey } = generateKeyPairSync('ml-kem-1024')
  const spki = publicKey.export({ type: 'spki', format: 'der' })
  return seal(new File(['hello'], 'a'), new Uint8Array(spki.subarray(-1568))).then((bytes) => {
    const key = decapsulate(privateKey, bytes.subarray(MAGIC.length, MAGIC.length + KEM_BYTES))
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      bytes.subarray(HEADER_BYTES - 12, HEADER_BYTES)
    )
    decipher.setAAD(bytes.subarray(0, HEADER_BYTES))
    decipher.setAuthTag(bytes.subarray(-16))
    const decoded = Buffer.concat([
      decipher.update(bytes.subarray(HEADER_BYTES, -16)),
      decipher.final()
    ])
    assert.deepEqual(decoded, Buffer.from([0, 1, 97, 104, 101, 108, 108, 111]))
  })
})

test('encrypted private-key backup requires its passphrase and rejects corruption', async () => {
  const { seed } = createKeys()
  const pass = 'correct battery staple for a test'
  const wrapped = new Uint8Array(await (await lockKey(seed, pass)).arrayBuffer())
  assert.deepEqual(await unlockKey(wrapped, pass), seed)
  await assert.rejects(unlockKey(wrapped, pass + '!'))
  wrapped[wrapped.length - 1] ^= 1
  await assert.rejects(unlockKey(wrapped, pass))
})
