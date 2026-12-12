import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { TeachPupa } from './PupaAssistant'
import { StatsPanel } from './StatsPanel'

export const PERMISSIONS = [
  ['kick', 'Sacar de grupos', 'Puede sacar miembros de cualquier grupo.'],
  ['ban', 'Banear', 'Baneos de grupos y baneo global de cuentas.'],
  ['mute', 'Silenciar', 'Silencios en grupos y silencio global.'],
  ['delete_messages', 'Borrar mensajes', 'Puede borrar mensajes de otras personas.'],
  ['manage_groups', 'Manejar grupos', 'Editar, bloquear, hacer público/privado o borrar grupos.'],
  ['manage_users', 'Manejar usuarios', 'Control general de cuentas y restricciones.'],
  ['grant_admin', 'Dar admin', 'Puede dar admin con permisos que ya tiene.'],
]

export function UserName({ profile, adminsById, fallback = 'Usuario', text }) {
  const admin = profile?.id ? adminsById?.[profile.id] : null
  const name = text || profile?.display_name || fallback
  if (!admin) return <>{name}</>
  return (
    <span
      className={`admin-name ${admin.is_super ? 'is-super' : 'is-admin'}`}
      title={admin.is_super ? 'Super admin de OyeChat' : 'Admin de OyeChat'}
    >
      <span className="admin-crown" aria-hidden="true">👑</span>
      <span>{name}</span>
    </span>
  )
}

function initials(name = '?') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}

function SmallAvatar({ profile }) {
  return (
    <span className="avatar" style={{ width: 42, height: 42, fontSize: 15 }}>
      {profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : initials(profile?.display_name)}
    </span>
  )
}

export function AdminPanel({
  user, profiles, admins, adminsById, restrictions, myAdmin, can, query, fail, onChanged,
}) {
  const [editingId, setEditingId] = useState(null)
  const [draftPerms, setDraftPerms] = useState([])
  const [draftSuper, setDraftSuper] = useState(false)
  const [groups, setGroups] = useState([])
  const [busy, setBusy] = useState(false)

  const loadGroups = useCallback(async () => {
    if (!can('manage_groups')) return
    const { data } = await supabase.from('oye_conversations')
      .select('*').eq('type', 'group').order('last_message_at', { ascending: false }).limit(200)
    setGroups(data || [])
    // can() reads myAdmin; its identity changes each render, so depend on that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myAdmin])

  useEffect(() => { loadGroups() }, [loadGroups])

  async function rpc(name, args) {
    setBusy(true)
    const { error } = await supabase.rpc(name, args)
    setBusy(false)
    if (error) { fail(error); return false }
    await onChanged()
    loadGroups()
    return true
  }

  const restrictionFor = (id) => restrictions.find((r) => r.user_id === id)
  const q = query.trim().toLowerCase()
  const people = profiles.filter((p) => !q
    || p.display_name.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))

  function openEditor(p) {
    const admin = adminsById[p.id]
    setEditingId(editingId === p.id ? null : p.id)
    setDraftPerms(admin?.permissions || ['kick', 'mute', 'delete_messages'])
    setDraftSuper(Boolean(admin?.is_super))
  }

  return (
    <div className="admin-panel">
      <div className={`admin-hero ${myAdmin?.is_super ? 'super' : ''}`}>
        <span className="admin-hero-crown">👑</span>
        <div>
          <b>{myAdmin?.is_super ? 'Super admin' : 'Admin de OyeChat'}</b>
          <small>
            {myAdmin?.is_super
              ? 'Tienes todos los poderes. Tú decides quién es admin y qué puede hacer.'
              : `Permisos: ${(myAdmin?.permissions || []).join(', ') || 'ninguno todavía'}`}
          </small>
        </div>
      </div>

      {can('manage_users') && <StatsPanel />}

      {can('manage_users') && <TeachPupa user={user} fail={fail} />}

      <h3 className="section">Personas ({people.length})</h3>
      {people.map((p) => {
        const admin = adminsById[p.id]
        const restriction = restrictionFor(p.id)
        const protectedUser = p.id === user.id || (admin?.is_super && !myAdmin?.is_super)
        return (
          <div key={p.id} className="admin-card">
            <div className="person">
              <SmallAvatar profile={p} />
              <span className="conv-main">
                <b><UserName profile={p} adminsById={adminsById} /></b>
                <small>
                  @{p.username}
                  {admin?.is_super ? ' · SUPER ADMIN' : admin ? ' · admin' : ''}
                  {restriction?.banned ? ' · 🚫 baneado' : ''}
                  {restriction?.muted ? ' · 🔇 silenciado' : ''}
                </small>
              </span>
            </div>
            {!protectedUser && (
              <div className="admin-actions">
                {(myAdmin?.is_super || can('grant_admin')) && (
                  <button className="ghost small" disabled={busy} onClick={() => openEditor(p)}>
                    👑 {admin ? 'Permisos' : 'Dar admin'}
                  </button>
                )}
                {(can('mute') || can('manage_users')) && (
                  <button className="ghost small" disabled={busy}
                    onClick={() => rpc('oye_set_global_mute', { p_user: p.id, p_muted: !restriction?.muted })}>
                    {restriction?.muted ? '🔊 Activar' : '🔇 Silenciar'}
                  </button>
                )}
                {(can('ban') || can('manage_users')) && (
                  <button className="ghost small danger-text" disabled={busy} onClick={() => {
                    if (!restriction?.banned && !confirm(`¿Banear a ${p.display_name} de todo OyeChat?`)) return
                    rpc('oye_set_global_ban', { p_user: p.id, p_banned: !restriction?.banned })
                  }}>
                    {restriction?.banned ? '✅ Desbanear' : '🚫 Banear'}
                  </button>
                )}
              </div>
            )}
            {editingId === p.id && (
              <div className="permission-editor">
                <b>¿Qué puede hacer {p.display_name.split(' ')[0]}?</b>
                {PERMISSIONS.map(([key, label, help]) => (
                  <label key={key} className="permission-row">
                    <input
                      type="checkbox"
                      checked={draftSuper || draftPerms.includes(key)}
                      disabled={draftSuper || (!myAdmin?.is_super && !can(key))}
                      onChange={(e) => setDraftPerms(e.target.checked
                        ? [...new Set([...draftPerms, key])]
                        : draftPerms.filter((x) => x !== key))}
                    />
                    <span><b>{label}</b><small>{help}</small></span>
                  </label>
                ))}
                {myAdmin?.is_super && (
                  <label className="permission-row super-row">
                    <input type="checkbox" checked={draftSuper} onChange={(e) => setDraftSuper(e.target.checked)} />
                    <span><b>👑 Super admin</b><small>Todos los poderes, igual que tú. Dalo solo a quien confíes de verdad.</small></span>
                  </label>
                )}
                <div className="admin-actions">
                  <button className="primary small" disabled={busy} onClick={async () => {
                    if (await rpc('oye_set_admin', {
                      p_user: p.id,
                      p_permissions: draftSuper ? PERMISSIONS.map(([k]) => k) : draftPerms,
                      p_is_super: draftSuper,
                    })) setEditingId(null)
                  }}>Guardar admin</button>
                  {admin && (
                    <button className="ghost small danger-text" disabled={busy} onClick={async () => {
                      if (!confirm(`¿Quitarle el admin a ${p.display_name}?`)) return
                      if (await rpc('oye_revoke_admin', { p_user: p.id })) setEditingId(null)
                    }}>Quitar admin</button>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}

      {can('manage_groups') && (
        <>
          <h3 className="section">Todos los grupos ({groups.length})</h3>
          {!groups.length && <p className="muted pad">No hay grupos todavía.</p>}
          {groups.map((g) => (
            <div key={g.id} className="admin-card">
              <span className="conv-main">
                <b>{g.visibility === 'public' ? '🌐' : '🔒'} {g.title || 'Grupo'}{g.locked ? ' · 🔐 bloqueado' : ''}</b>
                <small>{g.description || (g.visibility === 'public' ? 'Público' : 'Privado · solo invitación')}</small>
              </span>
              <div className="admin-actions">
                <button className="ghost small" disabled={busy} onClick={() => rpc('oye_update_group_settings', {
                  p_conversation: g.id, p_title: g.title, p_description: g.description || '',
                  p_visibility: g.visibility || 'private', p_locked: !g.locked,
                })}>{g.locked ? '🔓 Desbloquear' : '🔐 Bloquear'}</button>
                <button className="ghost small" disabled={busy} onClick={() => rpc('oye_update_group_settings', {
                  p_conversation: g.id, p_title: g.title, p_description: g.description || '',
                  p_visibility: g.visibility === 'public' ? 'private' : 'public', p_locked: Boolean(g.locked),
                })}>{g.visibility === 'public' ? 'Hacer privado' : 'Hacer público'}</button>
                <button className="ghost small danger-text" disabled={busy} onClick={() => {
                  if (confirm(`¿Borrar el grupo “${g.title}” para siempre?`)) rpc('oye_delete_group', { p_conversation: g.id })
                }}>🗑️ Borrar</button>
              </div>
            </div>
          ))}
        </>
      )}
      <p className="muted small-text pad">
        Los permisos se cumplen en la base de datos, no solo en la pantalla.
        {admins.length ? ` Admins ahora: ${admins.length}.` : ''}
      </p>
    </div>
  )
}
