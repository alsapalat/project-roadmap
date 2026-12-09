// Optional Google Drive sync. Uses Google Identity Services in the browser with the
// drive.file scope, so the app can only see the one file it creates itself.
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FILE = 'project-roadmap.json'
const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

let token = null
let tokenFor = null
let tokenExp = 0

function loadGis() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = resolve
    s.onerror = () => reject(new Error('Could not load Google sign-in'))
    document.head.appendChild(s)
  })
}

async function getToken(clientId) {
  if (token && tokenFor === clientId && Date.now() < tokenExp) return token
  await loadGis()
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error))
        token = r.access_token
        tokenFor = clientId
        tokenExp = Date.now() + (Number(r.expires_in) - 60) * 1000
        resolve(token)
      },
      error_callback: (e) => reject(new Error(e.message || e.type || 'Sign-in cancelled')),
    })
    client.requestAccessToken()
  })
}

async function api(url, t, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${t}` } })
  if (!r.ok) {
    const body = await r.json().catch(() => null)
    throw new Error(body?.error?.message || `Google Drive error ${r.status}`)
  }
  return r
}

async function findFile(t) {
  const q = encodeURIComponent(`name='${FILE}' and trashed=false`)
  const r = await api(`${FILES}?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`, t)
  return (await r.json()).files?.[0]
}

export async function saveToDrive(clientId, data) {
  const t = await getToken(clientId)
  const existing = await findFile(t)
  const meta = existing ? {} : { name: FILE, mimeType: 'application/json' }
  const form = new FormData()
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }))
  form.append('file', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  await api(`${UPLOAD}${existing ? '/' + existing.id : ''}?uploadType=multipart`, t, {
    method: existing ? 'PATCH' : 'POST',
    body: form,
  })
}

export async function loadFromDrive(clientId) {
  const t = await getToken(clientId)
  const existing = await findFile(t)
  if (!existing) throw new Error(`No ${FILE} saved in Drive by this app yet`)
  const r = await api(`${FILES}/${existing.id}?alt=media`, t)
  return r.json()
}
