export const element = (id) => document.getElementById(id)
export const status = (message) => {
  element('status').textContent = message
}

export function action(button, handler) {
  return async (event) => {
    event.preventDefault()
    if (button.disabled) return
    button.disabled = true
    status('Working…')
    try {
      await handler()
      status('')
    } catch (error) {
      status(error.message || 'Operation failed.')
    } finally {
      button.disabled = false
    }
  }
}

export function submit(form, handler) {
  form.addEventListener('submit', action(form.querySelector('button'), handler))
}

export async function api(path, options) {
  const response = await fetch('/api/' + path, {
    ...options,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error'
  })
  if (!response.ok) {
    const message = (await response.json().catch(() => ({}))).error
    throw new Error(
      message ||
        (response.status === 429 ? 'Too many requests. Try again in a minute.' : 'Request failed.')
    )
  }
  return response
}

export function jsonPost(value) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value)
  }
}
