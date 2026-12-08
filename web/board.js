import { action, api, element, jsonPost, status, submit } from './ui.js'

const ownerKey = (id) => 'ciphare-delete-' + id
const postAction = async (data) => (await api('board', jsonPost(data))).json()
function node(tag, text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}

function control(parent, label, handler) {
  const button = node('button', label)
  button.type = 'button'
  button.addEventListener('click', action(button, handler))
  parent.append(button)
}

function deletion(parent, post, comment) {
  const id = comment || post
  const token = sessionStorage.getItem(ownerKey(id))
  if (!token) return
  control(parent, 'Delete ' + (comment ? 'reply' : 'post'), async () => {
    await postAction({ action: 'delete', token, post, comment })
    sessionStorage.removeItem(ownerKey(id))
    await refresh()
  })
}

async function publish(data) {
  const { id, token } = await postAction({
    ...data,
    author: element('alias').value.trim(),
    days: element('days').valueAsNumber
  })
  sessionStorage.setItem(ownerKey(id), token)
}

function render(post) {
  const article = document.createElement('article')
  article.append(
    node('h2', post.title),
    node('small', post.author + ' · Expires ' + new Date(post.expires).toLocaleDateString()),
    node('p', post.content)
  )
  control(article, 'Like · ' + post.likes, async () => {
    await postAction({ action: 'like', post: post.id })
    await refresh()
  })
  deletion(article, post.id)
  for (const comment of post.comments) {
    const reply = node('p', comment.author + ' · ' + comment.content)
    article.append(reply)
    deletion(article, post.id, comment.id)
  }
  const form = document.createElement('form')
  const label = node('label', 'Reply')
  const input = document.createElement('input')
  input.maxLength = 500
  input.required = true
  label.append(input)
  form.append(label, node('button', 'Publish reply'))
  submit(form, async () => {
    await publish({ action: 'comment', post: post.id, content: input.value })
    input.value = ''
    await refresh()
  })
  article.append(form)
  return article
}

async function refresh() {
  const posts = await (await api('board')).json()
  element('posts').replaceChildren(...posts.map(render))
  if (!posts.length) element('posts').append(node('p', 'No active posts.'))
}

export async function startBoard() {
  submit(element('post-form'), async () => {
    await publish({
      action: 'post',
      title: element('post-title').value,
      content: element('post-content').value
    })
    element('post-title').value = ''
    element('post-content').value = ''
    await refresh()
  })
  await refresh().catch((error) => status(error.message))
}
