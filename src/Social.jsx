// La Esquina 🌆, Mi Tarima 🎤 y los Avisos 🔔 de OyeChat.
//
// La parte de publicar de OyeChat, original y con su propio estilo
// morado y verde: los mensajes públicos son «oyes», compartirlos es
// hacerles «eco» y cada persona tiene su tarima. Sin embeds de
// PostgREST (cada tabla se pide aparte y se junta aquí), sin HTML
// crudo (el texto de un oye se pinta como pedazos de React) y con
// datos acotados: los 500 oyes más recientes y lo que cuelga de ellos.

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabaseClient'
import { UserName } from './AdminTools'
import {
  activeToken, applySuggestion, extractHashtags, feedScore, foldText,
  isValidTag, normalizeTag, parsePostText, postIdFromHash, relativeTime,
  safeWebsite, shortCount, trendingTags,
} from './socialUtils'

const EMOJIS = ['😀','😂','😍','🥰','😎','🤔','😴','🙌','👍','👏','🔥','❤️','💯','🎉','😢','😡','🙏','👀','💪','🌙','☀️','🍕','⚽','🎵','🎤','🌆','💜','✨']
const MAX_BODY = 1000
const MAX_IMAGE = 8 * 1024 * 1024
const POLL_DURATIONS = [
  ['1', '1 hora'], ['6', '6 horas'], ['24', '1 día'], ['72', '3 días'], ['168', '1 semana'],
]

const emptyData = () => ({
  posts: [], likes: [], reposts: [], bookmarks: [], postHashtags: [],
  myVotes: [], pollCounts: [], follows: [], hashtags: [], hashtagFollows: [],
  notifications: [],
})
const ROW_KEY = {
  posts: (r) => r.id,
  likes: (r) => `${r.post_id}|${r.user_id}`,
  reposts: (r) => `${r.post_id}|${r.user_id}`,
  bookmarks: (r) => `${r.post_id}|${r.user_id}`,
  postHashtags: (r) => `${r.post_id}|${r.tag}`,
  myVotes: (r) => `${r.post_id}|${r.user_id}`,
  pollCounts: (r) => `${r.post_id}|${r.option_index}`,
  follows: (r) => `${r.follower_id}|${r.following_id}`,
  hashtags: (r) => r.tag,
  hashtagFollows: (r) => `${r.user_id}|${r.tag}`,
  notifications: (r) => r.id,
}
// Junta dos cargas sin duplicar; la segunda manda (es la más fresca).
function mergeData(a, b) {
  const out = {}
  for (const key of Object.keys(ROW_KEY)) {
    const rows = new Map()
    for (const row of [...(a?.[key] || []), ...(b?.[key] || [])]) rows.set(ROW_KEY[key](row), row)
    out[key] = [...rows.values()]
  }
  return out
}
function groupBy(rows, keyOf) {
  const map = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(row)
  }
  return map
}
function isMissingSchema(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`
  return /42P01|PGRST205|PGRST202|does not exist|schema cache|Could not find the table/i.test(text)
}
function initials(name = '?') {
  return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}
export function SocialAvatar({ profile, size = 46 }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(profile?.display_name)}
    </span>
  )
}
function imageUrl(path) {
  return path ? supabase.storage.from('oye-social').getPublicUrl(path).data.publicUrl : ''
}
function checkImage(file) {
  if (!file) return ''
  if (!file.type?.startsWith('image/')) return 'Eso no es una imagen, boss. Elige una foto.'
  if (file.size > MAX_IMAGE) return 'La foto pesa más de 8 MB. Elige una más liviana.'
  return ''
}
async function uploadImage(bucket, userId, folder, file) {
  const ext = (file.name?.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const path = `${userId}/${folder}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await supabase.storage.from(bucket)
    .upload(path, file, { contentType: file.type || 'image/jpeg' })
  if (error) throw error
  return path
}

// Las filas que cuelgan de unos oyes, en tandas de 100 para que la
// dirección de la petición no se haga gigante con 500 ids.
async function rowsForPosts(table, ids, refine) {
  const chunks = []
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100))
  const results = await Promise.all(chunks.map((chunk) => {
    let query = supabase.from(table).select('*').in('post_id', chunk).limit(10000)
    if (refine) query = refine(query)
    return query
  }))
  const failed = results.find((r) => r.error)
  if (failed) throw failed.error
  return results.flatMap((r) => r.data || [])
}

async function fetchRelated(posts, userId) {
  const ids = posts.map((p) => p.id)
  if (!ids.length) return {}
  const pollIds = posts.filter((p) => p.poll_options?.length).map((p) => p.id)
  const [likes, reposts, bookmarks, postHashtags, myVotes, pollCounts] = await Promise.all([
    rowsForPosts('oye_post_likes', ids),
    rowsForPosts('oye_post_reposts', ids),
    rowsForPosts('oye_post_bookmarks', ids, (q) => q.eq('user_id', userId)),
    rowsForPosts('oye_post_hashtags', ids),
    rowsForPosts('oye_poll_votes', ids, (q) => q.eq('user_id', userId)),
    pollIds.length
      ? supabase.rpc('oye_poll_counts', { p_posts: pollIds }).then(({ data }) => data || [])
      : Promise.resolve([]),
  ])
  return { likes, reposts, bookmarks, postHashtags, myVotes, pollCounts }
}

// El texto de un oye: @menciones, #temas y enlaces que se pueden tocar,
// pintados como React. Lo que escriba la gente nunca se vuelve HTML.
function RichText({ text, ctx }) {
  return (
    <p className="oye-body">
      {parsePostText(text).map((part, i) => {
        if (part.type === 'url') {
          return <a key={i} className="oye-link" href={part.href} target="_blank" rel="noreferrer noopener">{part.value}</a>
        }
        if (part.type === 'hashtag') {
          return (
            <button key={i} type="button" className="oye-tag"
              onClick={() => ctx.navigate({ name: 'hashtag', tag: part.tag })}>{part.value}</button>
          )
        }
        if (part.type === 'mention') {
          const person = ctx.profileByUsername.get(part.username.toLowerCase())
          return person
            ? (
              <button key={i} type="button" className="oye-mention"
                onClick={() => ctx.navigate({ name: 'profile', userId: person.id })}>{part.value}</button>
            )
            : <span key={i} className="oye-mention-dead">{part.value}</span>
        }
        return <span key={i}>{part.value}</span>
      })}
    </p>
  )
}

function CreateHashtagModal({ ctx, initial = '', onClose, onCreated }) {
  const [name, setName] = useState(initial.replace(/^#+/, ''))
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    const clean = name.trim().replace(/^#+/, '').trim()
    if (!isValidTag(clean)) {
      return setMsg('El tema lleva de 2 a 40 letras (con acentos vale), números o _, sin espacios.')
    }
    setBusy(true)
    const { data, error } = await supabase.rpc('oye_create_hashtag',
      { p_tag: clean, p_description: description.trim() })
    setBusy(false)
    if (error) return setMsg(error.message)
    const tag = typeof data === 'string' && data ? data : normalizeTag(clean)
    await ctx.reload()
    ctx.notify(`Tema #${tag} listo 🏷️`)
    onCreated?.(tag)
    onClose()
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Crear tu tema 🏷️</h2>
        <p className="muted small-text" style={{ margin: 0 }}>
          Un hashtag tuyo, con su descripción. La gente lo puede seguir y
          publicar en él desde La Esquina.
        </p>
        {ctx.muted
          ? <p className="notice">🔇 Un admin te silenció: por ahora no puedes crear temas.</p>
          : (
            <>
              <label>Tema
                <input autoFocus value={name} maxLength={41} placeholder="#MiTema"
                  onChange={(e) => setName(e.target.value)} />
              </label>
              <label>Descripción (opcional)
                <textarea value={description} maxLength={240} rows={3}
                  placeholder="¿De qué va este tema?"
                  onChange={(e) => setDescription(e.target.value)} />
              </label>
            </>
          )}
        {msg && <p className="notice">{msg}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          {!ctx.muted && <button className="primary" disabled={busy}>{busy ? 'Creando…' : 'Crear tema'}</button>}
        </div>
      </form>
    </div>
  )
}

// La caja de publicar: sirve para un oye nuevo, una respuesta, una cita,
// tu tarima y la página de un tema. Foto, encuesta, emojis y
// sugerencias de @ y # mientras se escribe.
function Composer({
  ctx, initial = '', placeholder = 'Oye… ¿qué está pasando?', replyTo = null,
  quoteOf = null, submitLabel = 'Publicar oye', autoFocus = false, onDone,
}) {
  const [body, setBody] = useState(initial)
  const [cursor, setCursor] = useState(initial.length)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [pollOn, setPollOn] = useState(false)
  const [options, setOptions] = useState(['', ''])
  const [duration, setDuration] = useState('24')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [hashtagOpen, setHashtagOpen] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const textRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  if (ctx.muted) {
    return (
      <div className="oye-composer muted-box">
        🔇 Un admin te silenció en todo OyeChat: puedes mirar La Esquina,
        pero por ahora no publicar ni crear temas.
      </div>
    )
  }

  const token = activeToken(body, cursor)
  let suggestions = []
  if (token?.type === 'mention') {
    const q = foldText(token.query)
    suggestions = ctx.profiles
      .filter((p) => p.id !== ctx.user.id && !ctx.blockedIds.has(p.id))
      .filter((p) => !q || foldText(p.username).includes(q) || foldText(p.display_name).includes(q))
      .slice(0, 6)
      .map((p) => ({ key: p.id, insert: `@${p.username}`, label: `@${p.username}`, detail: p.display_name, profile: p }))
  } else if (token?.type === 'hashtag') {
    const q = foldText(token.query)
    suggestions = ctx.data.hashtags
      .filter((h) => !q || foldText(h.tag).includes(q) || foldText(h.display || '').includes(q))
      .slice(0, 6)
      .map((h) => ({ key: h.tag, insert: `#${h.display || h.tag}`, label: `#${h.display || h.tag}`, detail: h.description || 'tema de La Esquina' }))
  }

  function pick(suggestion) {
    const next = applySuggestion(body, token, suggestion.insert)
    setBody(next.text.slice(0, MAX_BODY)); setCursor(next.cursor)
    requestAnimationFrame(() => {
      textRef.current?.focus()
      textRef.current?.setSelectionRange(next.cursor, next.cursor)
    })
  }
  function chooseFile(chosen) {
    const problem = checkImage(chosen)
    if (problem) { setMsg(problem); return }
    setMsg(''); setFile(chosen || null)
    setPreview(chosen ? URL.createObjectURL(chosen) : '')
  }

  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    const text = body.trim()
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean)
    if (!text && !file) return setMsg('Escribe algo o pon una foto, mi hermano.')
    if (pollOn && !text) return setMsg('La encuesta necesita su pregunta.')
    if (pollOn && (cleanOptions.length < 2 || cleanOptions.length > 4)) {
      return setMsg('La encuesta lleva de 2 a 4 opciones.')
    }
    if (pollOn && new Set(cleanOptions.map(foldText)).size !== cleanOptions.length) {
      return setMsg('Las opciones de la encuesta no se pueden repetir.')
    }
    setBusy(true)
    let path = null
    try {
      if (file) path = await uploadImage('oye-social', ctx.user.id, 'posts/oye', file)
      const { data, error } = await supabase.from('oye_posts').insert({
        author_id: ctx.user.id,
        body: text.slice(0, MAX_BODY),
        image_path: path,
        reply_to: replyTo?.id || null,
        quote_of: quoteOf?.id || null,
        poll_options: pollOn ? cleanOptions : [],
        poll_ends_at: pollOn
          ? new Date(Date.now() + Number(duration) * 3600000).toISOString()
          : null,
      }).select().single()
      if (error) throw error
      setBody(''); setCursor(0); setFile(null); setPreview('')
      setPollOn(false); setOptions(['', '']); setEmojiOpen(false)
      await ctx.reload()
      onDone?.(data)
    } catch (error) {
      if (path) supabase.storage.from('oye-social').remove([path]).then(() => {})
      setMsg(error?.message || String(error))
    } finally {
      setBusy(false)
    }
  }

  const left = MAX_BODY - body.length
  return (
    <form className="oye-composer" onSubmit={submit}>
      <div className="oye-composer-top">
        <SocialAvatar profile={ctx.profile} size={44} />
        <div className="oye-composer-write">
          <textarea
            ref={textRef} rows={3} maxLength={MAX_BODY} autoFocus={autoFocus}
            placeholder={placeholder} value={body}
            onChange={(e) => { setBody(e.target.value); setCursor(e.target.selectionStart) }}
            onSelect={(e) => setCursor(e.target.selectionStart)}
            onClick={(e) => setCursor(e.target.selectionStart)}
          />
          {token && (suggestions.length > 0 || (token.type === 'hashtag' && isValidTag(token.query))) && (
            <div className="oye-suggestions">
              {suggestions.map((s) => (
                <button key={s.key} type="button" onMouseDown={(e) => { e.preventDefault(); pick(s) }}>
                  {s.profile && <SocialAvatar profile={s.profile} size={30} />}
                  <span><b>{s.label}</b><small>{s.detail}</small></span>
                </button>
              ))}
              {token.type === 'hashtag' && isValidTag(token.query)
                && !ctx.hashtagsByTag.has(normalizeTag(token.query)) && (
                <button type="button" onMouseDown={(e) => { e.preventDefault(); setHashtagOpen(token.query) }}>
                  <span><b>🏷️ Crear #{token.query}</b><small>tema nuevo, tuyo</small></span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {preview && (
        <div className="oye-preview">
          <img src={preview} alt="Foto que vas a publicar" />
          <button type="button" title="Quitar la foto" onClick={() => chooseFile(null)}>✕</button>
        </div>
      )}

      {pollOn && (
        <div className="oye-poll-form">
          <b>📊 Tu encuesta</b>
          {options.map((option, i) => (
            <div key={i} className="oye-poll-option-row">
              <input value={option} maxLength={80} placeholder={`Opción ${i + 1}`}
                onChange={(e) => setOptions(options.map((o, j) => (j === i ? e.target.value : o)))} />
              {options.length > 2 && (
                <button type="button" title="Quitar opción"
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}>✕</button>
              )}
            </div>
          ))}
          <div className="oye-poll-form-row">
            {options.length < 4 && (
              <button type="button" className="ghost small" onClick={() => setOptions([...options, ''])}>
                + Opción
              </button>
            )}
            <label className="oye-poll-duration">Dura
              <select value={duration} onChange={(e) => setDuration(e.target.value)}>
                {POLL_DURATIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}

      {emojiOpen && (
        <div className="oye-emojis">
          {EMOJIS.map((emoji) => (
            <button key={emoji} type="button" onClick={() => {
              const next = (body.slice(0, cursor) + emoji + body.slice(cursor)).slice(0, MAX_BODY)
              setBody(next); setCursor(cursor + emoji.length); textRef.current?.focus()
            }}>{emoji}</button>
          ))}
        </div>
      )}
      {msg && <p className="notice">{msg}</p>}

      <div className="oye-composer-tools">
        <button type="button" title="Foto (hasta 8 MB)" onClick={() => fileRef.current?.click()}>📷</button>
        <input ref={fileRef} type="file" accept="image/*" hidden
          onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" title="Encuesta" className={pollOn ? 'on' : ''}
          onClick={() => setPollOn(!pollOn)}>📊</button>
        <button type="button" title="Emojis" className={emojiOpen ? 'on' : ''}
          onClick={() => setEmojiOpen(!emojiOpen)}>😀</button>
        <button type="button" className="oye-create-tag" title="Crear un hashtag tuyo"
          onClick={() => setHashtagOpen('')}>🏷️ Crear hashtag</button>
        <span className="rail-spacer" />
        <small className={left < 60 ? 'oye-left low' : 'oye-left'}>{left}</small>
        <button className="primary small oye-publish" disabled={busy || (!body.trim() && !file)}>
          {busy ? 'Publicando…' : submitLabel}
        </button>
      </div>

      {hashtagOpen !== null && (
        <CreateHashtagModal ctx={ctx} initial={hashtagOpen} onClose={() => setHashtagOpen(null)}
          onCreated={(tag) => {
            if (!extractHashtags(body).includes(tag)) {
              setBody((b) => `${b}${b && !b.endsWith(' ') ? ' ' : ''}#${tag} `.slice(0, MAX_BODY))
            }
          }} />
      )}
    </form>
  )
}

function Poll({ ctx, post }) {
  const options = post.poll_options || []
  const counts = ctx.pollCountsByPost.get(post.id) || []
  const votesFor = (i) => Number(counts.find((c) => c.option_index === i)?.votes) || 0
  const total = options.reduce((sum, _o, i) => sum + votesFor(i), 0)
  const mine = ctx.data.myVotes.find((v) => v.post_id === post.id)
  const ended = post.poll_ends_at && new Date(post.poll_ends_at).getTime() <= Date.now()
  const showResults = Boolean(mine || ended)
  if (!options.length) return null
  return (
    <div className="oye-poll">
      {options.map((option, i) => {
        const pct = total ? Math.round((votesFor(i) / total) * 100) : 0
        return (
          <button key={i} type="button" disabled={ended}
            className={`oye-poll-option ${mine?.option_index === i ? 'mine' : ''}`}
            title={ended ? 'La encuesta ya cerró' : mine ? 'Toca para cambiar tu voto' : 'Votar'}
            onClick={() => ctx.vote(post, i)}>
            {showResults && <i style={{ width: `${pct}%` }} />}
            <span>{mine?.option_index === i ? '✓ ' : ''}{option}</span>
            {showResults && <b>{pct}%</b>}
          </button>
        )
      })}
      <small>
        📊 {total} {total === 1 ? 'voto' : 'votos'}
        {ended ? ' · encuesta cerrada' : post.poll_ends_at ? ` · cierra el ${new Date(post.poll_ends_at).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
        {!ended && mine ? ' · puedes cambiar tu voto' : ''}
      </small>
    </div>
  )
}

// El oye citado, en su cajita. Tocar la cajita abre su hilo.
function QuotedPost({ ctx, postId }) {
  const post = ctx.postsById.get(postId)
  if (!post) return <div className="oye-quoted gone">Este oye ya no está disponible.</div>
  const author = ctx.profileById[post.author_id]
  return (
    <div className="oye-quoted" role="button" tabIndex={0}
      onClick={() => ctx.navigate({ name: 'thread', postId: post.id })}
      onKeyDown={(e) => { if (e.key === 'Enter') ctx.navigate({ name: 'thread', postId: post.id }) }}>
      <div className="oye-quoted-head">
        <SocialAvatar profile={author} size={26} />
        <b><UserName profile={author} adminsById={ctx.adminsById} /></b>
        <small>@{author?.username || '…'} · {relativeTime(post.created_at)}</small>
      </div>
      {post.body && <RichText text={post.body} ctx={ctx} />}
      {post.image_path && <img className="oye-quoted-img" src={imageUrl(post.image_path)} alt="" loading="lazy" />}
      {post.poll_options?.length > 0 && <small>📊 Encuesta de {post.poll_options.length} opciones</small>}
    </div>
  )
}

function PostCard({ ctx, post, echoBy = null, showPinned = false, highlighted = false }) {
  const [menu, setMenu] = useState(false)
  const author = ctx.profileById[post.author_id]
  const mine = post.author_id === ctx.user.id
  const likes = ctx.likesByPost.get(post.id) || []
  const ecos = ctx.repostsByPost.get(post.id) || []
  const replies = ctx.repliesByPost.get(post.id) || []
  const iLike = likes.some((r) => r.user_id === ctx.user.id)
  const iEcho = ecos.some((r) => r.user_id === ctx.user.id)
  const saved = (ctx.bookmarksByPost.get(post.id) || []).some((r) => r.user_id === ctx.user.id)
  const parent = post.reply_to ? ctx.postsById.get(post.reply_to) : null

  // Una vista por sesión y por persona que lo ve, no por recarga.
  useEffect(() => { if (!mine) ctx.queueView(post.id) }, [post.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const openProfile = () => author && ctx.navigate({ name: 'profile', userId: author.id })
  return (
    <article className={`oye-card ${highlighted ? 'highlighted' : ''}`}>
      {echoBy && (
        <button type="button" className="oye-echo-note"
          onClick={() => ctx.navigate({ name: 'profile', userId: echoBy.id })}>
          🔁 <UserName profile={echoBy} adminsById={ctx.adminsById} /> le hizo eco
        </button>
      )}
      {showPinned && post.pinned && <div className="oye-pin-note">📌 Oye fijado en la tarima</div>}
      <div className="oye-card-row">
        <button type="button" className="oye-avatar-btn" onClick={openProfile} title="Ver su tarima">
          <SocialAvatar profile={author} size={48} />
        </button>
        <div className="oye-card-main">
          <div className="oye-card-head">
            <button type="button" className="oye-author" onClick={openProfile}>
              <b><UserName profile={author} adminsById={ctx.adminsById} /></b>
              <small>@{author?.username || '…'}</small>
            </button>
            <small className="oye-when" title={new Date(post.created_at).toLocaleString('es')}>
              · {relativeTime(post.created_at)}{post.edited_at ? ' · editado' : ''}
            </small>
            <span className="rail-spacer" />
            <div className="oye-menu-wrap">
              <button type="button" className="oye-menu-btn" title="Más opciones"
                aria-label="Más opciones del oye" onClick={() => setMenu(!menu)}>⋯</button>
              {menu && (
                <div className="oye-menu" onMouseLeave={() => setMenu(false)}>
                  {mine && (
                    <>
                      <button type="button" onClick={() => { setMenu(false); ctx.pin(post) }}>
                        {post.pinned ? '📌 Quitar de arriba' : '📌 Fijar en mi tarima'}
                      </button>
                      <button type="button" onClick={() => { setMenu(false); ctx.setEditing(post) }}>✏️ Editar</button>
                      <button type="button" className="danger-text"
                        onClick={() => { setMenu(false); ctx.remove(post) }}>🗑️ Borrar mi oye</button>
                    </>
                  )}
                  {!mine && (
                    <button type="button" onClick={() => { setMenu(false); ctx.setReporting(post) }}>
                      🚩 Reportar
                    </button>
                  )}
                  {!mine && ctx.canDelete && (
                    <button type="button" className="danger-text"
                      onClick={() => { setMenu(false); ctx.remove(post, true) }}>👑 Borrar (admin)</button>
                  )}
                  <button type="button" onClick={() => { setMenu(false); ctx.share(post) }}>🔗 Copiar enlace</button>
                </div>
              )}
            </div>
          </div>

          {post.reply_to && (
            <button type="button" className="oye-reply-note"
              onClick={() => ctx.navigate({ name: 'thread', postId: post.reply_to })}>
              ↩️ En respuesta a {parent ? `@${ctx.profileById[parent.author_id]?.username || '…'}` : 'un oye'}
            </button>
          )}
          {post.body && <RichText text={post.body} ctx={ctx} />}
          {post.image_path && (
            <a href={imageUrl(post.image_path)} target="_blank" rel="noreferrer noopener">
              <img className="oye-img" src={imageUrl(post.image_path)} alt="Foto del oye" loading="lazy" />
            </a>
          )}
          <Poll ctx={ctx} post={post} />
          {post.quote_of && <QuotedPost ctx={ctx} postId={post.quote_of} />}

          <div className="oye-actions">
            <button type="button" title="Responder y ver el hilo"
              onClick={() => ctx.navigate({ name: 'thread', postId: post.id })}>
              💬 <span>{replies.length || ''}</span>
            </button>
            <button type="button" className={iEcho ? 'on eco' : ''} title={iEcho ? 'Quitar tu eco' : 'Hacerle eco'}
              onClick={() => ctx.toggleEco(post)}>
              🔁 <span>{ecos.length || ''}</span>
            </button>
            <button type="button" title="Citar este oye con lo tuyo" onClick={() => ctx.setQuoting(post)}>
              ❝
            </button>
            <button type="button" className={iLike ? 'on like' : ''} title={iLike ? 'Quitar tu me gusta' : 'Me gusta'}
              onClick={() => ctx.toggleLike(post)}>
              {iLike ? '❤️' : '🤍'} <span>{likes.length || ''}</span>
            </button>
            <span className="oye-views" title="Vistas">👁️ {shortCount(post.views || 0)}</span>
            <button type="button" className={saved ? 'on saved' : ''} title={saved ? 'Quitar de guardados' : 'Guardar'}
              onClick={() => ctx.toggleBookmark(post)}>
              🔖
            </button>
            <button type="button" title="Compartir: copiar el enlace" onClick={() => ctx.share(post)}>↗️</button>
          </div>
        </div>
      </div>
    </article>
  )
}

function PostList({ ctx, entries, empty }) {
  if (!entries.length) return <div className="empty social-empty"><p>{empty}</p></div>
  return (
    <div className="oye-list">
      {entries.slice(0, 150).map((entry) => (
        <PostCard key={entry.key} ctx={ctx} post={entry.post}
          echoBy={entry.echoBy || null} showPinned={entry.showPinned} />
      ))}
      {entries.length > 150 && (
        <p className="muted small-text pad">Te enseño los primeros 150 de esta lista.</p>
      )}
    </div>
  )
}
const entryOf = (post, extra = {}) => ({ key: post.id, post, ...extra })

function FollowButton({ ctx, person, big = false }) {
  if (!person || person.id === ctx.user.id) return null
  const following = ctx.followingIds.has(person.id)
  return (
    <button type="button" className={`${following ? 'ghost' : 'primary'} ${big ? '' : 'small'}`}
      onClick={() => ctx.toggleFollow(person)}>
      {following ? 'Siguiendo ✓' : 'Seguir'}
    </button>
  )
}

function PersonRow({ ctx, person, note = '' }) {
  if (!person) return null
  return (
    <div className="social-person">
      <button type="button" className="social-person-main"
        onClick={() => ctx.navigate({ name: 'profile', userId: person.id })}>
        <SocialAvatar profile={person} size={46} />
        <span className="conv-main">
          <b><UserName profile={person} adminsById={ctx.adminsById} /></b>
          <small>@{person.username}{note ? ` · ${note}` : person.bio ? ` · ${person.bio}` : ''}</small>
        </span>
      </button>
      <FollowButton ctx={ctx} person={person} />
    </div>
  )
}

function HashtagRow({ ctx, tag, n }) {
  const row = ctx.hashtagsByTag.get(tag)
  return (
    <button type="button" className="social-trend"
      onClick={() => ctx.navigate({ name: 'hashtag', tag })}>
      <span className="conv-main">
        <b>#{row?.display || tag}</b>
        <small>
          {n != null ? `${n} ${n === 1 ? 'oye' : 'oyes'}` : ''}
          {row?.description ? `${n != null ? ' · ' : ''}${row.description}` : ''}
        </small>
      </span>
      {ctx.followedTags.has(tag) && <small className="social-following-tag">siguiendo</small>}
    </button>
  )
}

function BackHead({ ctx, title, subtitle, children }) {
  return (
    <header className="social-head">
      <button type="button" className="social-back" title="Volver" onClick={ctx.back}>‹</button>
      <span className="conv-main">
        <h1>{title}</h1>
        {subtitle && <small>{subtitle}</small>}
      </span>
      {children}
    </header>
  )
}

// 🎤 La tarima de una persona: portada, foto, quién es, sus cuentas y
// sus oyes. La tuya además se edita y se publica desde ahí mismo.
function ProfileView({ ctx, userId }) {
  const [tab, setTab] = useState('oyes')
  const [listKind, setListKind] = useState(null)
  const [exactOyes, setExactOyes] = useState(null)
  const person = ctx.profileById[userId]

  useEffect(() => {
    let alive = true
    supabase.from('oye_posts').select('id', { count: 'exact', head: true })
      .eq('author_id', userId).is('deleted_at', null)
      .then(({ count, error }) => { if (alive && !error) setExactOyes(count) })
    return () => { alive = false }
  }, [userId, ctx.data.posts.length])

  if (!person) {
    return (
      <>
        <BackHead ctx={ctx} title="🎤 Tarima" />
        <div className="empty social-empty"><p>Esta tarima no está en el directorio cargado.</p></div>
      </>
    )
  }

  const mine = person.id === ctx.user.id
  const followers = ctx.data.follows.filter((f) => f.following_id === person.id)
  const following = ctx.data.follows.filter((f) => f.follower_id === person.id)
  const own = ctx.data.posts.filter((p) => p.author_id === person.id)
  const createdTags = ctx.data.hashtags.filter((h) => h.created_by === person.id)
  const website = safeWebsite(person.website || '')
  const byDate = (a, b) => new Date(b.post.created_at) - new Date(a.post.created_at)

  if (listKind) {
    const ids = listKind === 'seguidores'
      ? followers.map((f) => f.follower_id)
      : following.map((f) => f.following_id)
    const people = ids.map((id) => ctx.profileById[id]).filter(Boolean)
    return (
      <>
        <header className="social-head">
          <button type="button" className="social-back" title="Volver a la tarima"
            onClick={() => setListKind(null)}>‹</button>
          <span className="conv-main">
            <h1>{listKind === 'seguidores' ? 'Seguidores' : 'Siguiendo'}</h1>
            <small>@{person.username}</small>
          </span>
        </header>
        <div className="social-tabs">
          {[['seguidores', `Seguidores (${followers.length})`], ['siguiendo', `Siguiendo (${following.length})`]]
            .map(([key, label]) => (
              <button key={key} type="button" className={listKind === key ? 'on' : ''}
                onClick={() => setListKind(key)}>{label}</button>
            ))}
        </div>
        {!people.length
          ? <div className="empty social-empty"><p>{listKind === 'seguidores' ? 'Todavía nadie por aquí. Un buen oye lo arregla 🎤' : 'Todavía no sigue a nadie.'}</p></div>
          : <div className="social-people">{people.map((p) => <PersonRow key={p.id} ctx={ctx} person={p} />)}</div>}
      </>
    )
  }

  let entries = []
  let empty = 'Todavía no hay oyes aquí.'
  if (tab === 'oyes') {
    const ecos = ctx.data.reposts
      .filter((r) => r.user_id === person.id && ctx.postsById.has(r.post_id))
      .map((r) => ({
        key: `eco-${r.post_id}`, post: ctx.postsById.get(r.post_id),
        echoBy: person, date: r.created_at,
      }))
    entries = [
      ...own.filter((p) => !p.reply_to).map((p) => entryOf(p, { date: p.created_at, showPinned: true })),
      ...ecos,
    ].sort((a, b) => Boolean(b.post.pinned && !b.echoBy) - Boolean(a.post.pinned && !a.echoBy)
      || new Date(b.date) - new Date(a.date))
    empty = mine ? 'Tu tarima está esperando tu primer oye 🎤' : 'Todavía no ha publicado oyes.'
  } else if (tab === 'respuestas') {
    entries = own.filter((p) => p.reply_to).map((p) => entryOf(p)).sort(byDate)
    empty = 'Sin respuestas todavía.'
  } else if (tab === 'fotos') {
    entries = own.filter((p) => p.image_path).map((p) => entryOf(p)).sort(byDate)
    empty = 'Sin fotos todavía 📷'
  } else if (tab === 'megusta') {
    entries = ctx.data.likes
      .filter((r) => r.user_id === person.id && ctx.postsById.has(r.post_id))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((r) => entryOf(ctx.postsById.get(r.post_id)))
    empty = 'Todavía no le ha dado me gusta a ningún oye de los recientes.'
  } else if (tab === 'guardados') {
    entries = ctx.data.bookmarks
      .filter((r) => r.user_id === ctx.user.id && ctx.postsById.has(r.post_id))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((r) => entryOf(ctx.postsById.get(r.post_id)))
    empty = 'No has guardado oyes todavía. Toca 🔖 en uno y queda aquí, solo para ti.'
  }

  const tabs = [
    ['oyes', 'Oyes'], ['respuestas', 'Respuestas'], ['fotos', 'Fotos'],
    ['megusta', 'Me gusta'], ...(mine ? [['guardados', 'Guardados 🔖']] : []),
  ]

  return (
    <>
      <BackHead ctx={ctx}
        title={mine ? '🎤 Mi Tarima' : <>🎤 Tarima de <UserName profile={person} adminsById={ctx.adminsById} /></>}
        subtitle={`${shortCount(exactOyes ?? own.length)} oyes`} />
      <div className="tarima">
        <div className="tarima-banner">
          {person.banner_url
            ? <img src={person.banner_url} alt="" />
            : <span className="tarima-banner-mark" aria-hidden="true">🎤</span>}
        </div>
        <div className="tarima-body">
          <div className="tarima-top">
            <span className="tarima-avatar"><SocialAvatar profile={person} size={104} /></span>
            <span className="rail-spacer" />
            {mine ? (
              <span className="tarima-actions">
                <button type="button" className="ghost small" onClick={() => ctx.openHashtagCreator()}>
                  🏷️ Crear hashtag
                </button>
                <button type="button" className="primary small" onClick={() => ctx.setEditProfile(true)}>
                  ✏️ Editar mi tarima
                </button>
              </span>
            ) : (
              <span className="tarima-actions">
                <button type="button" className="ghost small" onClick={() => ctx.startDirect(person.id)}>
                  💬 Mensaje
                </button>
                <FollowButton ctx={ctx} person={person} big />
              </span>
            )}
          </div>
          <h2 className="tarima-name"><UserName profile={person} adminsById={ctx.adminsById} /></h2>
          <small className="tarima-user">
            @{person.username}
            {!mine && ctx.data.follows.some((f) => f.follower_id === person.id && f.following_id === ctx.user.id)
              ? ' · te sigue' : ''}
          </small>
          {person.bio && <p className="tarima-bio">{person.bio}</p>}
          <div className="tarima-facts">
            {person.location && <span>📍 {person.location}</span>}
            {website && (
              <a href={website} target="_blank" rel="noreferrer noopener">
                🔗 {website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </a>
            )}
            {person.created_at && (
              <span>🎂 En OyeChat desde {new Date(person.created_at)
                .toLocaleDateString('es', { month: 'long', year: 'numeric' })}</span>
            )}
          </div>
          <div className="tarima-counts">
            <span><b>{shortCount(exactOyes ?? own.length)}</b> <small>oyes</small></span>
            <button type="button" onClick={() => setListKind('siguiendo')}>
              <b>{shortCount(following.length)}</b> <small>siguiendo</small>
            </button>
            <button type="button" onClick={() => setListKind('seguidores')}>
              <b>{shortCount(followers.length)}</b> <small>seguidores</small>
            </button>
          </div>
          {createdTags.length > 0 && (
            <div className="tarima-tags">
              <small>{mine ? '🏷️ Tus temas:' : '🏷️ Temas que creó:'}</small>
              {createdTags.map((h) => (
                <button key={h.tag} type="button"
                  onClick={() => ctx.navigate({ name: 'hashtag', tag: h.tag })}>
                  #{h.display || h.tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {mine && (
        <Composer ctx={ctx} placeholder="🎤 Tu tarima, tu micrófono. ¿Qué dices?"
          submitLabel="Publicar oye" />
      )}

      <div className="social-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'on' : ''}
            onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <PostList ctx={ctx} entries={entries} empty={empty} />
    </>
  )
}

function HashtagView({ ctx, tag }) {
  const row = ctx.hashtagsByTag.get(tag)
  const posts = ctx.data.posts
    .filter((p) => ctx.tagsByPost.get(p.id)?.has(tag))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const followers = ctx.data.hashtagFollows.filter((f) => f.tag === tag).length
  const creator = row?.created_by ? ctx.profileById[row.created_by] : null
  const following = ctx.followedTags.has(tag)
  return (
    <>
      <BackHead ctx={ctx} title={`🏷️ #${row?.display || tag}`}
        subtitle={`${posts.length} oyes recientes · ${followers} ${followers === 1 ? 'persona lo sigue' : 'personas lo siguen'}`} />
      <div className="social-hero">
        <p>{row?.description || 'Un tema de La Esquina, todavía sin descripción.'}</p>
        <div className="social-hero-row">
          {creator && (
            <button type="button" className="social-creator"
              onClick={() => ctx.navigate({ name: 'profile', userId: creator.id })}>
              Lo creó <b><UserName profile={creator} adminsById={ctx.adminsById} /></b> @{creator.username}
            </button>
          )}
          <span className="rail-spacer" />
          {row
            ? (
              <button type="button" className={following ? 'ghost small' : 'primary small'}
                onClick={() => ctx.toggleHashtagFollow(tag)}>
                {following ? 'Siguiendo el tema ✓' : 'Seguir el tema'}
              </button>
            )
            : (
              <button type="button" className="primary small"
                onClick={() => ctx.openHashtagCreator(tag)}>🏷️ Crear este tema</button>
            )}
        </div>
      </div>
      <Composer key={tag} ctx={ctx} initial={`#${row?.display || tag} `}
        placeholder={`Publica en #${row?.display || tag}…`} />
      <PostList ctx={ctx} entries={posts.map((p) => entryOf(p))}
        empty="Todavía no hay oyes recientes en este tema. El primero puede ser el tuyo 🏷️" />
    </>
  )
}

function ThreadView({ ctx, postId }) {
  const post = ctx.postsById.get(postId)
  if (!post) {
    return (
      <>
        <BackHead ctx={ctx} title="💬 Hilo" />
        <div className="empty social-empty">
          <p>Buscando este oye… si fue borrado, o es de alguien bloqueado, no va a aparecer.</p>
          <button type="button" className="primary" onClick={() => ctx.navigate({ name: 'feed' })}>
            Ir a La Esquina 🌆
          </button>
        </div>
      </>
    )
  }
  const ancestors = []
  const seen = new Set([post.id])
  let parentId = post.reply_to
  while (parentId && !seen.has(parentId) && ctx.postsById.has(parentId)) {
    const parent = ctx.postsById.get(parentId)
    ancestors.unshift(parent); seen.add(parent.id); parentId = parent.reply_to
  }
  const replies = [...(ctx.repliesByPost.get(post.id) || [])]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  return (
    <>
      <BackHead ctx={ctx} title="💬 Hilo"
        subtitle={`${replies.length} ${replies.length === 1 ? 'respuesta' : 'respuestas'}`} />
      {ancestors.length > 0 && (
        <div className="oye-ancestors">
          {ancestors.map((p) => <PostCard key={p.id} ctx={ctx} post={p} />)}
        </div>
      )}
      <PostCard ctx={ctx} post={post} highlighted />
      <Composer key={`reply-${post.id}`} ctx={ctx} replyTo={post}
        placeholder={`Responde a @${ctx.profileById[post.author_id]?.username || '…'}…`}
        submitLabel="Responder" />
      <h3 className="section social-section">Respuestas</h3>
      <PostList ctx={ctx} entries={replies.map((p) => entryOf(p))}
        empty="Nadie ha respondido todavía. Rompe el hielo 👋" />
    </>
  )
}

const AVISO_TEXT = {
  mention: ['📣', 'te mencionó en un oye'],
  like: ['❤️', 'le dio me gusta a tu oye'],
  reply: ['💬', 'respondió a tu oye'],
  quote: ['❝', 'citó tu oye'],
  repost: ['🔁', 'le hizo eco a tu oye'],
  follow: ['🎤', 'empezó a seguir tu tarima'],
}

function AvisosView({ ctx }) {
  const rows = [...ctx.data.notifications]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const unread = rows.filter((n) => !n.read_at).length
  return (
    <>
      <header className="social-head">
        <span className="conv-main">
          <h1>🔔 Avisos</h1>
          <small>{unread ? `${unread} sin leer` : 'Todo leído, boss'}</small>
        </span>
        {unread > 0 && (
          <button type="button" className="ghost small" onClick={ctx.markAllRead}>
            Marcar todo leído
          </button>
        )}
      </header>
      {!rows.length && (
        <div className="empty social-empty">
          <p>Todavía no hay avisos. Cuando alguien te mencione, te responda,
            te haga eco o te siga, suena aquí 🔔</p>
        </div>
      )}
      <div className="social-avisos">
        {rows.map((n) => {
          const actor = ctx.profileById[n.actor_id]
          const [icon, text] = AVISO_TEXT[n.type] || ['🔔', 'hizo algo en La Esquina']
          const post = n.post_id ? ctx.postsById.get(n.post_id) : null
          return (
            <button key={n.id} type="button" className={`social-aviso ${n.read_at ? '' : 'unread'}`}
              onClick={() => ctx.openNotification(n)}>
              <span className="social-aviso-icon">{icon}</span>
              <SocialAvatar profile={actor} size={42} />
              <span className="conv-main">
                <span className="social-aviso-line">
                  <b><UserName profile={actor} adminsById={ctx.adminsById} /></b> {text}
                  {n.tag ? <> en <b>#{ctx.hashtagsByTag.get(n.tag)?.display || n.tag}</b></> : ''}
                </span>
                {post?.body && <small className="social-aviso-post">“{post.body.slice(0, 140)}”</small>}
                <small>{relativeTime(n.created_at)}</small>
              </span>
              {!n.read_at && <i className="social-aviso-dot" />}
            </button>
          )
        })}
      </div>
    </>
  )
}

function EditPostModal({ ctx, post, onClose }) {
  const [body, setBody] = useState(post.body || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    if (!body.trim() && !post.image_path) return setMsg('El oye no puede quedar vacío.')
    setBusy(true)
    // Solo el texto: la foto, la encuesta y la fecha se quedan como están.
    const { error } = await supabase.from('oye_posts')
      .update({ body: body.trim().slice(0, MAX_BODY) }).eq('id', post.id)
    setBusy(false)
    if (error) return setMsg(error.message)
    await ctx.reload(); ctx.notify('Oye editado ✏️'); onClose()
  }
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>✏️ Editar tu oye</h2>
        {ctx.muted
          ? <p className="notice">🔇 Un admin te silenció: por ahora no puedes editar oyes.</p>
          : (
            <>
              <textarea autoFocus rows={5} maxLength={MAX_BODY} value={body}
                onChange={(e) => setBody(e.target.value)} />
              <small>{MAX_BODY - body.length} caracteres · se verá «editado»</small>
            </>
          )}
        {msg && <p className="notice">{msg}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          {!ctx.muted && <button className="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>}
        </div>
      </form>
    </div>
  )
}

function ReportModal({ ctx, post, onClose }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    if (!reason.trim()) return setMsg('Cuéntales cortito qué pasó, boss.')
    setBusy(true)
    const { error } = await supabase.from('oye_post_reports').insert({
      post_id: post.id, reporter_id: ctx.user.id, reason: reason.trim().slice(0, 300),
    })
    setBusy(false)
    if (error) {
      if (error.code === '23505') { ctx.notify('Ya habías reportado este oye 🚩'); return onClose() }
      return setMsg(error.message)
    }
    ctx.notify('Reporte enviado a los admins 🚩 Gracias por cuidar la esquina.')
    onClose()
  }
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>🚩 Reportar este oye</h2>
        <p className="muted small-text" style={{ margin: 0 }}>
          Solo lo ven los admins. La otra persona no sabe que fuiste tú.
        </p>
        <label>¿Qué pasó?
          <textarea autoFocus rows={4} maxLength={300} value={reason}
            placeholder="Cuéntalo corto y claro…"
            onChange={(e) => setReason(e.target.value)} />
        </label>
        {msg && <p className="notice">{msg}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar reporte'}</button>
        </div>
      </form>
    </div>
  )
}

function EditProfileModal({ ctx, onClose }) {
  const me = ctx.profile
  const [name, setName] = useState(me.display_name || '')
  const [bio, setBio] = useState(me.bio || '')
  const [location, setLocation] = useState(me.location || '')
  const [website, setWebsite] = useState(me.website || '')
  const [avatarFile, setAvatarFile] = useState(null)
  const [bannerFile, setBannerFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    const problem = checkImage(avatarFile) || checkImage(bannerFile)
    if (problem) return setMsg(problem)
    if (website.trim() && !safeWebsite(website)) {
      return setMsg('Esa web no se ve bien. Escríbela como tusitio.com o https://tusitio.com')
    }
    setBusy(true)
    try {
      const patch = {
        display_name: name.trim() || me.display_name,
        bio: bio.trim(),
        location: location.trim(),
        website: website.trim(),
      }
      if (avatarFile) {
        const path = await uploadImage('oye-avatars', ctx.user.id, 'avatar', avatarFile)
        patch.avatar_url = supabase.storage.from('oye-avatars').getPublicUrl(path).data.publicUrl
      }
      if (bannerFile) {
        const path = await uploadImage('oye-social', ctx.user.id, 'banner', bannerFile)
        patch.banner_url = supabase.storage.from('oye-social').getPublicUrl(path).data.publicUrl
      }
      const { data, error } = await supabase.from('oye_profiles')
        .update(patch).eq('id', ctx.user.id).select().single()
      if (error) throw error
      ctx.onProfileUpdated(data)
      ctx.notify('Mi Tarima quedó bonita 🎤')
      onClose()
    } catch (error) {
      setMsg(error?.message || String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal tarima-edit" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>🎤 Editar mi tarima</h2>
        <div className="tarima-edit-banner">
          {me.banner_url ? <img src={me.banner_url} alt="" /> : <span aria-hidden="true">🎤</span>}
        </div>
        <div className="tarima-edit-files">
          <label className="ghost small file-label">
            📷 {avatarFile ? avatarFile.name : 'Foto de perfil'}
            <input type="file" accept="image/*" hidden onChange={(e) => setAvatarFile(e.target.files?.[0] || null)} />
          </label>
          <label className="ghost small file-label">
            🌆 {bannerFile ? bannerFile.name : 'Portada de la tarima'}
            <input type="file" accept="image/*" hidden onChange={(e) => setBannerFile(e.target.files?.[0] || null)} />
          </label>
        </div>
        <small>Fotos de hasta 8 MB. La portada se ve mejor ancha, como una pancarta.</small>
        <label>Nombre
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>Bio
          <textarea value={bio} maxLength={240} rows={3} placeholder="¿Quién eres en la esquina?"
            onChange={(e) => setBio(e.target.value)} />
        </label>
        <label>📍 Dónde estás
          <input value={location} maxLength={80} placeholder="Tu ciudad, si quieres"
            onChange={(e) => setLocation(e.target.value)} />
        </label>
        <label>🔗 Tu web
          <input value={website} maxLength={200} placeholder="tusitio.com"
            onChange={(e) => setWebsite(e.target.value)} />
        </label>
        <small>Tu @usuario es @{me.username} y no se cambia aquí.</small>
        {msg && <p className="notice">{msg}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar mi tarima'}</button>
        </div>
      </form>
    </div>
  )
}

function SidePanel({ ctx }) {
  return (
    <aside className="social-side">
      <section className="social-side-card">
        <h3>🔥 En la esquina se habla de</h3>
        {!ctx.trending.length && <p className="muted small-text">Todavía no hay temas. Crea el primero 🏷️</p>}
        {ctx.trending.slice(0, 6).map(({ tag, n }) => (
          <HashtagRow key={tag} ctx={ctx} tag={tag} n={n} />
        ))}
        <button type="button" className="ghost small" onClick={() => ctx.openHashtagCreator()}>
          🏷️ Crear hashtag
        </button>
      </section>
      <section className="social-side-card">
        <h3>🎤 Gente para tu esquina</h3>
        {!ctx.suggested.length && <p className="muted small-text">Ya sigues a todo el mundo, boss 💜</p>}
        {ctx.suggested.slice(0, 5).map((p) => <PersonRow key={p.id} ctx={ctx} person={p} />)}
      </section>
      <p className="muted small-text social-side-note">
        La Esquina carga los 500 oyes más recientes. Sin anuncios y sin
        algoritmo secreto: lo reciente, la conversación y tu gente.
      </p>
    </aside>
  )
}

export default function Social({
  user, profile, profiles, adminsById, can, muted, blockedIds = [], active, nav,
  onUnread, onActivate, fail, startDirect, onProfileUpdated,
}) {
  const [data, setData] = useState(emptyData)
  const [status, setStatus] = useState('loading') // loading | ready | missing | error
  const [errorText, setErrorText] = useState('')
  const [route, setRoute] = useState(() => {
    const id = typeof window === 'undefined' ? null : postIdFromHash(window.location.hash)
    return id ? { name: 'thread', postId: id } : { name: 'feed' }
  })
  const [stack, setStack] = useState([])
  const [feedTab, setFeedTab] = useState('para-ti')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [quoting, setQuoting] = useState(null)
  const [editing, setEditing] = useState(null)
  const [reporting, setReporting] = useState(null)
  const [hashtagModal, setHashtagModal] = useState(null)
  const [editProfile, setEditProfile] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const extrasRef = useRef(emptyData())
  const viewedRef = useRef(new Set())
  const viewQueueRef = useRef([])
  const viewTimerRef = useRef(null)
  const triedThreadRef = useRef(new Set())
  const noticeTimerRef = useRef(null)
  const loadRef = useRef(null)
  const scrollRef = useRef(null)

  const allProfiles = useMemo(() => {
    const rows = new Map(profiles.map((p) => [p.id, p]))
    if (profile) rows.set(profile.id, profile)
    return [...rows.values()]
  }, [profiles, profile])
  const profileById = useMemo(
    () => Object.fromEntries(allProfiles.map((p) => [p.id, p])), [allProfiles])
  const profileByUsername = useMemo(
    () => new Map(allProfiles.map((p) => [p.username.toLowerCase(), p])), [allProfiles])

  async function load() {
    try {
      const { data: posts, error } = await supabase.from('oye_posts').select('*')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(500)
      if (error) throw error
      const [related, follows, hashtags, hashtagFollows, notifications] = await Promise.all([
        fetchRelated(posts || [], user.id),
        supabase.from('oye_follows').select('*').limit(5000),
        supabase.from('oye_hashtags').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('oye_hashtag_follows').select('*').limit(5000),
        supabase.from('oye_notifications').select('*').eq('user_id', user.id)
          .order('created_at', { ascending: false }).limit(100),
      ])
      for (const result of [follows, hashtags, hashtagFollows, notifications]) {
        if (result.error) throw result.error
      }
      setData(mergeData(extrasRef.current, {
        ...emptyData(), posts: posts || [], ...related,
        follows: follows.data || [], hashtags: hashtags.data || [],
        hashtagFollows: hashtagFollows.data || [], notifications: notifications.data || [],
      }))
      setStatus('ready'); setErrorText('')
    } catch (error) {
      // Un fallo de red recargando no te saca de la esquina que ya veías.
      if (status !== 'ready') {
        setStatus(isMissingSchema(error) ? 'missing' : 'error')
        setErrorText(error?.message || String(error))
      }
    }
  }
  loadRef.current = load

  // Datos + tiempo real. Vive aunque estés en los chats, para que la
  // bolita de Avisos diga la verdad; si el SQL social falta, no rompe nada.
  useEffect(() => {
    loadRef.current()
    let debounce
    const channel = supabase.channel(`oye-social-${user.id}`)
    for (const table of [
      'oye_posts', 'oye_post_likes', 'oye_post_reposts', 'oye_follows',
      'oye_hashtags', 'oye_hashtag_follows', 'oye_notifications', 'oye_poll_votes',
    ]) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        clearTimeout(debounce)
        debounce = setTimeout(() => loadRef.current(), 2000)
      })
    }
    channel.subscribe()
    return () => { clearTimeout(debounce); supabase.removeChannel(channel) }
  }, [user.id])

  useEffect(() => {
    onUnread(data.notifications.filter((n) => !n.read_at).length)
  }, [data.notifications, onUnread])

  function navigate(next) {
    setStack((s) => [...s.slice(-19), route])
    setRoute(next)
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }))
  }
  function back() {
    setRoute(stack[stack.length - 1] || { name: 'feed' })
    setStack(stack.slice(0, -1))
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }))
  }

  // La barra de la izquierda manda: Mi Tarima, La Esquina o Avisos.
  useEffect(() => {
    if (!nav?.nonce) return
    setStack([])
    setRoute(nav.kind === 'tarima'
      ? { name: 'profile', userId: nav.userId || user.id }
      : nav.kind === 'avisos' ? { name: 'avisos' } : { name: 'feed' })
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }))
  }, [nav?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // Un enlace #oye=<id> pegado con la página abierta también abre el hilo.
  useEffect(() => {
    const onHash = () => {
      const id = postIdFromHash(window.location.hash)
      if (!id) return
      onActivate()
      setStack([]); setRoute({ name: 'thread', postId: id })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [onActivate])

  const postsById = useMemo(() => new Map(data.posts.map((p) => [p.id, p])), [data.posts])

  // Un hilo viejo (fuera de los 500 recientes) se pide aparte, con sus
  // respuestas, sus padres y lo que cita, y se queda en memoria.
  useEffect(() => {
    if (status !== 'ready' || route.name !== 'thread') return
    if (postsById.has(route.postId) || triedThreadRef.current.has(route.postId)) return
    triedThreadRef.current.add(route.postId)
    ;(async () => {
      try {
        const { data: post } = await supabase.from('oye_posts').select('*')
          .eq('id', route.postId).is('deleted_at', null).maybeSingle()
        if (!post) return
        const collected = new Map([[post.id, post]])
        const { data: replies } = await supabase.from('oye_posts').select('*')
          .eq('reply_to', post.id).is('deleted_at', null)
          .order('created_at').limit(200)
        for (const r of replies || []) collected.set(r.id, r)
        let parentId = post.reply_to
        for (let i = 0; i < 20 && parentId && !collected.has(parentId); i += 1) {
          const { data: parent } = await supabase.from('oye_posts').select('*')
            .eq('id', parentId).is('deleted_at', null).maybeSingle()
          if (!parent) break
          collected.set(parent.id, parent); parentId = parent.reply_to
        }
        const quoteIds = [...collected.values()].map((p) => p.quote_of)
          .filter((id) => id && !collected.has(id))
        if (quoteIds.length) {
          const { data: quoted } = await supabase.from('oye_posts').select('*')
            .in('id', quoteIds).is('deleted_at', null)
          for (const p of quoted || []) collected.set(p.id, p)
        }
        const extraPosts = [...collected.values()]
        const related = await fetchRelated(extraPosts, user.id)
        extrasRef.current = mergeData(extrasRef.current,
          { ...emptyData(), posts: extraPosts, ...related })
        setData((d) => mergeData(extrasRef.current, d))
      } catch { /* el hilo enseña su aviso y ya */ }
    })()
  }, [status, route, postsById, user.id])

  function notify(text) {
    setNotice(text)
    clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(''), 3600)
  }
  function queueView(id) {
    if (viewedRef.current.has(id)) return
    viewedRef.current.add(id)
    viewQueueRef.current.push(id)
    clearTimeout(viewTimerRef.current)
    viewTimerRef.current = setTimeout(() => {
      const ids = viewQueueRef.current.splice(0)
      if (ids.length) supabase.rpc('oye_count_post_views', { p_posts: ids }).then(() => {})
    }, 800)
  }

  async function toggleRow(table, key, row, exists) {
    setData((d) => ({
      ...d,
      [key]: exists
        ? d[key].filter((r) => ROW_KEY[key](r) !== ROW_KEY[key](row))
        : [...d[key], { ...row, created_at: new Date().toISOString() }],
    }))
    let query = exists ? supabase.from(table).delete() : supabase.from(table).insert(row)
    if (exists) for (const [column, value] of Object.entries(row)) query = query.eq(column, value)
    const { error } = await query
    if (error) { fail(error); load() }
  }

  const followingIds = useMemo(() => new Set(
    data.follows.filter((f) => f.follower_id === user.id).map((f) => f.following_id),
  ), [data.follows, user.id])
  const followedTags = useMemo(() => new Set(
    data.hashtagFollows.filter((f) => f.user_id === user.id).map((f) => f.tag),
  ), [data.hashtagFollows, user.id])
  const tagsByPost = useMemo(() => {
    const map = new Map()
    for (const p of data.posts) map.set(p.id, new Set(extractHashtags(p.body || '')))
    for (const row of data.postHashtags) {
      if (!map.has(row.post_id)) map.set(row.post_id, new Set())
      map.get(row.post_id).add(row.tag)
    }
    return map
  }, [data.posts, data.postHashtags])
  const trending = useMemo(() => trendingTags(
    data.posts,
    [...tagsByPost.entries()].flatMap(([post_id, tags]) => [...tags].map((tag) => ({ post_id, tag }))),
    { limit: 10 },
  ), [data.posts, tagsByPost])
  const suggested = useMemo(() => {
    const followerCount = (id) => data.follows.filter((f) => f.following_id === id).length
    return allProfiles
      .filter((p) => p.id !== user.id && !followingIds.has(p.id) && !blockedIds.includes(p.id))
      .sort((a, b) => followerCount(b.id) - followerCount(a.id)
        || a.display_name.localeCompare(b.display_name))
      .slice(0, 8)
  }, [allProfiles, data.follows, followingIds, user.id, blockedIds])

  const ctx = {
    user, profile, profiles: allProfiles, profileById, profileByUsername,
    adminsById, data, postsById, tagsByPost, followingIds, followedTags,
    trending, suggested, muted, blockedIds: new Set(blockedIds), canDelete: can('delete_messages'),
    hashtagsByTag: new Map(data.hashtags.map((h) => [h.tag, h])),
    likesByPost: groupBy(data.likes, (r) => r.post_id),
    repostsByPost: groupBy(data.reposts, (r) => r.post_id),
    bookmarksByPost: groupBy(data.bookmarks, (r) => r.post_id),
    pollCountsByPost: groupBy(data.pollCounts, (r) => r.post_id),
    repliesByPost: groupBy(data.posts.filter((p) => p.reply_to), (p) => p.reply_to),
    navigate, back, reload: load, notify, queueView, startDirect,
    setQuoting, setEditing, setReporting, setEditProfile, onProfileUpdated,
    openHashtagCreator: (initial = '') => setHashtagModal(initial),
    toggleLike: (post) => toggleRow('oye_post_likes', 'likes',
      { post_id: post.id, user_id: user.id },
      data.likes.some((r) => r.post_id === post.id && r.user_id === user.id)),
    toggleEco: (post) => toggleRow('oye_post_reposts', 'reposts',
      { post_id: post.id, user_id: user.id },
      data.reposts.some((r) => r.post_id === post.id && r.user_id === user.id)),
    toggleBookmark: (post) => toggleRow('oye_post_bookmarks', 'bookmarks',
      { post_id: post.id, user_id: user.id },
      data.bookmarks.some((r) => r.post_id === post.id && r.user_id === user.id)),
    toggleFollow: (person) => toggleRow('oye_follows', 'follows',
      { follower_id: user.id, following_id: person.id }, followingIds.has(person.id)),
    toggleHashtagFollow: (tag) => toggleRow('oye_hashtag_follows', 'hashtagFollows',
      { user_id: user.id, tag }, followedTags.has(tag)),
    vote: async (post, optionIndex) => {
      const { error } = await supabase.from('oye_poll_votes').upsert(
        { post_id: post.id, user_id: user.id, option_index: optionIndex },
        { onConflict: 'post_id,user_id' },
      )
      if (error) return fail(error)
      load()
    },
    pin: async (post) => {
      const { error } = await supabase.rpc('oye_pin_post',
        { p_post: post.id, p_pinned: !post.pinned })
      if (error) return fail(error)
      notify(post.pinned ? 'Oye soltado de arriba' : '📌 Oye fijado en tu tarima')
      load()
    },
    remove: async (post, asAdmin = false) => {
      if (!confirm(asAdmin ? '👑 ¿Borrar este oye como admin, para todos?' : '¿Borrar tu oye para todos?')) return
      const { error } = await supabase.rpc('oye_delete_post', { p_post: post.id })
      if (error) return fail(error)
      extrasRef.current = {
        ...extrasRef.current,
        posts: extrasRef.current.posts.filter((p) => p.id !== post.id),
      }
      if (route.name === 'thread' && route.postId === post.id) setRoute({ name: 'feed' })
      notify('Oye borrado 🗑️')
      load()
    },
    share: async (post) => {
      const url = `${window.location.origin}${window.location.pathname}#oye=${post.id}`
      try {
        await navigator.clipboard.writeText(url)
        notify('🔗 Enlace del oye copiado')
      } catch {
        prompt('Copia el enlace de este oye:', url)
      }
    },
    markAllRead: async () => {
      const now = new Date().toISOString()
      setData((d) => ({ ...d, notifications: d.notifications.map((n) => ({ ...n, read_at: n.read_at || now })) }))
      const { error } = await supabase.from('oye_notifications')
        .update({ read_at: now }).eq('user_id', user.id).is('read_at', null)
      if (error) { fail(error); load() }
    },
    openNotification: async (n) => {
      if (!n.read_at) {
        const now = new Date().toISOString()
        setData((d) => ({
          ...d,
          notifications: d.notifications.map((x) => (x.id === n.id ? { ...x, read_at: now } : x)),
        }))
        supabase.from('oye_notifications').update({ read_at: now }).eq('id', n.id).then(() => {})
      }
      if (n.post_id) navigate({ name: 'thread', postId: n.post_id })
      else if (n.tag) navigate({ name: 'hashtag', tag: n.tag })
      else if (n.actor_id) navigate({ name: 'profile', userId: n.actor_id })
    },
  }

  function renderFeed() {
    const topLevel = data.posts.filter((p) => !p.reply_to)
    const engagement = (p) => (ctx.likesByPost.get(p.id)?.length || 0) * 3
      + (ctx.repostsByPost.get(p.id)?.length || 0) * 4
      + (ctx.repliesByPost.get(p.id)?.length || 0) * 3
    const tabs = [
      ['para-ti', 'Para ti'], ['siguiendo', 'Siguiendo'],
      ['explorar', 'Explorar 🔎'], ['tendencias', 'Tendencias 🔥'],
    ]
    let content = null

    if (feedTab === 'para-ti') {
      const entries = [...topLevel]
        .sort((a, b) => feedScore(b, {
          likes: ctx.likesByPost.get(b.id)?.length || 0,
          ecos: ctx.repostsByPost.get(b.id)?.length || 0,
          replies: ctx.repliesByPost.get(b.id)?.length || 0,
          following: followingIds.has(b.author_id),
          followedTag: [...(tagsByPost.get(b.id) || [])].some((t) => followedTags.has(t)),
          mine: b.author_id === user.id,
        }) - feedScore(a, {
          likes: ctx.likesByPost.get(a.id)?.length || 0,
          ecos: ctx.repostsByPost.get(a.id)?.length || 0,
          replies: ctx.repliesByPost.get(a.id)?.length || 0,
          following: followingIds.has(a.author_id),
          followedTag: [...(tagsByPost.get(a.id) || [])].some((t) => followedTags.has(t)),
          mine: a.author_id === user.id,
        }))
        .map((p) => entryOf(p))
      content = (
        <>
          <p className="social-honest">
            Sin misterio: lo reciente primero, la conversación suma y tu
            gente y tus temas suben un poco. Nada de anuncios.
          </p>
          <PostList ctx={ctx} entries={entries}
            empty="La Esquina está nuevecita 🌆 Publica el primer oye y enciéndela." />
        </>
      )
    } else if (feedTab === 'siguiendo') {
      const mineOrFollowed = topLevel
        .filter((p) => p.author_id === user.id || followingIds.has(p.author_id)
          || [...(tagsByPost.get(p.id) || [])].some((t) => followedTags.has(t)))
        .map((p) => entryOf(p, { date: p.created_at }))
      const ecos = data.reposts
        .filter((r) => followingIds.has(r.user_id) && postsById.has(r.post_id)
          && !postsById.get(r.post_id).reply_to)
        .map((r) => ({
          key: `eco-${r.user_id}-${r.post_id}`, post: postsById.get(r.post_id),
          echoBy: profileById[r.user_id], date: r.created_at,
        }))
        .filter((e) => e.echoBy)
      const entries = [...mineOrFollowed, ...ecos]
        .sort((a, b) => new Date(b.date) - new Date(a.date))
      content = <PostList ctx={ctx} entries={entries}
        empty="Aquí salen tu gente, tus temas y sus ecos 🔁 Sigue a alguien en Explorar y esto se llena." />
    } else if (feedTab === 'tendencias') {
      const since = Date.now() - 7 * 86400000
      const recent = topLevel.filter((p) => new Date(p.created_at).getTime() >= since)
      const top = [...(recent.length ? recent : topLevel)]
        .sort((a, b) => engagement(b) - engagement(a)
          || new Date(b.created_at) - new Date(a.created_at))
        .slice(0, 30).map((p) => entryOf(p))
      content = (
        <>
          <h3 className="section social-section">
            🔥 Temas {trending[0]?.recent ? 'de la semana' : 'de la esquina'}
          </h3>
          {!trending.length
            ? <div className="empty social-empty"><p>Todavía no hay temas. Crea el primero con 🏷️</p></div>
            : (
              <div className="social-trends">
                {trending.map(({ tag, n }, i) => (
                  <div key={tag} className="social-trend-row">
                    <span className="social-trend-n">{i + 1}</span>
                    <HashtagRow ctx={ctx} tag={tag} n={n} />
                  </div>
                ))}
              </div>
            )}
          <h3 className="section social-section">Los oyes con más conversación</h3>
          <PostList ctx={ctx} entries={top} empty="Todavía no hay oyes en la esquina." />
        </>
      )
    } else {
      const q = foldText(query.trim().replace(/^[#@]/, ''))
      const people = q
        ? allProfiles.filter((p) => !blockedIds.includes(p.id) && foldText(`${p.display_name} ${p.username} ${p.bio || ''}`).includes(q))
        : []
      const allTags = new Set([...data.hashtags.map((h) => h.tag),
        ...[...tagsByPost.values()].flatMap((tags) => [...tags])])
      const tags = q
        ? [...allTags].filter((tag) => {
            const row = ctx.hashtagsByTag.get(tag)
            return foldText(`${tag} ${row?.display || ''} ${row?.description || ''}`).includes(q)
          })
        : []
      const posts = q
        ? data.posts
            .filter((p) => foldText(p.body || '').includes(q)
              || foldText(profileById[p.author_id]?.username || '').includes(q))
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        : []
      content = (
        <>
          <input className="social-search" autoFocus value={query}
            placeholder="Buscar oyes, personas o #temas…"
            onChange={(e) => setQuery(e.target.value)} />
          {!q && (
            <>
              <h3 className="section social-section">🔥 En la esquina se habla de</h3>
              <div className="social-trends">
                {trending.slice(0, 5).map(({ tag, n }) => <HashtagRow key={tag} ctx={ctx} tag={tag} n={n} />)}
                {!trending.length && <p className="muted small-text pad">Todavía no hay temas.</p>}
              </div>
              <h3 className="section social-section">🎤 Gente para tu esquina</h3>
              <div className="social-people">
                {suggested.map((p) => <PersonRow key={p.id} ctx={ctx} person={p} />)}
                {!suggested.length && <p className="muted small-text pad">Ya sigues a todo el mundo 💜</p>}
              </div>
              <h3 className="section social-section">Oyes recientes</h3>
              <PostList ctx={ctx}
                entries={[...topLevel].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).map((p) => entryOf(p))}
                empty="Todavía no hay oyes en la esquina." />
            </>
          )}
          {q && !people.length && !tags.length && !posts.length && (
            <div className="empty social-empty">
              <p>Nada con “{query.trim()}” en los oyes recientes, la gente ni los temas.</p>
            </div>
          )}
          {people.length > 0 && (
            <>
              <h3 className="section social-section">Personas</h3>
              <div className="social-people">{people.map((p) => <PersonRow key={p.id} ctx={ctx} person={p} />)}</div>
            </>
          )}
          {tags.length > 0 && (
            <>
              <h3 className="section social-section">Temas</h3>
              <div className="social-trends">
                {tags.map((tag) => (
                  <HashtagRow key={tag} ctx={ctx} tag={tag}
                    n={data.posts.filter((p) => tagsByPost.get(p.id)?.has(tag)).length} />
                ))}
              </div>
            </>
          )}
          {posts.length > 0 && (
            <>
              <h3 className="section social-section">Oyes</h3>
              <PostList ctx={ctx} entries={posts.map((p) => entryOf(p))} empty="" />
            </>
          )}
        </>
      )
    }

    return (
      <>
        <header className="social-head">
          <span className="conv-main">
            <h1>🌆 La Esquina</h1>
            <small>Donde OyeChat publica sus oyes</small>
          </span>
          <button type="button" className="ghost small" onClick={() => setHashtagModal('')}>
            🏷️ Crear hashtag
          </button>
          <button type="button" className="social-refresh" title="Actualizar La Esquina"
            disabled={refreshing}
            onClick={async () => { setRefreshing(true); await load(); setRefreshing(false) }}>
            {refreshing ? '…' : '↻'}
          </button>
        </header>
        <div className="social-tabs">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" className={feedTab === key ? 'on' : ''}
              onClick={() => setFeedTab(key)}>{label}</button>
          ))}
        </div>
        {(feedTab === 'para-ti' || feedTab === 'siguiendo') && <Composer ctx={ctx} />}
        {content}
      </>
    )
  }

  if (!active) return null

  return (
    <main className="pane-social">
      {notice && <div className="social-toast">{notice}</div>}
      <div className="social-scroll" ref={scrollRef}>
        {status === 'loading' && (
          <div className="empty social-empty social-loading">
            <div className="logo pulse">O</div>
            <p>Abriendo La Esquina 🌆…</p>
          </div>
        )}
        {status === 'missing' && (
          <div className="social-setup">
            <div className="social-setup-mark">🌆</div>
            <h1>La Esquina está casi lista</h1>
            <p>
              La página ya trae La Esquina y Mi Tarima, pero a la base de
              datos todavía le falta el SQL social de OyeChat. Cuando el
              dueño lo corra en Supabase, esto se enciende solo.
            </p>
            <p className="muted">
              Mientras tanto tus chats, grupos y llamadas siguen normales,
              a un toque en 💬
            </p>
            <button type="button" className="primary" onClick={() => { setStatus('loading'); load() }}>
              ↻ Probar otra vez
            </button>
          </div>
        )}
        {status === 'error' && (
          <div className="social-setup">
            <div className="social-setup-mark">🌆</div>
            <h1>La Esquina no cargó</h1>
            <p className="muted">{errorText || 'Algo falló pidiendo los oyes.'}</p>
            <p className="muted">Tus chats siguen normales en 💬</p>
            <button type="button" className="primary" onClick={() => { setStatus('loading'); load() }}>
              ↻ Intentar otra vez
            </button>
          </div>
        )}
        {status === 'ready' && (
          <div className="social-layout">
            <section className="social-main">
              {route.name === 'feed' && renderFeed()}
              {route.name === 'profile' && (
                <ProfileView key={route.userId} ctx={ctx} userId={route.userId} />
              )}
              {route.name === 'hashtag' && <HashtagView ctx={ctx} tag={route.tag} />}
              {route.name === 'thread' && <ThreadView ctx={ctx} postId={route.postId} />}
              {route.name === 'avisos' && <AvisosView ctx={ctx} />}
            </section>
            <SidePanel ctx={ctx} />
          </div>
        )}
      </div>

      {quoting && (
        <div className="modal-back" onClick={() => setQuoting(null)}>
          <div className="modal social-quote-modal" onClick={(e) => e.stopPropagation()}>
            <h2>❝ Citar este oye</h2>
            <Composer ctx={ctx} quoteOf={quoting} autoFocus
              placeholder="Di lo tuyo encima de este oye…"
              submitLabel="Publicar cita"
              onDone={() => { setQuoting(null); notify('Cita publicada ❝') }} />
            <QuotedPost ctx={ctx} postId={quoting.id} />
            <div className="modal-actions">
              <button type="button" className="ghost" onClick={() => setQuoting(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
      {editing && <EditPostModal ctx={ctx} post={editing} onClose={() => setEditing(null)} />}
      {reporting && <ReportModal ctx={ctx} post={reporting} onClose={() => setReporting(null)} />}
      {hashtagModal !== null && (
        <CreateHashtagModal ctx={ctx} initial={hashtagModal}
          onClose={() => setHashtagModal(null)}
          onCreated={(tag) => navigate({ name: 'hashtag', tag })} />
      )}
      {editProfile && <EditProfileModal ctx={ctx} onClose={() => setEditProfile(false)} />}
    </main>
  )
}
