import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { check, HttpError, store } from './http.js'

function active(posts) {
  const now = Date.now()
  return posts
    .filter((post) => post.expires > now)
    .map((post) => ({
      ...post,
      comments: post.comments.filter((comment) => comment.expires > now)
    }))
}

function publicItem({ owner, ...item }) {
  return item
}

export async function listPosts() {
  const posts = active((await store('board').get('posts', { type: 'json' })) ?? [])
  return posts.map((post) => ({ ...publicItem(post), comments: post.comments.map(publicItem) }))
}

function field(value, max) {
  check(
    typeof value === 'string' && value.trim().length && value.trim().length <= max,
    400,
    'Invalid text length.'
  )
  return value.trim()
}

const digest = (token) => createHash('sha256').update(token).digest('hex')

function newItem(data, maxLength) {
  const token = randomBytes(32).toString('hex')
  check(
    Number.isInteger(data.days) && data.days >= 1 && data.days <= 90,
    400,
    'Choose 1 to 90 days.'
  )
  const item = {
    id: randomUUID(),
    author: field(data.author || 'Anonymous', 40),
    content: field(data.content, maxLength),
    expires: Date.now() + data.days * 86400000,
    owner: digest(token)
  }
  return { token, item }
}

function edit(posts, data) {
  if (data.action === 'post') {
    check(posts.length < 40, 409, 'Board full. Try again after a post expires.')
    const { token, item } = newItem(data, 2000)
    posts.unshift({ ...item, title: field(data.title, 100), likes: 0, comments: [] })
    return { token, id: item.id }
  }
  const post = posts.find((item) => item.id === data.post)
  check(post, 404, 'Post expired or unavailable.')
  if (data.action === 'like') {
    post.likes++
    return {}
  }
  if (data.action === 'comment') {
    check(post.comments.length < 12, 409, 'Comment limit reached.')
    const { token, item } = newItem(data, 500)
    item.expires = Math.min(item.expires, post.expires)
    post.comments.push(item)
    return { token, id: item.id }
  }
  check(data.action === 'delete', 400, 'Unknown operation.')
  const items = data.comment ? post.comments : posts
  const i = items.findIndex((item) => item.id === (data.comment || post.id))
  check(i >= 0, 404, 'Item unavailable.')
  check(
    typeof data.token === 'string' &&
      /^[a-f0-9]{64}$/.test(data.token) &&
      digest(data.token) === items[i].owner,
    403,
    'Deletion key required.'
  )
  items.splice(i, 1)
  return {}
}

export async function updateBoard(data) {
  const board = store('board')
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await board.getWithMetadata('posts', { type: 'json' })
    const posts = active(current?.data ?? [])
    if (!data && (!current || JSON.stringify(posts) === JSON.stringify(current.data))) return
    const result = data ? edit(posts, data) : undefined
    const saved = await board.setJSON(
      'posts',
      posts,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true }
    )
    if (saved.modified) return result
  }
  throw new HttpError(409, 'Board busy. Try again.')
}
