import { updateBoard } from '../../server/board.js'
import { store } from '../../server/http.js'
import { SHARE_ID } from '../../shared/format.js'

export const config = { schedule: '@hourly' }

export default async function cleanup() {
  await updateBoard()
  const shares = store('shares')
  for await (const page of shares.list({ paginate: true })) {
    const expired = page.blobs.filter(
      ({ key }) => SHARE_ID.test(key) && Number(key.slice(0, 13)) <= Date.now()
    )
    for (let start = 0; start < expired.length; start += 10) {
      await Promise.all(expired.slice(start, start + 10).map(({ key }) => shares.delete(key)))
    }
  }
}
