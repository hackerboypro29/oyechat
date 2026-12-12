import { useEffect, useState } from 'react'

const DISCORD = 'https://discord.gg/Xqc4nq9kt7'
const GITHUB = 'https://github.com/hackerboypro29/oyechat'
const ZIP = 'https://github.com/hackerboypro29/oyechat/archive/refs/heads/main.zip'
const EMAIL = 'hackerboypro29@gmail.com'

const FEATURES = [
  ['🌆', 'La Esquina', 'Publica tus oyes con fotos y encuestas, haz ecos, cita, guarda y sigue tus temas.'],
  ['🎤', 'Mi Tarima', 'Tu perfil con portada, tus oyes y tus hashtags propios, creados por ti.'],
  ['💬', 'Chat en tiempo real', 'Mensajes al instante, “está escribiendo…”, en línea, reacciones y respuestas.'],
  ['👥', 'Grupos a tu manera', 'Públicos para que cualquiera se una, o privados solo por invitación.'],
  ['🎥', 'Llamadas y video', 'Audio y video 1 a 1 directo desde el chat, sin instalar nada.'],
  ['📸', 'Fotos y archivos', 'Comparte fotos y archivos con tu gente, dentro de cada chat.'],
  ['🎙️', 'Notas de voz', 'Cuando escribir no basta, mándalo con tu voz.'],
  ['👑', 'Admins con corona', 'Kick, ban, mute y permisos por persona, cumplidos en el servidor.'],
  ['🌙', 'Oscuro y claro', 'Modo oscuro por defecto, suave para los ojos, y claro cuando quieras.'],
  ['🔒', 'Solo los del chat', 'Los mensajes los leen los miembros del chat, con seguridad en la base de datos.'],
]

const FAQ = [
  ['¿OyeChat es gratis?', 'Sí. Puedes crear tu cuenta, chatear, llamar y hacer grupos sin pagar. Y el código también es gratis: es open source con licencia MIT.'],
  ['¿Necesito instalar algo?', 'No. OyeChat vive en el navegador, en PC y en móvil. Solo crea tu cuenta con tu email y entra.'],
  ['¿Las llamadas funcionan con la página cerrada?', 'Todavía no. Las dos personas necesitan OyeChat abierto para que suene la llamada, igual que los avisos del navegador.'],
  ['¿Puedo usar el código en mi proyecto?', 'Claro que sí. Descárgalo, cámbialo, publícalo y haz tu propia versión. Solo deja el aviso de copyright y la licencia MIT.'],
  ['¿Qué tan privados son mis chats?', 'Solo los miembros de un chat pueden leer sus mensajes, y eso lo impone la base de datos, no solo la pantalla. Eso sí, con honestidad: no tiene cifrado de extremo a extremo.'],
  ['¿Dónde pido ayuda o doy una idea?', 'En nuestro Discord nuevo, o abriendo un issue en GitHub. Las ideas buenas se escuchan.'],
]

export default function AboutUs({ onClose }) {
  const [copied, setCopied] = useState(null) // { where, msg }

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function copyText(text, label, where = 'discord') {
    try {
      await navigator.clipboard.writeText(text)
      setCopied({ where, msg: label })
      setTimeout(() => setCopied(null), 2200)
    } catch {
      setCopied({ where, msg: 'Copia el enlace de arriba 👆' })
      setTimeout(() => setCopied(null), 2600)
    }
  }

  async function share() {
    const data = {
      title: 'OyeChat',
      text: 'Oye, entra a OyeChat: publica en La Esquina, chatea, crea grupos y llama. Y pásate por nuestro Discord nuevo 👑',
      url: DISCORD,
    }
    if (navigator.share) {
      try { await navigator.share(data); return } catch { /* canceló: no pasa nada */ return }
    }
    copyText(DISCORD, '¡Invitación copiada! 🎉')
  }

  return (
    <div className="modal-back about-back" onClick={onClose}>
      <main className="about" role="dialog" aria-modal="true" aria-label="Acerca de OyeChat"
        onClick={(e) => e.stopPropagation()}>
        <button type="button" className="about-close" onClick={onClose} aria-label="Cerrar">✕</button>

        <header className="about-hero">
          <div className="about-mark" aria-hidden="true">
            <span className="about-ring" />
            <div className="logo about-logo">O</div>
          </div>
          <p className="about-eyebrow">Acerca de · About Us</p>
          <h1>OyeChat</h1>
          <p className="about-tagline">
            Tu sitio con tu gente: publica tus oyes en La Esquina, luce en tu Tarima,
            chatea en tiempo real, crea grupos y llama en audio y video. En español, bonito y sin complicaciones.
          </p>
          <p className="about-creator">Hecho con cariño por <b>Luis Enrique</b> · @hackerboypro29 👑</p>
          <div className="about-cta">
            <a className="about-btn discord" href={DISCORD} target="_blank" rel="noreferrer">🎮 Entrar al Discord</a>
            <a className="about-btn" href={ZIP} target="_blank" rel="noreferrer">⬇️ Descargar</a>
          </div>
        </header>

        <section className="about-card about-discord">
          <div className="about-discord-icon" aria-hidden="true">🎮</div>
          <div>
            <h2>Nuestro Discord es nuevo ✨</h2>
            <p>
              Acabamos de abrir el servidor y estamos buscando <b>miembros activos</b> que
              quieran pasar el rato, dar ideas y ayudarnos a hacerlo crecer desde el principio.
              Si entras ahora, eres de los primeros. 💜
            </p>
            <div className="about-actions">
              <a className="about-btn discord small-btn" href={DISCORD} target="_blank" rel="noreferrer">Unirme al servidor</a>
              <button type="button" className="about-btn ghost-btn small-btn" onClick={share}>🔗 Compartir invitación</button>
              <button type="button" className="about-btn ghost-btn small-btn"
                onClick={() => copyText(DISCORD, '¡Enlace copiado! 🎉')}>📋 Copiar enlace</button>
            </div>
            {copied?.where === 'discord' && <p className="about-copied" role="status">{copied.msg}</p>}
          </div>
        </section>

        <section>
          <h2 className="about-title">Lo que tiene OyeChat</h2>
          <div className="about-grid">
            {FEATURES.map(([icon, title, text]) => (
              <article key={title} className="about-feature">
                <span aria-hidden="true">{icon}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="about-card">
          <h2>💜 ¿Por qué nació?</h2>
          <p>
            Porque queríamos un chat propio, en español y con estilo: un lugar donde la familia
            y los amigos hablen tranquilos, los grupos se cuiden solos con buenos admins, y
            cualquiera pueda ver cómo está hecho por dentro. Sin fakes y sin letra pequeña —
            lo que tiene, funciona, y lo que no tiene, te lo decimos de frente.
          </p>
        </section>

        <section className="about-card">
          <h2>⚙️ Cómo funciona</h2>
          <p>
            La página está hecha en <b>React</b> con <b>Vite</b> y se publica gratis en{' '}
            <b>GitHub Pages</b>. Las cuentas, los mensajes en tiempo real y la seguridad viven
            en <b>Supabase</b>, y las llamadas van directas entre navegadores con <b>WebRTC</b>.
          </p>
          <div className="about-pills" aria-label="Tecnología">
            {['⚛️ React', '⚡ Vite', '🗄️ Supabase', '📄 GitHub Pages', '🎥 WebRTC'].map((t) => <span key={t}>{t}</span>)}
          </div>
          <ol className="about-steps">
            <li><b>1</b> Crea tu cuenta y tu perfil</li>
            <li><b>2</b> Busca a tu gente o únete a un grupo</li>
            <li><b>3</b> Publica tu primer oye, chatea y llama 📞</li>
          </ol>
        </section>

        <section className="about-card about-open">
          <h2>🌐 Open source, de verdad</h2>
          <p>
            <b>OyeChat es open source</b> con licencia <b>MIT</b>: cualquiera puede usarlo en su
            propio código, copiarlo, cambiarlo, publicarlo y hacer su propia versión, gratis.
            <i> Anyone can use it in their own code.</i>
          </p>
          <div className="about-actions">
            <a className="about-btn small-btn" href={ZIP} target="_blank" rel="noreferrer">⬇️ Descargar la página (.zip)</a>
            <a className="about-btn ghost-btn small-btn" href={GITHUB} target="_blank" rel="noreferrer">🐙 Ver el código en GitHub</a>
          </div>
        </section>

        <div className="about-two">
          <section className="about-card">
            <h2>🤝 La vibra de la casa</h2>
            <ul className="about-list">
              <li>Respeto siempre, mi hermano</li>
              <li>Nada de spam ni de molestar</li>
              <li>Cuida los grupos como tuyos</li>
              <li>Los admins 👑 están para ayudar</li>
            </ul>
          </section>
          <section className="about-card">
            <h2>🛠️ ¿Quieres ayudar?</h2>
            <ul className="about-list">
              <li><a href={GITHUB} target="_blank" rel="noreferrer">Haz un fork</a> y prueba tu idea</li>
              <li><a href={`${GITHUB}/issues`} target="_blank" rel="noreferrer">Abre un issue</a> si ves un fallo</li>
              <li><a href={DISCORD} target="_blank" rel="noreferrer">Ven al Discord</a> y cuéntanos</li>
              <li>Comparte OyeChat con tu gente</li>
            </ul>
          </section>
        </div>

        <section className="about-card about-contact">
          <div className="about-contact-icon" aria-hidden="true">✉️</div>
          <div>
            <h2>Escríbenos</h2>
            <p>
              ¿Una idea, un fallo, o quieres saludar? Nuestro email es{' '}
              <a className="about-email" href={`mailto:${EMAIL}`}>{EMAIL}</a>. Te leemos. 💜
            </p>
            <div className="about-actions">
              <a className="about-btn small-btn" href={`mailto:${EMAIL}?subject=${encodeURIComponent('OyeChat 💬')}`}>✉️ Enviar un email</a>
              <button type="button" className="about-btn ghost-btn small-btn"
                onClick={() => copyText(EMAIL, '¡Email copiado! 🎉', 'email')}>📋 Copiar email</button>
            </div>
            {copied?.where === 'email' && <p className="about-copied" role="status">{copied.msg}</p>}
          </div>
        </section>

        <section>
          <h2 className="about-title">Preguntas frecuentes</h2>
          <div className="about-faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <footer className="about-footer">
          <div className="logo about-foot-logo" aria-hidden="true">O</div>
          <p><b>OyeChat</b> · versión 1.0.0</p>
          <p>© 2026 hackerboypro29 · Licencia MIT · Hecho en español, para todos 💜</p>
          <button type="button" className="primary about-back-btn" onClick={onClose}>Volver a OyeChat</button>
        </footer>
      </main>
    </div>
  )
}
