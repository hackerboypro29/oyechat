import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabaseClient'

// Estadísticas de la página, solo para el super admin o un admin con
// manage_users. Los números vienen del RPC oye_admin_stats(), que
// comprueba el permiso en la base de datos: solo conteos y datos de
// perfil, nunca el contenido de un mensaje ni correos.
//
// La regla de Luis: 🆕 Nuevo = creó su perfil hace 2 días o menos.
// 🏠 De la casa = más de 2 días.

const DAY = 86400000
const num = (n) => new Intl.NumberFormat('es').format(Number(n) || 0)

export function isNewUser(createdAt, now) {
  return now - new Date(createdAt).getTime() <= 2 * DAY
}

function ageLabel(createdAt, now) {
  const ms = Math.max(0, now - new Date(createdAt).getTime())
  if (ms < 3600000) return 'hace menos de una hora'
  if (ms < DAY) {
    const h = Math.floor(ms / 3600000)
    return `hace ${h} ${h === 1 ? 'hora' : 'horas'}`
  }
  const d = Math.floor(ms / DAY)
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`
}

function dateLabel(iso) {
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(iso))
}

function seenLabel(iso, now) {
  if (!iso) return ''
  const ms = now - new Date(iso).getTime()
  if (ms < 150000) return '🟢 en línea'
  if (ms < DAY) return `última vez ${ageLabel(iso, now)}`
  return `última vez el ${dateLabel(iso)}`
}

function initials(name = '?') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}

function StatCard({ icon, value, label, sub, tone = '' }) {
  return (
    <div className={`stat-card ${tone}`}>
      <span className="stat-icon" aria-hidden="true">{icon}</span>
      <b>{value}</b>
      <span>{label}</span>
      {sub ? <small>{sub}</small> : null}
    </div>
  )
}

export function StatsPanel() {
  const [stats, setStats] = useState(null)
  const [state, setState] = useState('loading') // loading | ok | missing | error
  const [errorText, setErrorText] = useState('')
  const [filter, setFilter] = useState('all') // all | new | old
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setState((s) => (s === 'ok' ? s : 'loading'))
    const { data, error } = await supabase.rpc('oye_admin_stats')
    if (error) {
      const msg = `${error.code || ''} ${error.message || ''}`
      if (/PGRST202|42883|oye_admin_stats.*(not find|does not exist|no existe)/i.test(msg)
        || /could not find the function/i.test(msg)) {
        setState('missing')
      } else {
        setErrorText(error.message || 'No se pudieron cargar las estadísticas.')
        setState('error')
      }
      return
    }
    setStats(data)
    setState('ok')
  }, [])

  useEffect(() => { load() }, [load])

  const now = stats?.generated_at ? new Date(stats.generated_at).getTime() : Date.now()
  const users = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (stats?.users || []).filter((u) => {
      if (filter === 'new' && !isNewUser(u.created_at, now)) return false
      if (filter === 'old' && isNewUser(u.created_at, now)) return false
      return !q || u.display_name.toLowerCase().includes(q)
        || u.username.toLowerCase().includes(q)
    })
    // now viene de stats; con stats en las dependencias basta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, filter, query])

  if (state === 'loading') {
    return (
      <section className="stats">
        <h3 className="section">📊 Estadísticas de la página</h3>
        <p className="muted pad">Cargando los números…</p>
      </section>
    )
  }

  if (state === 'missing' || state === 'error') {
    return (
      <section className="stats">
        <h3 className="section">📊 Estadísticas de la página</h3>
        <div className="admin-card stats-notice">
          {state === 'missing' ? (
            <p className="notice">
              Falta un paso chiquito: pega <b>stats-sql.txt</b> en Supabase →
              SQL Editor, dale Run, y aquí aparecen los números. Todo lo demás
              de OyeChat sigue funcionando igual.
            </p>
          ) : (
            <p className="notice">{errorText}</p>
          )}
          <button className="ghost small" onClick={load}>🔄 Intentar otra vez</button>
        </div>
      </section>
    )
  }

  const t = stats.totals || {}
  const signups = stats.signups || []
  const maxSignup = Math.max(1, ...signups.map((s) => Number(s.count) || 0))
  const totalUsers = Math.max(1, Number(t.users) || 0)
  const newPct = Math.round(((Number(t.new_users) || 0) / totalUsers) * 100)

  return (
    <section className="stats">
      <div className="stats-head">
        <h3 className="section">📊 Estadísticas de la página</h3>
        <button className="ghost small" onClick={load} title="Actualizar los números">🔄</button>
      </div>

      <div className="stats-hero">
        <div className="stats-hero-main">
          <b>{num(t.users)}</b>
          <span>{Number(t.users) === 1 ? 'persona en OyeChat' : 'personas en OyeChat'}</span>
          <small>🟢 {num(t.online)} en línea ahora · {num(t.active_24h)} activas en 24 h</small>
        </div>
        <div className="stats-split" role="img"
          aria-label={`${num(t.new_users)} nuevos y ${num(t.old_users)} de la casa`}>
          <span className="stats-split-new" style={{ width: `${newPct}%` }} />
        </div>
        <div className="stats-legend">
          <span><i className="dot-new" /> 🆕 Nuevos <b>{num(t.new_users)}</b></span>
          <span><i className="dot-old" /> 🏠 De la casa <b>{num(t.old_users)}</b></span>
        </div>
        <small className="stats-rule">
          Nuevo = creó su perfil hace <b>2 días o menos</b>. De la casa = <b>más de 2 días</b>.
        </small>
      </div>

      <div className="stats-grid">
        <StatCard icon="💬" value={num(t.messages)} label="Mensajes"
          sub={`+${num(t.messages_24h)} en 24 h · +${num(t.messages_7d)} en 7 días`} />
        <StatCard icon="👥" value={num(t.groups)} label="Grupos"
          sub={`🌐 ${num(t.groups_public)} públicos · 🔒 ${num(t.groups_private)} privados`} />
        <StatCard icon="✉️" value={num(t.direct_chats)} label="Chats 1 a 1"
          sub={`${num(t.reactions)} reacciones`} />
        <StatCard icon="👑" value={num(t.admins)} label="Admins"
          sub={`${num(t.super_admins)} super admin`} tone="gold" />
        <StatCard icon="🚫" value={num(t.banned)} label="Baneados"
          sub={`🔇 ${num(t.muted)} silenciados · ${num(t.group_bans)} baneos de grupo`}
          tone={Number(t.banned) ? 'danger' : ''} />
        <StatCard icon="👮" value={t.pupa_answers ? num(t.pupa_answers.total) : '—'}
          label="Respuestas de Pupa"
          sub={t.pupa_answers
            ? `${num(t.pupa_answers.enabled)} activadas, enseñadas por admins`
            : 'pega pupa-sql.txt para enseñarle'} tone="teal" />
      </div>

      {signups.length > 0 && (
        <div className="admin-card stats-chart">
          <b>Gente nueva, últimos 7 días</b>
          <div className="stats-bars">
            {signups.map((s) => {
              const day = new Date(`${s.day}T12:00:00Z`)
              const label = new Intl.DateTimeFormat('es', { weekday: 'short', timeZone: 'UTC' })
                .format(day).replace('.', '')
              const n = Number(s.count) || 0
              return (
                <div key={s.day} className="stats-bar" title={`${dateLabel(`${s.day}T12:00:00Z`)}: ${n}`}>
                  <span className="stats-bar-n">{n || ''}</span>
                  <span className="stats-bar-track">
                    <i style={{ height: `${Math.max(n ? 12 : 3, (n / maxSignup) * 100)}%` }} />
                  </span>
                  <small>{label}</small>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <h3 className="section">¿Quién es nuevo y quién es de la casa?</h3>
      <div className="stats-filters">
        {[['all', `Todos (${num(t.users)})`],
          ['new', `🆕 Nuevos (${num(t.new_users)})`],
          ['old', `🏠 De la casa (${num(t.old_users)})`]].map(([key, label]) => (
          <button key={key} className={filter === key ? 'on' : ''} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>
      <input className="stats-search" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar por nombre o @usuario…" />

      {!users.length && (
        <p className="muted pad">
          {filter === 'new' ? 'Nadie nuevo en estos 2 días todavía.'
            : filter === 'old' ? 'Todavía nadie pasa de 2 días. ¡La página está nuevecita!'
              : 'Nadie con ese nombre.'}
        </p>
      )}
      {users.map((u) => {
        const fresh = isNewUser(u.created_at, now)
        return (
          <div key={u.id} className={`admin-card stats-user ${fresh ? 'fresh' : ''}`}>
            <span className="avatar" style={{ width: 42, height: 42, fontSize: 15 }}>
              {u.avatar_url ? <img src={u.avatar_url} alt="" /> : initials(u.display_name)}
            </span>
            <span className="conv-main">
              <b className={u.is_super ? 'stats-super' : u.is_admin ? 'stats-admin' : ''}>
                {u.is_admin ? '👑 ' : ''}{u.display_name}
              </b>
              <small>
                @{u.username} · entró el {dateLabel(u.created_at)} · {ageLabel(u.created_at, now)}
              </small>
              <small>
                {seenLabel(u.last_seen, now)}
                {u.banned ? ' · 🚫 baneado' : ''}{u.muted ? ' · 🔇 silenciado' : ''}
              </small>
            </span>
            <span className={`stats-badge ${fresh ? 'new' : 'old'}`}>
              {fresh ? '🆕 Nuevo' : '🏠 De la casa'}
            </span>
          </div>
        )
      })}
      {stats.users_truncated && (
        <p className="muted small-text pad">Se enseñan los 1000 perfiles más nuevos.</p>
      )}
      <p className="muted small-text pad">
        Solo números y perfiles: aquí nunca se lee el contenido de un mensaje ni un correo.
      </p>
    </section>
  )
}
