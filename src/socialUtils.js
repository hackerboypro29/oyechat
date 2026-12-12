// Utilidades de La Esquina 🌆 y Mi Tarima 🎤, sin React ni Supabase:
// leer #hashtags, @menciones y enlaces de un oye, el autocompletado
// mientras se escribe y las cuentas pequeñas del feed. Así se pueden
// probar solas con node, sin navegador.

// Un hashtag lleva de 2 a 40 letras (con acentos, claro), números o _,
// Igual que en el SQL, para que pantalla y base de datos coincidan. Una mención es el @usuario de
// OyeChat: 3-30 letras, números o _.
const TAG_BODY = String.raw`[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]{2,40}`
const TOKEN_RE = new RegExp(
  String.raw`https?:\/\/[^\s<>"']+|#${TAG_BODY}|@[A-Za-z0-9_]{3,30}`,
  'gu',
)
const TAG_RE = new RegExp(String.raw`^${TAG_BODY}$`, 'u')

// La llave de un hashtag en la base de datos: minúsculas y sin #.
// Los acentos se quedan: #Música y #música son el mismo tema.
export function normalizeTag(input = '') {
  return String(input).trim().replace(/^#+/, '').trim().toLowerCase()
}

export function isValidTag(input = '') {
  return TAG_RE.test(normalizeTag(input))
}

// Para buscar sin pelear con acentos ni mayúsculas: «musica» encuentra
// «Música». Solo para comparar; nunca se guarda así.
export function foldText(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

// La puntuación que cierra una frase no es parte del enlace, pero un
// paréntesis que el propio enlace abrió sí se queda.
function trimUrl(url) {
  let out = url
  for (;;) {
    const last = out[out.length - 1]
    if ('.,!?;:»'.includes(last)) { out = out.slice(0, -1); continue }
    if (last === ')' && (out.match(/\(/g) || []).length < (out.match(/\)/g) || []).length) {
      out = out.slice(0, -1); continue
    }
    if ((last === ']' && !out.includes('[')) || (last === '}' && !out.includes('{'))) {
      out = out.slice(0, -1); continue
    }
    return out
  }
}

// Parte el texto de un oye en pedazos seguros para pintar con React
// (nunca HTML crudo): texto, enlaces http(s), @menciones y #hashtags.
// Un @ o un # pegado a otra palabra (un email, a#b) no cuenta.
export function parsePostText(text = '') {
  const source = String(text)
  const parts = []
  let cursor = 0
  for (const match of source.matchAll(TOKEN_RE)) {
    const start = match.index
    let value = match[0]
    const before = start > 0 ? source[start - 1] : ''
    if ((value[0] === '@' || value[0] === '#') && /[\p{L}\p{N}_@#./]/u.test(before)) continue
    if (/^https?:/i.test(value) && /[\p{L}\p{N}]/u.test(before)) continue
    let part
    if (/^https?:/i.test(value)) {
      value = trimUrl(value)
      if (!/^https?:\/\/[^\s/]+/i.test(value)) continue
      part = { type: 'url', value, href: value }
    } else if (value[0] === '#') {
      // Un tema de más de 40 no se recorta a otro tema: no cuenta.
      if (/[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]/.test(source[start + value.length] || '')) continue
      part = { type: 'hashtag', value, tag: normalizeTag(value) }
    } else {
      // @usuario pegado a más letras de las que caben no es una mención.
      if (/[A-Za-z0-9_]/.test(source[start + value.length] || '')) continue
      part = { type: 'mention', value, username: value.slice(1) }
    }
    if (start > cursor) parts.push({ type: 'text', value: source.slice(cursor, start) })
    parts.push(part)
    cursor = start + value.length
  }
  if (cursor < source.length) parts.push({ type: 'text', value: source.slice(cursor) })
  return parts
}

export function extractHashtags(text = '') {
  return [...new Set(parsePostText(text).filter((p) => p.type === 'hashtag').map((p) => p.tag))]
}

export function extractMentions(text = '') {
  return [...new Set(parsePostText(text)
    .filter((p) => p.type === 'mention').map((p) => p.username.toLowerCase()))]
}

// Lo que se está escribiendo justo antes del cursor, si es un @ o un #
// a medias: para enseñar sugerencias mientras se escribe.
export function activeToken(text = '', cursor = String(text).length) {
  const upTo = String(text).slice(0, cursor)
  const match = upTo.match(/(^|[\s(¡¿"«])([@#])([\p{L}\p{N}_]*)$/u)
  if (!match) return null
  const start = upTo.length - match[2].length - match[3].length
  return {
    type: match[2] === '@' ? 'mention' : 'hashtag',
    query: match[3],
    start,
    end: cursor,
  }
}

// Cambia el pedazo a medias por la sugerencia elegida, con un espacio
// detrás para seguir escribiendo. Devuelve el texto y el cursor nuevo.
export function applySuggestion(text = '', token, replacement = '') {
  if (!token) return { text: String(text), cursor: String(text).length }
  const inserted = `${replacement} `
  const next = String(text).slice(0, token.start) + inserted + String(text).slice(token.end)
  return { text: next, cursor: token.start + inserted.length }
}

// La web de una tarima: solo http(s), y si la escriben sin esquema se
// le pone https. Cualquier otra cosa (javascript:, data:…) no pasa.
export function safeWebsite(input = '') {
  const raw = String(input).trim()
  if (!raw) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
  try {
    const url = new URL(withScheme)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null
    return url.href
  } catch {
    return null
  }
}

// «hace 5 min», «hace 3 h», o la fecha cuando ya no es de hoy.
export function relativeTime(iso, now = Date.now()) {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const seconds = Math.max(0, Math.floor((now - then) / 1000))
  if (seconds < 45) return 'ahora'
  if (seconds < 3600) return `hace ${Math.max(1, Math.round(seconds / 60))} min`
  if (seconds < 86400) return `hace ${Math.round(seconds / 3600)} h`
  if (seconds < 7 * 86400) return `hace ${Math.round(seconds / 86400)} d`
  const d = new Date(then)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString('es', sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' })
}

// 1234 → «1,2 mil». Para vistas y cuentas de la tarima.
export function shortCount(n = 0) {
  const value = Number(n) || 0
  if (value < 1000) return String(value)
  if (value < 1000000) return `${(value / 1000).toFixed(value < 10000 ? 1 : 0).replace('.', ',').replace(/,0$/, '')} mil`
  return `${(value / 1000000).toFixed(1).replace('.', ',').replace(/,0$/, '')} M`
}

// «Para ti», con honestidad: no hay una IA ni un algoritmo secreto.
// Lo reciente pesa más, la conversación suma y la gente y los temas
// que sigues suben un poco. Nada más.
export function feedScore(post, { likes = 0, ecos = 0, replies = 0, following = false, followedTag = false, mine = false, now = Date.now() } = {}) {
  const ageHours = Math.max(0, (now - new Date(post.created_at).getTime()) / 3600000)
  const recency = 100 / (1 + ageHours / 18) // a las 18 h vale la mitad
  return recency
    + likes * 3 + ecos * 4 + replies * 3
    + (following ? 25 : 0) + (followedTag ? 15 : 0) + (mine ? 5 : 0)
}

// Temas con más oyes en los últimos días; si la esquina está tranquila,
// se cuentan los oyes cargados enteros en vez de enseñar una lista vacía.
export function trendingTags(posts = [], postTags = [], { days = 7, now = Date.now(), limit = 8 } = {}) {
  const byId = new Map(posts.map((p) => [p.id, p]))
  const since = now - days * 86400000
  const count = (onlyRecent) => {
    const counts = new Map()
    for (const row of postTags) {
      const post = byId.get(row.post_id)
      if (!post || (onlyRecent && new Date(post.created_at).getTime() < since)) continue
      counts.set(row.tag, (counts.get(row.tag) || 0) + 1)
    }
    return counts
  }
  let counts = count(true)
  let recent = true
  if (!counts.size) { counts = count(false); recent = false }
  return [...counts.entries()]
    .map(([tag, n]) => ({ tag, n, recent }))
    .sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag))
    .slice(0, limit)
}

// El enlace compartido de un oye vive en el # de la dirección, que es
// lo único que GitHub Pages deja sin servidor: #oye=<id>
export function postIdFromHash(hash = '') {
  const match = String(hash).match(/^#oye=([0-9a-fA-F-]{36})$/)
  return match ? match[1] : null
}
