import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, isConfigured, authCallback, clearAuthCallbackUrl } from './supabaseClient'
import CallManager from './CallManager'
import { AdminPanel, UserName } from './AdminTools'
import AboutUs from './AboutUs'
import PupaAssistant from './PupaAssistant'
import Social from './Social'
import Comunidad from './Comunidad'
import { getLang, setLanguage } from './translator'

const EMOJIS = ['😀','😂','😍','🥰','😎','🤔','😴','🙌','👍','👏','🔥','❤️','💯','🎉','😢','😡','🙏','👀','💪','🌙','☀️','🍕','⚽','🎵']
const REACTIONS = ['❤️','😂','😮','😢','👍','🔥']

function initials(name = '?') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}
function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('es', { day: 'numeric', month: 'short' })
}
function isOnline(profile) {
  return profile?.last_seen && Date.now() - new Date(profile.last_seen).getTime() < 150000
}
function Avatar({ profile, title, size = 44 }) {
  const name = profile?.display_name || title || '?'
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(name)}
      {profile && isOnline(profile) && <i className="dot" />}
    </span>
  )
}

function Attachment({ message }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let alive = true
    if (!message.attachment_path) return
    supabase.storage.from('oye-attachments')
      .createSignedUrl(message.attachment_path, 3600)
      .then(({ data }) => { if (alive) setUrl(data?.signedUrl || '') })
    return () => { alive = false }
  }, [message.attachment_path])
  if (!message.attachment_path) return null
  if (!url) return <div className="attach-loading">Cargando adjunto…</div>
  if (message.kind === 'image') return <a href={url} target="_blank" rel="noreferrer"><img className="attach-img" src={url} alt={message.attachment_name || 'Foto'} /></a>
  if (message.kind === 'audio') return <audio className="attach-audio" controls src={url} />
  return <a className="attach-file" href={url} target="_blank" rel="noreferrer">📎 {message.attachment_name || 'Archivo'}</a>
}

// Traductor español -> inglés: queda encendido (localStorage) hasta apagarlo.
function LangToggle({ lang, onToggle, rail = false, corner = false }) {
  const on = lang === 'en'
  if (rail) return (
    <button type="button" data-no-translate aria-pressed={on}
      className={`rail-lang ${on ? 'on' : ''}`}
      title={on ? 'English on — tap to go back to Español' : 'Traducir a English'}
      aria-label={on ? 'English on. Tap to go back to Spanish' : 'Traducir la interfaz a inglés'}
      onClick={onToggle}>
      <span aria-hidden="true">🌐</span><small>{on ? 'EN' : 'ES'}</small>
    </button>
  )
  return (
    <button type="button" data-no-translate aria-pressed={on}
      className={`${corner ? 'lang-corner' : 'link'} lang-toggle ${on ? 'on' : ''}`}
      title={on ? 'English on — tap to go back to Español' : 'Traducir a English'}
      onClick={onToggle}>
      {on ? '🌐 English: on · Español' : '🌐 English'}
    </button>
  )
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('oye-theme') || 'dark')
  const [lang, setLang] = useState(getLang)
  const toggleLang = () => setLang((l) => (l === 'en' ? 'es' : 'en'))
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [profileLoadedFor, setProfileLoadedFor] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [verification, setVerification] = useState(authCallback)
  const [verificationTimedOut, setVerificationTimedOut] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [profiles, setProfiles] = useState([])
  const [conversations, setConversations] = useState([])
  const [members, setMembers] = useState([])
  const [relations, setRelations] = useState([])
  const [recent, setRecent] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [messages, setMessages] = useState([])
  const [reactions, setReactions] = useState([])
  // tarima | esquina | avisos | chats | people | explore | archived | comunidad | admin | settings
  // Al entrar se abre La Esquina 🌆; los chats quedan a un toque en 💬
  const [view, setView] = useState('esquina')
  const [socialNav, setSocialNav] = useState({ kind: 'esquina', userId: null, nonce: 0 })
  const [socialUnread, setSocialUnread] = useState(0)
  const [search, setSearch] = useState('')
  const [msgResults, setMsgResults] = useState([])
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const [editing, setEditing] = useState(null)
  const [showEmoji, setShowEmoji] = useState(false)
  const [reactFor, setReactFor] = useState(null)
  const [showDetails, setShowDetails] = useState(false)
  const [showGroup, setShowGroup] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [showPupa, setShowPupa] = useState(false)
  const [groupTitle, setGroupTitle] = useState('')
  const [groupSel, setGroupSel] = useState([])
  const [typing, setTyping] = useState({})
  const [recording, setRecording] = useState(false)
  const [mobileChat, setMobileChat] = useState(false)
  const [notificationsOn, setNotificationsOn] = useState(() => localStorage.getItem('oye-notif') === '1')
  const [editName, setEditName] = useState('')
  const [editBio, setEditBio] = useState('')
  const [addMemberId, setAddMemberId] = useState('')
  const [admins, setAdmins] = useState([])
  const [restrictions, setRestrictions] = useState([])
  const [groupBans, setGroupBans] = useState([])
  const [publicGroups, setPublicGroups] = useState([])
  const [adminLoaded, setAdminLoaded] = useState(false)
  const [groupVisibility, setGroupVisibility] = useState('private')

  const bottomRef = useRef(null)
  const fileRef = useRef(null)
  const recorderRef = useRef(null)
  const typingChannelRef = useRef(null)
  const callManagerRef = useRef(null)
  const lastTypingRef = useRef(0)
  const selectedRef = useRef(null)
  const membersRef = useRef([])
  const notifyRef = useRef(false)
  selectedRef.current = selectedId
  membersRef.current = members
  notifyRef.current = notificationsOn

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('oye-theme', theme)
  }, [theme])

  // Se aplica en cada pantalla (entrar, verificación, chats...) y se guarda:
  // si quedó en inglés, sigue en inglés al recargar hasta que lo apaguen.
  useEffect(() => { setLanguage(lang) }, [lang])

  // Si la sesión tarda demasiado, la pantalla de verificación no debe
  // dejar a nadie atrapado: el botón se activa y sigue el flujo normal.
  useEffect(() => {
    if (verification?.status !== 'verified') return
    const timer = setTimeout(() => setVerificationTimedOut(true), 6000)
    return () => clearTimeout(timer)
  }, [verification?.status])

  const profileById = useMemo(() => Object.fromEntries(profiles.map((p) => [p.id, p])), [profiles])
  const myMember = (convId) => members.find((m) => m.conversation_id === convId && m.user_id === user?.id)
  const convMembers = (convId) => members.filter((m) => m.conversation_id === convId)
  const otherProfile = (conv) => {
    if (!conv || conv.type !== 'direct') return null
    const other = convMembers(conv.id).find((m) => m.user_id !== user?.id)
    return other ? profileById[other.user_id] : null
  }
  const convTitle = (conv) =>
    conv.type === 'group' ? (conv.title || 'Grupo') : (otherProfile(conv)?.display_name || 'Chat')
  const selected = conversations.find((c) => c.id === selectedId) || null
  const relationFor = (id) => relations.find((r) => r.other_id === id)
  const adminsById = useMemo(() => Object.fromEntries(admins.map((a) => [a.user_id, a])), [admins])
  const myAdmin = user ? adminsById[user.id] : null
  const can = (perm) => Boolean(myAdmin?.is_super || myAdmin?.permissions?.includes(perm))
  const myRestriction = restrictions.find((r) => r.user_id === user?.id)
  const renderConvTitle = (conv) => conv.type === 'group'
    ? (conv.title || 'Grupo')
    : <UserName profile={otherProfile(conv)} adminsById={adminsById} fallback="Chat" />

  const isSocial = ['tarima', 'esquina', 'avisos'].includes(view)
  const activateSocial = useCallback(() => setView('esquina'), [])
  function goSocial(kind, userId = null) {
    setView(kind); setMobileChat(false); setShowDetails(false)
    setSocialNav((n) => ({ kind, userId, nonce: n.nonce + 1 }))
  }

  function fail(e) {
    setError(e?.message || String(e))
    setTimeout(() => setError(''), 5000)
  }

  async function loadMessages(convId) {
    if (!convId) { setMessages([]); setReactions([]); return }
    const { data, error: e } = await supabase.from('oye_messages')
      .select('*').eq('conversation_id', convId)
      .order('created_at', { ascending: false }).limit(300)
    if (e) return fail(e)
    const rows = [...(data || [])].reverse()
    setMessages(rows)
    if (rows.length) {
      const { data: rx } = await supabase.from('oye_reactions')
        .select('*').in('message_id', rows.map((m) => m.id))
      setReactions(rx || [])
    } else setReactions([])
  }

  async function loadAll(meId = user?.id) {
    if (!meId) return
    const [p, mine, rel, adm, rst, bans, pubs] = await Promise.all([
      supabase.from('oye_profiles').select('*').order('display_name').limit(500),
      supabase.from('oye_members').select('*').eq('user_id', meId),
      supabase.from('oye_relations').select('*').eq('user_id', meId),
      supabase.from('oye_admins').select('*'),
      supabase.from('oye_user_restrictions').select('*'),
      supabase.from('oye_group_bans').select('*'),
      supabase.rpc('oye_public_groups'),
    ])
    if (p.error) return fail(p.error)
    setProfiles(p.data || [])
    setRelations(rel.data || [])
    // Si la migración admin todavía no se corrió, el chat sigue vivo.
    setAdmins(adm.data || []); setRestrictions(rst.data || [])
    setGroupBans(bans.data || []); setPublicGroups(pubs.data || [])
    setAdminLoaded(true)
    const ids = (mine.data || []).map((m) => m.conversation_id)
    if (!ids.length) { setConversations([]); setMembers([]); setRecent([]); return }
    const [c, mb, msg] = await Promise.all([
      supabase.from('oye_conversations').select('*').in('id', ids),
      supabase.from('oye_members').select('*').in('conversation_id', ids),
      supabase.from('oye_messages').select('*').in('conversation_id', ids)
        .order('created_at', { ascending: false }).limit(1000),
    ])
    if (c.error) return fail(c.error)
    setConversations(c.data || [])
    setMembers(mb.data || [])
    setRecent(msg.data || [])
    if (selectedRef.current && !(c.data || []).some((x) => x.id === selectedRef.current)) {
      setSelectedId(null); setMessages([])
    }
  }

  // Sesión
  useEffect(() => {
    if (!isConfigured) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user || null); setAuthReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user || null)
      if (!session) { setProfile(null); setSelectedId(null); setConversations([]); setMessages([]) }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // Perfil propio
  useEffect(() => {
    if (!user) return
    let alive = true
    supabase.from('oye_profiles').select('*').eq('id', user.id).maybeSingle()
      .then(({ data, error: e }) => {
        if (!alive) return
        if (e) fail(e)
        setProfile(data || null)
        setProfileLoadedFor(user.id)
        if (data) { setEditName(data.display_name); setEditBio(data.bio || '') }
      })
    return () => { alive = false }
  }, [user?.id])

  // Datos + realtime + presencia
  useEffect(() => {
    if (!user || !profile) return
    setLoading(true)
    loadAll(user.id).finally(() => setLoading(false))
    const ping = () => supabase.from('oye_profiles')
      .update({ last_seen: new Date().toISOString() }).eq('id', user.id).then(() => {})
    ping()
    const timer = setInterval(() => { ping(); loadAll(user.id) }, 60000)

    let debounce
    const refresh = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => {
        loadAll(user.id)
        if (selectedRef.current) loadMessages(selectedRef.current)
      }, 250)
    }
    const channel = supabase.channel(`oye-db-${user.id}`)
    for (const table of ['oye_messages', 'oye_conversations', 'oye_members', 'oye_reactions', 'oye_profiles', 'oye_admins', 'oye_user_restrictions', 'oye_group_bans']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        if (table === 'oye_messages' && payload.eventType === 'INSERT' && payload.new?.sender_id !== user.id) {
          const mine = membersRef.current.find((m) => m.conversation_id === payload.new.conversation_id && m.user_id === user.id)
          if (selectedRef.current === payload.new.conversation_id) {
            supabase.rpc('oye_mark_read', { p_conversation: payload.new.conversation_id }).then(() => {})
          } else if (notifyRef.current && !mine?.muted && 'Notification' in window && Notification.permission === 'granted') {
            new Notification('OyeChat · mensaje nuevo', { body: payload.new.body || 'Te enviaron un adjunto' })
          }
        }
        refresh()
      })
    }
    channel.subscribe()
    return () => { clearInterval(timer); clearTimeout(debounce); supabase.removeChannel(channel) }
  }, [user?.id, profile?.id])

  // "Está escribiendo…" por canal del chat abierto
  useEffect(() => {
    setTyping({})
    if (!selectedId || !user) return
    const ch = supabase.channel(`oye-typing-${selectedId}`)
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (payload.user_id === user.id) return
      setTyping((t) => ({ ...t, [payload.user_id]: Date.now() }))
    }).subscribe()
    typingChannelRef.current = ch
    const timer = setInterval(() => setTyping((t) =>
      Object.fromEntries(Object.entries(t).filter(([, ts]) => Date.now() - ts < 3000))), 1000)
    return () => { clearInterval(timer); supabase.removeChannel(ch); typingChannelRef.current = null }
  }, [selectedId, user?.id])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, selectedId])

  // Buscar texto dentro de los mensajes
  useEffect(() => {
    const q = search.trim()
    if (q.length < 2 || !['chats', 'archived'].includes(view)) { setMsgResults([]); return }
    const timer = setTimeout(async () => {
      const safe = q.replace(/[%_\\]/g, ' ')
      const { data } = await supabase.from('oye_messages').select('*')
        .ilike('body', `%${safe}%`).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(30)
      setMsgResults(data || [])
    }, 350)
    return () => clearTimeout(timer)
  }, [search, view])

  async function openConversation(id) {
    setSelectedId(id); setMobileChat(true); setReplyTo(null); setEditing(null)
    await loadMessages(id)
    await supabase.rpc('oye_mark_read', { p_conversation: id })
    setMembers((ms) => ms.map((m) =>
      m.conversation_id === id && m.user_id === user.id ? { ...m, last_read_at: new Date().toISOString() } : m))
  }

  async function startDirect(otherId) {
    const { data, error: e } = await supabase.rpc('oye_create_direct_chat', { p_other: otherId })
    if (e) return fail(e)
    await loadAll()
    setView('chats')
    openConversation(data)
  }

  async function createGroup() {
    if (!groupTitle.trim()) return fail(new Error('Ponle un nombre al grupo'))
    const { data, error: e } = await supabase.rpc('oye_create_group',
      { p_title: groupTitle.trim(), p_member_ids: groupSel, p_visibility: groupVisibility })
    if (e) return fail(e)
    setShowGroup(false); setGroupTitle(''); setGroupSel([]); setGroupVisibility('private')
    await loadAll(); setView('chats'); openConversation(data)
  }

  async function adminRpc(name, args) {
    const { data, error: e } = await supabase.rpc(name, args)
    if (e) { fail(e); return null }
    await loadAll()
    if (selectedRef.current) loadMessages(selectedRef.current)
    return data ?? true
  }

  async function sendText(ev) {
    ev?.preventDefault()
    const body = draft.trim()
    if (!body || !selectedId) return
    setDraft(''); setShowEmoji(false)
    if (editing) {
      const { error: e } = await supabase.from('oye_messages')
        .update({ body }).eq('id', editing.id)
      setEditing(null)
      if (e) return fail(e)
    } else {
      const { error: e } = await supabase.from('oye_messages').insert({
        conversation_id: selectedId, sender_id: user.id, kind: 'text',
        body, reply_to: replyTo?.id || null,
      })
      setReplyTo(null)
      if (e) return fail(e)
    }
    loadMessages(selectedId); loadAll()
  }

  async function uploadAndSend(file, kind) {
    if (!file || !selectedId) return
    const safe = (file.name || 'adjunto').replace(/[^\w.\-]+/g, '_')
    const path = `${selectedId}/${user.id}/${Date.now()}-${safe}`
    const { error: upErr } = await supabase.storage.from('oye-attachments')
      .upload(path, file, { contentType: file.type || 'application/octet-stream' })
    if (upErr) return fail(upErr)
    const { error: e } = await supabase.from('oye_messages').insert({
      conversation_id: selectedId, sender_id: user.id,
      kind: kind || (file.type?.startsWith('image/') ? 'image' : file.type?.startsWith('audio/') ? 'audio' : 'file'),
      body: '', reply_to: replyTo?.id || null,
      attachment_path: path, attachment_name: file.name || safe,
      attachment_type: file.type || '', attachment_size: file.size || null,
    })
    setReplyTo(null)
    if (e) return fail(e)
    loadMessages(selectedId); loadAll()
  }

  async function toggleRecording() {
    if (recording) { recorderRef.current?.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
        const ext = (rec.mimeType || '').includes('mp4') ? 'm4a' : 'webm'
        uploadAndSend(new File([blob], `nota-de-voz.${ext}`, { type: blob.type }), 'audio')
      }
      recorderRef.current = rec
      rec.start(); setRecording(true)
    } catch {
      fail(new Error('No pude usar el micrófono. Revisa el permiso del navegador.'))
    }
  }

  async function toggleReaction(message, emoji) {
    setReactFor(null)
    const mine = reactions.some((r) => r.message_id === message.id && r.user_id === user.id && r.emoji === emoji)
    const q = mine
      ? supabase.from('oye_reactions').delete()
          .eq('message_id', message.id).eq('user_id', user.id).eq('emoji', emoji)
      : supabase.from('oye_reactions').insert({ message_id: message.id, user_id: user.id, emoji })
    const { error: e } = await q
    if (e) return fail(e)
    loadMessages(selectedId)
  }

  async function deleteMessage(message) {
    if (!confirm('¿Borrar este mensaje para todos?')) return
    if (message.sender_id !== user.id) {
      await adminRpc('oye_admin_delete_message', { p_message: message.id })
      return
    }
    const { error: e } = await supabase.from('oye_messages')
      .update({ body: '', deleted_at: new Date().toISOString() }).eq('id', message.id)
    if (e) return fail(e)
    if (message.attachment_path) {
      await supabase.storage.from('oye-attachments').remove([message.attachment_path])
    }
    loadMessages(selectedId); loadAll()
  }

  async function setPrefs(convId, prefs) {
    const { error: e } = await supabase.rpc('oye_set_conversation_prefs', {
      p_conversation: convId,
      p_pinned: prefs.pinned ?? null,
      p_archived: prefs.archived ?? null,
      p_muted: prefs.muted ?? null,
    })
    if (e) return fail(e)
    loadAll()
  }

  async function setRelation(otherId, patch) {
    const cur = relationFor(otherId) || { favorite: false, blocked: false }
    const { error: e } = await supabase.from('oye_relations').upsert({
      user_id: user.id, other_id: otherId,
      favorite: patch.favorite ?? cur.favorite,
      blocked: patch.blocked ?? cur.blocked,
    })
    if (e) return fail(e)
    loadAll()
  }

  function onDraftChange(value) {
    setDraft(value)
    const now = Date.now()
    if (typingChannelRef.current && now - lastTypingRef.current > 1500) {
      lastTypingRef.current = now
      typingChannelRef.current.send({ type: 'broadcast', event: 'typing', payload: { user_id: user.id } })
    }
  }

  const unread = (conv) => {
    const mine = myMember(conv.id)
    if (!mine) return 0
    return recent.filter((m) => m.conversation_id === conv.id && m.sender_id !== user?.id
      && new Date(m.created_at) > new Date(mine.last_read_at)).length
  }
  const preview = (conv) => {
    const m = recent.find((x) => x.conversation_id === conv.id)
    if (!m) return conv.type === 'group' ? 'Grupo nuevo' : 'Di hola 👋'
    if (m.deleted_at) return 'Mensaje borrado'
    const who = m.sender_id === user?.id ? 'Tú: ' : conv.type === 'group' ? `${profileById[m.sender_id]?.display_name || ''}: ` : ''
    return who + (m.body || (m.kind === 'image' ? '📷 Foto' : m.kind === 'audio' ? '🎙️ Nota de voz' : '📎 Archivo'))
  }
  const q = search.trim().toLowerCase()
  const visibleConvs = conversations
    .filter((c) => Boolean(myMember(c.id)?.archived) === (view === 'archived'))
    .filter((c) => !q || convTitle(c).toLowerCase().includes(q))
    .sort((a, b) => (myMember(b.id)?.pinned - myMember(a.id)?.pinned)
      || new Date(b.last_message_at) - new Date(a.last_message_at))
  const people = profiles
    .filter((p) => p.id !== user?.id)
    .filter((p) => !q || p.display_name.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))
    .sort((a, b) => Boolean(relationFor(b.id)?.favorite) - Boolean(relationFor(a.id)?.favorite)
      || a.display_name.localeCompare(b.display_name))
  const recentPeople = [...new Map(conversations
    .filter((c) => c.type === 'direct')
    .map((c) => [otherProfile(c)?.id, { conv: c, person: otherProfile(c) }])
    .filter(([id]) => id)).values()]
    .sort((a, b) => isOnline(b.person) - isOnline(a.person)).slice(0, 10)

  const profileReady = !user || profileLoadedFor === user.id

  if (!isConfigured) return (
    <div className="center-screen">
      <div className="card">
        <div className="logo">O</div><h1>OyeChat</h1>
        <p>Falta conectar Supabase. Pon <code>VITE_SUPABASE_URL</code> y{' '}
        <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> en los <b>Actions secrets</b> de
        GitHub (o en tu archivo <code>.env</code> si lo corres en tu PC) y vuelve a publicar.</p>
        <p className="muted">Los pasos exactos están en el README del proyecto.</p>
      </div>
    </div>
  )
  if (verification?.status === 'recovery') return (
    <RecoveryScreen
      lang={lang} onToggleLang={toggleLang}
      ready={authReady}
      user={user}
      onDone={() => { clearAuthCallbackUrl(); setVerification(null) }}
    />
  )
  if (verification) return (
    <VerificationScreen
      lang={lang} onToggleLang={toggleLang}
      verification={verification}
      ready={(authReady && profileReady) || verificationTimedOut}
      user={user}
      profile={profile}
      onContinue={() => { clearAuthCallbackUrl(); setVerification(null) }}
    />
  )
  if (!authReady) return <div className="center-screen"><div className="logo pulse">O</div></div>
  if (!user) return <AuthScreen theme={theme} setTheme={setTheme} lang={lang} onToggleLang={toggleLang} />
  if (!profileReady) return <div className="center-screen"><div className="logo pulse">O</div></div>
  if (!profile) return (
    <ProfileSetup lang={lang} onToggleLang={toggleLang} user={user} onDone={(p) => { setProfile(p); setEditName(p.display_name); setEditBio(p.bio || '') }} />
  )

  if (adminLoaded && myRestriction?.banned) return (
    <div className="center-screen">
      <main className="card banned-card">
        <div className="banned-mark">🚫</div>
        <h1>Cuenta baneada</h1>
        <p className="muted">Un admin baneó esta cuenta de OyeChat. No puedes enviar mensajes ni entrar a los chats.</p>
        {myRestriction.reason && <p className="notice">{myRestriction.reason}</p>}
        <button className="primary" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
      </main>
    </div>
  )

  const selectedOther = selected ? otherProfile(selected) : null
  const selectedMine = selected ? myMember(selected.id) : null
  const iBlocked = selectedOther ? relationFor(selectedOther.id)?.blocked : false
  const typingNames = Object.keys(typing).map((id) => profileById[id]?.display_name).filter(Boolean)
  const groupRole = selectedMine?.role
  const canModerate = (perm) => ['owner', 'admin'].includes(groupRole) || can(perm)
  const cantSendReason = myRestriction?.muted
    ? '🔇 Un admin te silenció en todo OyeChat.'
    : selectedMine?.admin_muted
      ? '🔇 Estás silenciado en este grupo.'
      : selected?.type === 'group' && selected.locked && !['owner', 'admin'].includes(groupRole) && !can('manage_groups')
        ? '🔐 Grupo bloqueado: solo admins pueden escribir.'
        : ''

  return (
    <div className={`shell ${mobileChat ? 'mobile-chat' : ''} ${showDetails ? 'with-details' : ''} ${isSocial ? 'social-shell' : ''} ${view === 'comunidad' ? 'comunidad-shell' : ''}`}>
      {error && <div className="toast">{error}</div>}

      <nav className="rail">
        <div className="rail-brand"><div className="logo">O</div><b>OyeChat</b></div>
        <button className={view === 'tarima' ? 'on' : ''} title="Mi Tarima 🎤 tu perfil" aria-label="Mi Tarima, tu perfil" onClick={() => goSocial('tarima')}><span className="rail-icon">🎤</span><span className="rail-label">Mi Tarima</span></button>
        <button className={view === 'esquina' ? 'on' : ''} title="La Esquina 🌆 los oyes de OyeChat" aria-label="La Esquina, los oyes de OyeChat" onClick={() => goSocial('esquina')}><span className="rail-icon">🌆</span><span className="rail-label">La Esquina</span></button>
        <button className={`rail-avisos ${view === 'avisos' ? 'on' : ''}`}
          title={socialUnread ? `Avisos 🔔 ${socialUnread} sin leer` : 'Avisos 🔔'}
          aria-label={socialUnread ? `Avisos, ${socialUnread} sin leer` : 'Avisos'}
          onClick={() => goSocial('avisos')}>
          <span className="rail-icon">🔔{socialUnread > 0 && <i className="rail-badge">{socialUnread > 99 ? '99+' : socialUnread}</i>}</span><span className="rail-label">Avisos</span>
        </button>
        <span className="rail-divider" />
        <button className={view === 'chats' ? 'on' : ''} title="Chats" onClick={() => { setView('chats'); setMobileChat(false) }}><span className="rail-icon">💬</span><span className="rail-label">Chats</span></button>
        <button className={view === 'people' ? 'on' : ''} title="Personas" onClick={() => { setView('people'); setMobileChat(false) }}><span className="rail-icon">👥</span><span className="rail-label">Personas</span></button>
        <button className={view === 'explore' ? 'on' : ''} title="Grupos públicos" onClick={() => { setView('explore'); setMobileChat(false) }}><span className="rail-icon">🌐</span><span className="rail-label">Grupos públicos</span></button>
        <button className={view === 'archived' ? 'on' : ''} title="Archivados" onClick={() => { setView('archived'); setMobileChat(false) }}><span className="rail-icon">🗄️</span><span className="rail-label">Archivados</span></button>
        <button className={view === 'comunidad' ? 'on' : ''} title="Comunidad, seguridad y código abierto" onClick={() => { setView('comunidad'); setMobileChat(false); setShowDetails(false) }}><span className="rail-icon">🛡️</span><span className="rail-label">Comunidad</span></button>
        {myAdmin && <button className={`rail-crown ${view === 'admin' ? 'on' : ''}`} title="Panel admin" onClick={() => { setView('admin'); setMobileChat(false) }}><span className="rail-icon">👑</span><span className="rail-label">Panel admin</span></button>}
        <button className={view === 'settings' ? 'on' : ''} title="Ajustes" onClick={() => { setView('settings'); setMobileChat(false) }}><span className="rail-icon">⚙️</span><span className="rail-label">Ajustes</span></button>
        <button title="Acerca de OyeChat" aria-label="Acerca de OyeChat" onClick={() => setShowAbout(true)}><span className="rail-icon">ℹ️</span><span className="rail-label">Acerca de</span></button>
        <button className="rail-pupa" title="Pregúntale a Pupa" aria-label="Pregúntale a Pupa" onClick={() => setShowPupa(true)}><span className="rail-icon">👮</span><span className="rail-label">Pupa</span></button>
        <span className="rail-spacer" />
        <button title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><span className="rail-icon">{theme === 'dark' ? '☀️' : '🌙'}</span><span className="rail-label">{theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span></button>
        <LangToggle rail lang={lang} onToggle={toggleLang} />
      </nav>

      <Social
        user={user}
        profile={profile}
        profiles={profiles}
        adminsById={adminsById}
        can={can}
        muted={Boolean(myRestriction?.muted)}
        blockedIds={relations.filter((r) => r.blocked).map((r) => r.other_id)}
        active={isSocial}
        nav={socialNav}
        onUnread={setSocialUnread}
        onActivate={activateSocial}
        fail={fail}
        startDirect={startDirect}
        onProfileUpdated={(updated) => {
          setProfile(updated); setEditName(updated.display_name); setEditBio(updated.bio || '')
          loadAll()
        }}
      />

      {view === 'comunidad' && (
        <Comunidad
          groups={conversations.filter((c) => c.type === 'group')
            .map((c) => ({ ...c, myRole: myMember(c.id)?.role }))}
          myAdmin={myAdmin}
          onOpenGroupSecurity={(id) => { setView('chats'); openConversation(id); setShowDetails(true) }}
          onExplore={() => { setView('explore'); setMobileChat(false) }}
          onNewGroup={() => setShowGroup(true)}
          onSettings={() => { setView('settings'); setMobileChat(false) }}
          onAdmin={() => { setView('admin'); setMobileChat(false) }}
          onPupa={() => setShowPupa(true)}
          onAbout={() => setShowAbout(true)}
          onChats={() => { setView('chats'); setMobileChat(false) }}
        />
      )}

      <aside className="pane-list">
        <header className="list-head">
          <h1>{view === 'people' ? 'Personas' : view === 'explore' ? 'Grupos públicos' : view === 'admin' ? 'Panel admin' : view === 'archived' ? 'Archivados' : view === 'settings' ? 'Ajustes' : 'OyeChat'}</h1>
          {!['settings', 'admin'].includes(view) && <button className="primary small" onClick={() => setShowGroup(true)}>+ Grupo</button>}
        </header>

        {view !== 'settings' && (
          <input className="search" placeholder="Buscar chats, personas o mensajes…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        )}

        {view === 'chats' && recentPeople.length > 0 && !q && (
          <div className="recent-row">
            {recentPeople.map(({ conv, person }) => (
              <button key={person.id} onClick={() => openConversation(conv.id)}>
                <Avatar profile={person} size={52} />
                <span><UserName profile={person} adminsById={adminsById} text={person.display_name.split(' ')[0]} /></span>
              </button>
            ))}
          </div>
        )}

        <div className="list-scroll">
          {loading && <p className="muted pad">Cargando…</p>}

          {(view === 'chats' || view === 'archived') && (
            <>
              {!loading && !visibleConvs.length && (
                <div className="empty">
                  <p>{view === 'archived' ? 'No tienes chats archivados.' : 'Todavía no tienes chats.'}</p>
                  {view === 'chats' && <button className="primary" onClick={() => setView('people')}>Buscar personas</button>}
                </div>
              )}
              {visibleConvs.map((conv) => {
                const mine = myMember(conv.id)
                const n = unread(conv)
                return (
                  <button key={conv.id} className={`conv ${conv.id === selectedId ? 'on' : ''}`}
                    onClick={() => openConversation(conv.id)}>
                    <Avatar profile={otherProfile(conv)} title={convTitle(conv)} size={48} />
                    <span className="conv-main">
                      <span className="conv-top">
                        <b>{mine?.pinned ? '📌 ' : ''}{renderConvTitle(conv)}</b>
                        <small>{fmtTime(conv.last_message_at)}</small>
                      </span>
                      <span className="conv-bottom">
                        <small className={n ? 'strong' : ''}>{preview(conv)}</small>
                        {mine?.muted && <small>🔕</small>}
                        {n > 0 && <i className="badge">{n > 99 ? '99+' : n}</i>}
                      </span>
                    </span>
                  </button>
                )
              })}
              {msgResults.length > 0 && (
                <>
                  <h3 className="section">Mensajes encontrados</h3>
                  {msgResults.map((m) => {
                    const conv = conversations.find((c) => c.id === m.conversation_id)
                    if (!conv) return null
                    return (
                      <button key={m.id} className="conv" onClick={() => { setView('chats'); openConversation(conv.id) }}>
                        <Avatar profile={profileById[m.sender_id]} size={40} />
                        <span className="conv-main">
                          <b>{renderConvTitle(conv)}</b>
                          <small>{profileById[m.sender_id]?.display_name}: {m.body}</small>
                        </span>
                      </button>
                    )
                  })}
                </>
              )}
            </>
          )}

          {view === 'people' && (
            <>
              {!people.length && <div className="empty"><p>No hay más personas todavía. Invita a alguien a crear su cuenta y aparecerá aquí.</p></div>}
              {people.map((p) => {
                const rel = relationFor(p.id)
                return (
                  <div key={p.id} className="person">
                    <Avatar profile={p} size={48} />
                    <span className="conv-main">
                      <b>{rel?.favorite ? '⭐ ' : ''}<UserName profile={p} adminsById={adminsById} /></b>
                      <small>@{p.username}{isOnline(p) ? ' · en línea' : ''}{p.bio ? ` · ${p.bio}` : ''}</small>
                    </span>
                    <button title="Ver su tarima 🎤" onClick={() => goSocial('tarima', p.id)}>🎤</button>
                    <button title="Favorito" onClick={() => setRelation(p.id, { favorite: !rel?.favorite })}>⭐</button>
                    {rel?.blocked
                      ? <button className="ghost small" onClick={() => setRelation(p.id, { blocked: false })}>Desbloquear</button>
                      : <button className="primary small" onClick={() => startDirect(p.id)}>Chatear</button>}
                  </div>
                )
              })}
            </>
          )}

          {view === 'explore' && (
            <>
              {!publicGroups.filter((g) => !q || g.title.toLowerCase().includes(q)).length
                && <div className="empty"><p>No hay grupos públicos todavía. Crea uno con + Grupo y elige Público.</p></div>}
              {publicGroups.filter((g) => !q || g.title.toLowerCase().includes(q)).map((g) => (
                <div key={g.id} className="person">
                  <Avatar title={g.title} size={48} />
                  <span className="conv-main">
                    <b>🌐 {g.title}{g.locked ? ' 🔐' : ''}</b>
                    <small>{g.member_count} miembros{g.description ? ` · ${g.description}` : ''}</small>
                  </span>
                  {g.banned ? <small className="danger-text">🚫 Baneado</small>
                    : g.joined ? <button className="ghost small" onClick={() => { setView('chats'); openConversation(g.id) }}>Abrir</button>
                    : <button className="primary small" onClick={async () => {
                        const id = await adminRpc('oye_join_public_group', { p_conversation: g.id })
                        if (id) { setView('chats'); openConversation(id) }
                      }}>Unirme</button>}
                </div>
              ))}
              <p className="muted small-text pad">🔒 Los grupos privados no salen aquí: solo se entra por invitación.</p>
            </>
          )}

          {view === 'admin' && myAdmin && (
            <AdminPanel user={user} profiles={profiles} admins={admins} adminsById={adminsById}
              restrictions={restrictions} myAdmin={myAdmin} can={can} query={search}
              fail={fail} onChanged={() => loadAll()} />
          )}

          {view === 'settings' && (
            <div className="settings">
              <div className="settings-me">
                <Avatar profile={profile} size={72} />
                <b><UserName profile={profile} adminsById={adminsById} /></b><small>@{profile.username}{myAdmin?.is_super ? ' · SUPER ADMIN' : myAdmin ? ' · admin' : ''}</small>
                <label className="ghost small file-label">
                  Cambiar foto
                  <input type="file" accept="image/*" hidden onChange={async (e) => {
                    const file = e.target.files?.[0]; if (!file) return
                    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
                    const path = `${user.id}/avatar-${Date.now()}.${ext}`
                    const { error: e1 } = await supabase.storage.from('oye-avatars').upload(path, file)
                    if (e1) return fail(e1)
                    const { data } = supabase.storage.from('oye-avatars').getPublicUrl(path)
                    const { data: updated, error: e2 } = await supabase.from('oye_profiles')
                      .update({ avatar_url: data.publicUrl }).eq('id', user.id).select().single()
                    if (e2) return fail(e2)
                    setProfile(updated); loadAll()
                  }} />
                </label>
              </div>
              <label>Nombre<input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={60} /></label>
              <label>Bio<textarea value={editBio} onChange={(e) => setEditBio(e.target.value)} maxLength={240} rows={3} /></label>
              <button className="primary" onClick={async () => {
                const { data, error: e } = await supabase.from('oye_profiles')
                  .update({ display_name: editName.trim() || profile.display_name, bio: editBio })
                  .eq('id', user.id).select().single()
                if (e) return fail(e)
                setProfile(data); loadAll()
              }}>Guardar perfil</button>

              <h3 className="section">Apariencia y avisos</h3>
              <button className="ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? '☀️ Cambiar a modo claro' : '🌙 Cambiar a modo oscuro'}
              </button>
              <button className="ghost" onClick={async () => {
                if (!notificationsOn && 'Notification' in window) await Notification.requestPermission()
                const next = !notificationsOn
                setNotificationsOn(next); localStorage.setItem('oye-notif', next ? '1' : '0')
              }}>{notificationsOn ? '🔔 Notificaciones del navegador: sí' : '🔕 Notificaciones del navegador: no'}</button>
              <p className="muted small-text">Los avisos llegan mientras la página está abierta en una pestaña. No hay notificaciones push ni llamadas con la página cerrada.</p>

              <h3 className="section">Bloqueados</h3>
              {relations.filter((r) => r.blocked).length === 0 && <p className="muted">Nadie bloqueado.</p>}
              {relations.filter((r) => r.blocked).map((r) => (
                <div key={r.other_id} className="person">
                  <Avatar profile={profileById[r.other_id]} size={36} />
                  <span className="conv-main"><b><UserName profile={profileById[r.other_id]} adminsById={adminsById} /></b></span>
                  <button className="ghost small" onClick={() => setRelation(r.other_id, { blocked: false })}>Desbloquear</button>
                </div>
              ))}
              <button className="danger" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
            </div>
          )}
        </div>
      </aside>

      <main className="pane-chat">
        {!selected ? (
          <div className="empty big">
            <div className="logo big-logo">O</div>
            <h2>Oye, {profile.display_name.split(' ')[0]} 👋</h2>
            <p>Elige un chat o busca a alguien en Personas para empezar.</p>
          </div>
        ) : (
          <>
            <header className="chat-head">
              <button className="back" onClick={() => setMobileChat(false)}>‹</button>
              <Avatar profile={selectedOther} title={convTitle(selected)} size={44} />
              <span className="conv-main">
                <b>{renderConvTitle(selected)}</b>
                <small>
                  {typingNames.length
                    ? `${typingNames.join(', ')} está escribiendo…`
                    : selected.type === 'group'
                      ? `${convMembers(selected.id).length} miembros · ${selected.visibility === 'public' ? '🌐 público' : '🔒 privado'}${selected.locked ? ' · 🔐 bloqueado' : ''}`
                      : isOnline(selectedOther) ? 'en línea' : selectedOther ? `última vez ${fmtTime(selectedOther.last_seen)}` : ''}
                </small>
              </span>
              {selected.type === 'direct' && selectedOther && !iBlocked && (
                <span className="call-actions">
                  <button type="button" title={`Llamada de audio con ${selectedOther.display_name}`}
                    aria-label={`Llamada de audio con ${selectedOther.display_name}`}
                    onClick={() => callManagerRef.current?.startCall(selectedOther, 'audio')}>📞</button>
                  <button type="button" title={`Videollamada con ${selectedOther.display_name}`}
                    aria-label={`Videollamada con ${selectedOther.display_name}`}
                    onClick={() => callManagerRef.current?.startCall(selectedOther, 'video')}>🎥</button>
                </span>
              )}
              <button title="Detalles" onClick={() => setShowDetails(!showDetails)}>ⓘ</button>
            </header>

            <div className="messages">
              {!messages.length && <div className="empty"><p>Sin mensajes todavía. Rompe el hielo 👋</p></div>}
              {messages.map((m) => {
                const mine = m.sender_id === user.id
                const sender = profileById[m.sender_id]
                const replied = m.reply_to ? messages.find((x) => x.id === m.reply_to) : null
                const rx = reactions.filter((r) => r.message_id === m.id)
                const grouped = Object.entries(rx.reduce((acc, r) => ((acc[r.emoji] = (acc[r.emoji] || 0) + 1), acc), {}))
                return (
                  <div key={m.id} className={`msg-row ${mine ? 'mine' : ''}`}>
                    {!mine && <Avatar profile={sender} size={30} />}
                    <div className="bubble-wrap">
                      {selected.type === 'group' && <small className="sender-name"><UserName profile={sender} adminsById={adminsById} /></small>}
                      <div className={`bubble ${m.deleted_at ? 'deleted' : ''}`}>
                        {replied && (
                          <div className="quote">
                            <b><UserName profile={profileById[replied.sender_id]} adminsById={adminsById} /></b>
                            <span>{replied.deleted_at ? 'Mensaje borrado' : replied.body || 'Adjunto'}</span>
                          </div>
                        )}
                        {m.deleted_at ? <em>Mensaje borrado</em> : (<>
                          <Attachment message={m} />
                          {m.body && <p>{m.body}</p>}
                        </>)}
                        <small className="msg-time">{fmtTime(m.created_at)}{m.edited_at && !m.deleted_at ? ' · editado' : ''}</small>
                      </div>
                      {grouped.length > 0 && (
                        <div className="rx-row">
                          {grouped.map(([emoji, n]) => (
                            <button key={emoji} onClick={() => toggleReaction(m, emoji)}>{emoji} {n}</button>
                          ))}
                        </div>
                      )}
                      {!m.deleted_at && (
                        <div className="msg-actions">
                          <button title="Reaccionar" onClick={() => setReactFor(reactFor === m.id ? null : m.id)}>😀</button>
                          <button title="Responder" onClick={() => { setReplyTo(m); setEditing(null) }}>↩️</button>
                          {mine && m.body && <button title="Editar" onClick={() => { setEditing(m); setDraft(m.body); setReplyTo(null) }}>✏️</button>}
                          {(mine || (selected.type === 'group' && (can('delete_messages') || ['owner', 'admin'].includes(groupRole)))) && <button title="Borrar" onClick={() => deleteMessage(m)}>🗑️</button>}
                        </div>
                      )}
                      {reactFor === m.id && (
                        <div className="react-picker">
                          {REACTIONS.map((e) => <button key={e} onClick={() => toggleReaction(m, e)}>{e}</button>)}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </div>

            {(replyTo || editing) && (
              <div className="composer-note">
                <span>{editing ? 'Editando mensaje' : `Respondiendo a ${profileById[replyTo.sender_id]?.display_name}: ${replyTo.body || 'adjunto'}`}</span>
                <button onClick={() => { setReplyTo(null); setEditing(null); setDraft('') }}>✕</button>
              </div>
            )}
            {showEmoji && (
              <div className="emoji-picker">
                {EMOJIS.map((e) => <button key={e} type="button" onClick={() => setDraft(draft + e)}>{e}</button>)}
              </div>
            )}
            {iBlocked ? (
              <div className="composer-note blocked">
                <span>Bloqueaste a esta persona.</span>
                <button className="ghost small" onClick={() => setRelation(selectedOther.id, { blocked: false })}>Desbloquear</button>
              </div>
            ) : cantSendReason ? (
              <div className="composer-note blocked"><span>{cantSendReason}</span></div>
            ) : (
              <form className="composer" onSubmit={sendText}>
                <button type="button" title="Emojis" onClick={() => setShowEmoji(!showEmoji)}>😀</button>
                <button type="button" title="Foto o archivo" onClick={() => fileRef.current?.click()}>📎</button>
                <input ref={fileRef} type="file" hidden onChange={(e) => { uploadAndSend(e.target.files?.[0]); e.target.value = '' }} />
                <textarea rows={1} placeholder={recording ? 'Grabando… pulsa ⏹ para enviar' : 'Escribe un mensaje…'}
                  value={draft} onChange={(e) => onDraftChange(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) sendText(e) }} />
                {draft.trim()
                  ? <button className="send" title="Enviar">➤</button>
                  : <button type="button" className={recording ? 'send rec' : 'send'} title="Nota de voz" onClick={toggleRecording}>{recording ? '⏹' : '🎙️'}</button>}
              </form>
            )}
          </>
        )}
      </main>

      {selected && showDetails && (
        <aside className="pane-details">
          <button className="close-x" onClick={() => setShowDetails(false)}>✕</button>
          <div className="settings-me">
            <Avatar profile={selectedOther} title={convTitle(selected)} size={76} />
            <b>{renderConvTitle(selected)}</b>
            <small>{selected.type === 'group' ? selected.description || 'Grupo' : `@${selectedOther?.username || ''}`}</small>
            {selectedOther?.bio && <p className="muted">{selectedOther.bio}</p>}
          </div>

          <div className="detail-actions">
            <button className="ghost" onClick={() => setPrefs(selected.id, { pinned: !selectedMine?.pinned })}>
              {selectedMine?.pinned ? '📌 Quitar de arriba' : '📌 Fijar arriba'}</button>
            <button className="ghost" onClick={() => setPrefs(selected.id, { muted: !selectedMine?.muted })}>
              {selectedMine?.muted ? '🔔 Activar avisos' : '🔕 Silenciar'}</button>
            <button className="ghost" onClick={() => setPrefs(selected.id, { archived: !selectedMine?.archived })}>
              {selectedMine?.archived ? '🗄️ Desarchivar' : '🗄️ Archivar'}</button>
            {selectedOther && (
              <>
                <button className="ghost" onClick={() => setRelation(selectedOther.id, { favorite: !relationFor(selectedOther.id)?.favorite })}>
                  {relationFor(selectedOther.id)?.favorite ? '⭐ Quitar favorito' : '⭐ Favorito'}</button>
                <button className="ghost" onClick={() => setRelation(selectedOther.id, { blocked: !iBlocked })}>
                  {iBlocked ? '✅ Desbloquear' : '🚫 Bloquear'}</button>
              </>
            )}
          </div>

          {selected.type === 'group' && (
            <>
              <div className="group-badges">
                <span>{selected.visibility === 'public' ? '🌐 Público' : '🔒 Privado · solo invitación'}</span>
                {selected.locked && <span>🔐 Bloqueado</span>}
              </div>
              {(canModerate('manage_groups')) && (
                <div className="detail-actions">
                  <button className="ghost" onClick={async () => {
                    const title = prompt('Nombre del grupo', selected.title)
                    if (!title?.trim()) return
                    const description = prompt('Descripción', selected.description || '') ?? selected.description
                    adminRpc('oye_update_group_settings', { p_conversation: selected.id, p_title: title.trim(),
                      p_description: description || '', p_visibility: selected.visibility || 'private', p_locked: Boolean(selected.locked) })
                  }}>✏️ Editar grupo</button>
                  <button className="ghost" onClick={() => adminRpc('oye_update_group_settings', {
                    p_conversation: selected.id, p_title: selected.title, p_description: selected.description || '',
                    p_visibility: selected.visibility === 'public' ? 'private' : 'public', p_locked: Boolean(selected.locked) })}>
                    {selected.visibility === 'public' ? '🔒 Hacer privado' : '🌐 Hacer público'}</button>
                  <button className="ghost" onClick={() => adminRpc('oye_update_group_settings', {
                    p_conversation: selected.id, p_title: selected.title, p_description: selected.description || '',
                    p_visibility: selected.visibility || 'private', p_locked: !selected.locked })}>
                    {selected.locked ? '🔓 Desbloquear chat' : '🔐 Bloquear chat (solo admins)'}</button>
                </div>
              )}
              <h3 className="section">Miembros ({convMembers(selected.id).length})</h3>
              {convMembers(selected.id).map((m) => {
                const person = profileById[m.user_id]
                const targetSuper = adminsById[m.user_id]?.is_super
                const showTools = m.user_id !== user.id && !targetSuper
                  && (canModerate('kick') || canModerate('mute') || canModerate('ban') || groupRole === 'owner' || can('manage_groups'))
                return (
                <div key={m.user_id} className="admin-card">
                  <div className="person">
                    <Avatar profile={person} size={36} />
                    <span className="conv-main">
                      <b><UserName profile={person} adminsById={adminsById} /></b>
                      <small>{m.role === 'owner' ? 'dueño' : m.role === 'admin' ? 'admin del grupo' : 'miembro'}{m.admin_muted ? ' · 🔇 silenciado' : ''}</small>
                    </span>
                  </div>
                  {showTools && (
                    <div className="admin-actions">
                      {(groupRole === 'owner' || can('manage_groups')) && m.role !== 'owner' && (
                        <button className="ghost small" onClick={() => adminRpc('oye_set_group_role',
                          { p_conversation: selected.id, p_user: m.user_id, p_role: m.role === 'admin' ? 'member' : 'admin' })}>
                          {m.role === 'admin' ? 'Quitar admin' : '⭐ Admin'}</button>
                      )}
                      {canModerate('mute') && (m.role !== 'owner' || myAdmin?.is_super) && (
                        <button className="ghost small" onClick={() => adminRpc('oye_mute_group_member',
                          { p_conversation: selected.id, p_user: m.user_id, p_muted: !m.admin_muted })}>
                          {m.admin_muted ? '🔊 Activar' : '🔇 Silenciar'}</button>
                      )}
                      {canModerate('kick') && m.role !== 'owner' && (
                        <button className="ghost small" onClick={() => {
                          if (confirm(`¿Sacar a ${person?.display_name} del grupo?`))
                            adminRpc('oye_remove_group_member', { p_conversation: selected.id, p_user: m.user_id })
                        }}>Sacar</button>
                      )}
                      {canModerate('ban') && m.role !== 'owner' && (
                        <button className="ghost small danger-text" onClick={() => {
                          if (confirm(`¿Banear a ${person?.display_name} de este grupo? No podrá volver.`))
                            adminRpc('oye_ban_group_member', { p_conversation: selected.id, p_user: m.user_id, p_banned: true })
                        }}>🚫 Banear</button>
                      )}
                    </div>
                  )}
                </div>
                )
              })}
              {groupBans.filter((b) => b.conversation_id === selected.id).length > 0 && canModerate('ban') && (
                <>
                  <h3 className="section">Baneados del grupo</h3>
                  {groupBans.filter((b) => b.conversation_id === selected.id).map((b) => (
                    <div key={b.user_id} className="person">
                      <Avatar profile={profileById[b.user_id]} size={36} />
                      <span className="conv-main"><b><UserName profile={profileById[b.user_id]} adminsById={adminsById} /></b><small>🚫 baneado</small></span>
                      <button className="ghost small" onClick={() => adminRpc('oye_ban_group_member',
                        { p_conversation: selected.id, p_user: b.user_id, p_banned: false })}>Desbanear</button>
                    </div>
                  ))}
                </>
              )}
              {canModerate('manage_groups') && (
                <div className="add-member">
                  <select value={addMemberId} onChange={(e) => setAddMemberId(e.target.value)}>
                    <option value="">Invitar persona…</option>
                    {profiles.filter((x) => !convMembers(selected.id).some((m) => m.user_id === x.id)
                      && !groupBans.some((b) => b.conversation_id === selected.id && b.user_id === x.id))
                      .map((x) => <option key={x.id} value={x.id}>{x.display_name} (@{x.username})</option>)}
                  </select>
                  <button className="primary small" disabled={!addMemberId} onClick={async () => {
                    if (await adminRpc('oye_add_group_member', { p_conversation: selected.id, p_user: addMemberId })) setAddMemberId('')
                  }}>Invitar</button>
                </div>
              )}
              {(groupRole === 'owner' || can('manage_groups')) && (
                <button className="danger" onClick={async () => {
                  if (!confirm(`¿Borrar el grupo “${selected.title}” para siempre?`)) return
                  if (await adminRpc('oye_delete_group', { p_conversation: selected.id })) {
                    setSelectedId(null); setShowDetails(false); setMobileChat(false)
                  }
                }}>🗑️ Borrar grupo</button>
              )}
              <button className="danger" onClick={async () => {
                if (!confirm('¿Salir de este grupo?')) return
                const { error: e } = await supabase.rpc('oye_leave_conversation', { p_conversation: selected.id })
                if (e) return fail(e)
                setSelectedId(null); setShowDetails(false); setMobileChat(false); loadAll()
              }}>Salir del grupo</button>
            </>
          )}
        </aside>
      )}

      {showGroup && (
        <div className="modal-back" onClick={() => setShowGroup(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Grupo nuevo</h2>
            <input placeholder="Nombre del grupo" value={groupTitle} maxLength={80}
              onChange={(e) => setGroupTitle(e.target.value)} autoFocus />
            <div className="visibility-picker">
              <button type="button" className={groupVisibility === 'private' ? 'on' : ''} onClick={() => setGroupVisibility('private')}>
                <b>🔒 Privado</b><small>Solo invitación. No sale en la lista pública.</small>
              </button>
              <button type="button" className={groupVisibility === 'public' ? 'on' : ''} onClick={() => setGroupVisibility('public')}>
                <b>🌐 Público</b><small>Cualquiera lo encuentra y se puede unir.</small>
              </button>
            </div>
            <div className="pick-list">
              {profiles.filter((p) => p.id !== user.id && !relationFor(p.id)?.blocked).map((p) => (
                <label key={p.id} className="person">
                  <input type="checkbox" checked={groupSel.includes(p.id)}
                    onChange={(e) => setGroupSel(e.target.checked ? [...groupSel, p.id] : groupSel.filter((x) => x !== p.id))} />
                  <Avatar profile={p} size={36} />
                  <span className="conv-main"><b><UserName profile={p} adminsById={adminsById} /></b><small>@{p.username}</small></span>
                </label>
              ))}
              {profiles.length <= 1 && <p className="muted">Todavía no hay otras cuentas. Puedes crear el grupo y añadir gente después.</p>}
            </div>
            <div className="modal-actions">
              <button className="ghost" onClick={() => setShowGroup(false)}>Cancelar</button>
              <button className="primary" onClick={createGroup}>Crear grupo</button>
            </div>
          </div>
        </div>
      )}

      {showAbout && <AboutUs onClose={() => setShowAbout(false)} />}
      {showPupa && <PupaAssistant onClose={() => setShowPupa(false)} />}

      <CallManager
        ref={callManagerRef}
        user={user}
        profile={profile}
        profiles={profiles}
        blockedIds={relations.filter((r) => r.blocked).map((r) => r.other_id)}
        adminsById={adminsById}
      />
    </div>
  )
}

function VerificationScreen({ verification, ready, user, profile, onContinue, lang, onToggleLang }) {
  const verified = verification.status === 'verified'
  const expired = verification.code === 'otp_expired'
  const buttonText = verified && !ready
    ? 'Preparando tu cuenta…'
    : verified
      ? user ? (profile ? 'Entrar a OyeChat' : 'Crear mi perfil') : 'Iniciar sesión'
      : user ? 'Volver a OyeChat' : 'Volver a iniciar sesión'

  return (
    <div className="center-screen verify-screen">
      <main className={`card verify-card ${verified ? 'is-verified' : 'is-error'}`}>
        <div className="verify-mark" aria-hidden="true">
          <span className="verify-ring" />
          <div className="logo verify-logo">O</div>
          <span className="verify-badge">
            <svg viewBox="0 0 24 24" focusable="false">
              {verified
                ? <path className="verify-check" d="M5 12.5 10 17.5 19 7" />
                : <path className="verify-cross" d="M7 7 17 17M17 7 7 17" />}
            </svg>
          </span>
        </div>
        <p className="verify-eyebrow">OyeChat</p>
        <h1>{verified ? '¡Cuenta verificada!' : 'Este enlace ya no funciona'}</h1>
        <p className="verify-text">
          {verified
            ? 'Tu correo quedó confirmado, mi hermano. Ya estás dentro: ahora sí, a chatear.'
            : expired
              ? 'El enlace de verificación venció o ya fue usado. No pasa nada: vuelve a iniciar sesión para seguir.'
              : 'El enlace de verificación no es válido o ya fue usado. Vuelve a iniciar sesión para seguir.'}
        </p>
        <button
          type="button"
          className="primary verify-button"
          disabled={verified && !ready}
          onClick={onContinue}
        >
          {buttonText}
        </button>
        <p className="verify-note">
          {verified && !ready
            ? 'Un momentito, estamos cargando tu sesión…'
            : 'Chats, grupos, fotos y notas de voz.'}
        </p>
        <LangToggle lang={lang} onToggle={onToggleLang} />
      </main>
    </div>
  )
}

function RecoveryScreen({ ready, user, onDone, lang, onToggleLang }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(ev) {
    ev.preventDefault(); setMsg('')
    if (password.length < 8) return setMsg('Usa al menos 8 caracteres, boss.')
    if (password !== confirm) return setMsg('Las contraseñas no coinciden.')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setMsg(error.message)
    setDone(true)
  }

  return (
    <div className="center-screen">
      <form className="card" onSubmit={submit}>
        <div className="logo big-logo">O</div>
        <h1>{done ? '¡Contraseña cambiada! 🔐' : 'Nueva contraseña'}</h1>
        <p className="muted">
          {done
            ? 'Listo, mi hermano. Ya puedes entrar con tu contraseña nueva.'
            : ready && !user
              ? 'Este enlace venció o ya fue usado. Vuelve a pedir uno desde “¿Olvidaste tu contraseña?”'
              : 'Escribe tu contraseña nueva para OyeChat.'}
        </p>
        {!done && user && (
          <>
            <label>Nueva contraseña<input type="password" required minLength={8} value={password}
              onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
            <label>Repítela<input type="password" required minLength={8} value={confirm}
              onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
          </>
        )}
        {msg && <p className="notice">{msg}</p>}
        {done || (ready && !user)
          ? <button type="button" className="primary" onClick={onDone}>Seguir a OyeChat</button>
          : <button className="primary" disabled={busy || !ready}>{busy ? 'Guardando…' : 'Guardar contraseña nueva'}</button>}
        <LangToggle lang={lang} onToggle={onToggleLang} />
      </form>
    </div>
  )
}

function AuthScreen({ theme, setTheme, lang, onToggleLang }) {
  const [mode, setMode] = useState('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [showPupa, setShowPupa] = useState(false)

  async function submit(ev) {
    ev.preventDefault(); setBusy(true); setMsg('')
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      })
      setBusy(false)
      if (error) return setMsg(error.message)
      setMsg('Si ese email tiene cuenta, te enviamos un enlace para crear una contraseña nueva. Revisa tu correo.')
      setMode('in')
      return
    }
    const { data, error } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: `${window.location.origin}${window.location.pathname}` },
        })
    setBusy(false)
    if (error) return setMsg(error.message)
    if (mode === 'up' && !data.session) {
      setMsg('Cuenta creada. Revisa tu email para confirmarla y luego inicia sesión.')
      setMode('in')
    }
  }
  return (
    <div className="center-screen">
      <LangToggle corner lang={lang} onToggle={onToggleLang} />
      <form className="card" onSubmit={submit}>
        <div className="logo big-logo">O</div>
        <h1>OyeChat</h1>
        <p className="muted">{mode === 'forgot'
          ? 'Pon tu email y te enviamos un enlace para crear una contraseña nueva.'
          : 'Chats, grupos, fotos y notas de voz.'}</p>
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        {mode !== 'forgot' && (
          <label>Contraseña<input type="password" required minLength={6} value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        )}
        {msg && <p className="notice">{msg}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : mode === 'forgot' ? 'Enviarme el enlace' : 'Crear cuenta'}</button>
        {mode === 'in' && (
          <button type="button" className="link" onClick={() => { setMode('forgot'); setMsg('') }}>
            ¿Olvidaste tu contraseña?
          </button>
        )}
        <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>
          {mode === 'in' ? '¿No tienes cuenta? Créala' : '¿Ya tienes cuenta? Entra'}
        </button>
        <button type="button" className="link" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? '☀️ Modo claro' : '🌙 Modo oscuro'}
        </button>
        <button type="button" className="about-entry" onClick={() => setShowAbout(true)}>
          ℹ️ Acerca de OyeChat <span>· Discord 🎮 · open source</span>
        </button>
        <button type="button" className="about-entry pupa-entry" onClick={() => setShowPupa(true)}>
          👮 Pregúntale a Pupa <span>· ayuda de OyeChat</span>
        </button>
      </form>
      {showAbout && <AboutUs onClose={() => setShowAbout(false)} />}
      {showPupa && <PupaAssistant onClose={() => setShowPupa(false)} />}
    </div>
  )
}

function ProfileSetup({ user, onDone, lang, onToggleLang }) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [msg, setMsg] = useState('')
  async function submit(ev) {
    ev.preventDefault()
    const clean = username.trim().replace(/^@/, '')
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean)) {
      return setMsg('El usuario debe tener 3-30 letras, números o _ (sin espacios).')
    }
    const { data, error } = await supabase.from('oye_profiles')
      .insert({ id: user.id, username: clean, display_name: name.trim() })
      .select().single()
    if (error) return setMsg(error.message.includes('duplicate') ? 'Ese usuario ya está cogido. Prueba otro.' : error.message)
    onDone(data)
  }
  return (
    <div className="center-screen">
      <form className="card" onSubmit={submit}>
        <div className="logo big-logo">O</div>
        <h1>Tu perfil</h1>
        <label>Nombre<input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Luis Enrique" /></label>
        <label>Usuario<input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="luis" /></label>
        {msg && <p className="notice">{msg}</p>}
        <button className="primary">Empezar a chatear</button>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
        <LangToggle lang={lang} onToggle={onToggleLang} />
      </form>
    </div>
  )
}
