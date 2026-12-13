import { useRef, useState } from 'react'

// 🛡️ Comunidad: el tablero del tercer video, pero solo con cosas reales.
// Seguridad y moderación abren los controles que ya existen en cada grupo;
// Pupa es el asistente de palabras clave (no IA); el código y el Discord
// son los enlaces reales. Sin cuentas falsas, sin canales inventados y
// sin un rol "Moderador" que OyeChat no tiene: moderan el dueño, los
// admins del grupo y los admins de OyeChat según sus permisos.

const DISCORD = 'https://discord.gg/Xqc4nq9kt7'
const GITHUB = 'https://github.com/hackerboypro29/oyechat'
const ZIP = 'https://github.com/hackerboypro29/oyechat/archive/refs/heads/main.zip'

export default function Comunidad({
  groups, myAdmin, onOpenGroupSecurity, onExplore, onNewGroup,
  onSettings, onAdmin, onPupa, onAbout, onChats,
}) {
  const [copied, setCopied] = useState(false)
  const groupsRef = useRef(null)
  const goGroups = () => groupsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  async function copyDiscord() {
    try {
      await navigator.clipboard.writeText(DISCORD)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch { /* el enlace sigue visible en el botón de unirse */ }
  }

  const security = [
    ['🔒', 'Grupos privados por invitación', 'Solo entra quien el grupo invita.', onNewGroup, 'Crear grupo'],
    ['🌐', 'Grupos públicos', 'Cualquiera con cuenta puede encontrarlos y unirse.', onExplore, 'Explorar'],
    ['🔐', 'Bloqueo de grupo', 'Con el chat bloqueado solo escriben los admins.', goGroups, 'Mis grupos'],
    ['👢', 'Expulsar', 'Sacar a alguien de un grupo.', goGroups, 'Mis grupos'],
    ['🚫', 'Banear', 'Baneo de grupo y, para admins, baneo global.', goGroups, 'Mis grupos'],
    ['🔇', 'Silenciar', 'Silenciar en un grupo o en todo OyeChat.', goGroups, 'Mis grupos'],
  ]

  return (
    <main className="pane-comunidad">
      <div className="comunidad-scroll">
        <header className="comunidad-head">
          <div className="comunidad-brand"><span className="logo">O</span><b>OyeChat</b></div>
          <span className="comunidad-head-note">Comunidad · Seguridad · Código abierto</span>
        </header>

        <div className="comunidad-layout">
          <aside className="comunidad-menu" aria-label="Comunidad">
            <p className="comunidad-menu-on">👥 Comunidad</p>
            <a href={GITHUB} target="_blank" rel="noreferrer">💻 Código abierto</a>
            <button onClick={onNewGroup}>➕ Grupo nuevo</button>
            <button onClick={onSettings}>⚙️ Configuración</button>
            <h3>Seguridad del grupo</h3>
            <button onClick={onNewGroup}>🔒 Grupos privados por invitación</button>
            <button onClick={onExplore}>🌐 Grupos públicos</button>
            <button onClick={goGroups}>🔐 Bloqueo de grupo</button>
            <button onClick={goGroups}>👢 Expulsar</button>
            <button onClick={goGroups}>🚫 Banear</button>
            <button onClick={goGroups}>🔇 Silenciar</button>
            {myAdmin
              ? <button onClick={onAdmin}>👑 Panel admin</button>
              : <p className="comunidad-menu-note">👑 El panel admin es solo para admins.</p>}
            <button onClick={goGroups}>🛡️ Moderación</button>
            <p className="comunidad-members-only">🔒 Los mensajes son solo para miembros.</p>
            <p className="comunidad-menu-note">Moderan el dueño, los admins del grupo y los admins de OyeChat según sus permisos.</p>
          </aside>

          <section className="comunidad-main">
            <div className="comunidad-card">
              <div className="comunidad-tabs" aria-hidden="true">
                <span className="on">Seguridad</span><span>Código abierto</span><span>Grupo</span>
              </div>
              <h1>🛡️ Seguridad del grupo</h1>
              <p className="muted">Todo esto ya vive en OyeChat y se controla desde los detalles de cada grupo. Los mensajes son solo para miembros.</p>
              <div className="comunidad-grid">
                {security.map(([icon, title, text, action, label]) => (
                  <article key={title} className="comunidad-feature">
                    <span className="comunidad-feature-icon" aria-hidden="true">{icon}</span>
                    <b>{title}</b>
                    <small>{text}</small>
                    <button className="ghost small" onClick={action}>{label}</button>
                  </article>
                ))}
              </div>
              <div className="comunidad-roles">
                <span>👑 Admins con corona</span>
                <span>⭐ Admins del grupo</span>
                <span>🛡️ Moderación con permisos</span>
              </div>
              {myAdmin && <button className="primary comunidad-wide" onClick={onAdmin}>👑 Abrir el panel admin</button>}
            </div>

            <div className="comunidad-card" ref={groupsRef}>
              <h2>👥 Tus grupos</h2>
              {!groups.length && (
                <div className="empty">
                  <p>Todavía no estás en ningún grupo.</p>
                  <button className="primary" onClick={onNewGroup}>Crear grupo</button>
                  <button className="ghost" onClick={onExplore}>Ver grupos públicos</button>
                </div>
              )}
              <div className="comunidad-groups">
                {groups.map((g) => (
                  <article key={g.id} className="comunidad-group">
                    <span className="comunidad-feature-icon" aria-hidden="true">{g.visibility === 'public' ? '🌐' : '🔒'}</span>
                    <span className="conv-main">
                      <b>{g.title || 'Grupo'}</b>
                      <small>
                        {g.visibility === 'public' ? 'Público' : 'Privado · solo invitación'}
                        {g.locked ? ' · 🔐 bloqueado' : ''}
                        {g.myRole === 'owner' ? ' · dueño' : g.myRole === 'admin' ? ' · admin del grupo' : ' · miembro'}
                      </small>
                    </span>
                    <button className="primary small" onClick={() => onOpenGroupSecurity(g.id)}>Seguridad</button>
                  </article>
                ))}
              </div>
              <button className="ghost comunidad-wide" onClick={onChats}>💬 Ir a mis chats</button>
            </div>

            <div className="comunidad-card comunidad-pupa">
              <h2>👮 Pupa Assistant</h2>
              <div className="comunidad-bubble">Soy Pupa, tu asistente en OyeChat. Respondo con palabras clave y respuestas enseñadas. ¡No soy IA!</div>
              <span className="comunidad-chip">Respuestas enseñadas</span>
              <button className="primary comunidad-wide" onClick={onPupa}>👮 Pregúntale a Pupa</button>
            </div>

            <div className="comunidad-card comunidad-code">
              <div className="comunidad-url" data-no-translate>github.com/hackerboypro29/oyechat</div>
              <h2>💻 OyeChat · Código abierto</h2>
              <p className="muted">Licencia MIT: código abierto para todos. Cualquiera puede usarlo en su propio código, cambiarlo y hacer su propia versión, gratis.</p>
              <div className="comunidad-roles">
                <span>✅ MIT License</span><span>🚫 Sin anuncios</span><span>🛡️ Sin verificación paga</span>
              </div>
              <pre aria-hidden="true">{`// OyeChat en español
// La Esquina · Mi Tarima · chats y grupos
// Código libre bajo licencia MIT`}</pre>
              <div className="comunidad-actions">
                <a className="primary comunidad-btn" href={ZIP} target="_blank" rel="noreferrer">⬇️ Descargar desde GitHub</a>
                <a className="ghost comunidad-btn" href={GITHUB} target="_blank" rel="noreferrer">🐙 Ver el código</a>
                <button className="ghost" onClick={onAbout}>ℹ️ Acerca de OyeChat</button>
              </div>
            </div>
          </section>

          <aside className="comunidad-discord">
            <div className="comunidad-discord-mark" aria-hidden="true">🎮</div>
            <h2>Únete a nuestra comunidad Discord</h2>
            <p>El servidor de OyeChat es nuevo y estamos buscando miembros activos para colaborar y crear juntos.</p>
            <a className="comunidad-join" href={DISCORD} target="_blank" rel="noreferrer">Únete ahora</a>
            <button className="ghost comunidad-wide" onClick={copyDiscord}>
              {copied ? '¡Enlace copiado! 🎉' : '📋 Copiar invitación'}
            </button>
            <small>Sin anuncios · sin verificación paga · en español 💜</small>
          </aside>
        </div>
      </div>
    </main>
  )
}
