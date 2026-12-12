import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabaseClient'
import { SUGGESTED, answerQuestion } from './pupaKnowledge'

// Enlaces y emails clicables, sin HTML de nadie: React escapa el texto y
// aquí solo se reconocen direcciones http(s) y correos.
function RichText({ text }) {
  const parts = []
  const re = /(https?:\/\/[^\s]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g
  let last = 0
  let m
  while ((m = re.exec(text)) !== null) {
    let value = m[0]
    const trailing = value.match(/[.,;:!?)]+$/)
    if (trailing) value = value.slice(0, -trailing[0].length)
    if (m.index > last) parts.push(text.slice(last, m.index))
    const isEmail = !value.startsWith('http')
    parts.push(
      <a key={`${m.index}-${value}`} href={isEmail ? `mailto:${value}` : value}
        target={isEmail ? undefined : '_blank'} rel="noreferrer">{value}</a>,
    )
    last = m.index + value.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

const WELCOME =
  '¡Oye, mi hermano! 👮 Soy Pupa, el asistente de OyeChat.\n' +
  'Pregúntame de llamadas, grupos, admins, el Discord, tu contraseña o cómo bajar el código. ' +
  'Respondo con lo que me enseñaron de la página, sin inventar.'

export default function PupaAssistant({ onClose }) {
  const [messages, setMessages] = useState([{ from: 'pupa', text: WELCOME }])
  const [taught, setTaught] = useState([])
  const [draft, setDraft] = useState('')
  const [typing, setTyping] = useState(false)
  const bottomRef = useRef(null)
  const timerRef = useRef(null)
  const taughtRef = useRef([])
  taughtRef.current = taught

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(timerRef.current)
    }
  }, [onClose])

  // Las respuestas enseñadas por los admins. Si la tabla todavía no
  // existe, no pasa nada: Pupa responde con lo que trae de fábrica.
  useEffect(() => {
    let alive = true
    if (!supabase) return undefined
    supabase.from('oye_bot_answers')
      .select('id, question, keywords, answer, enabled')
      .eq('enabled', true).limit(500)
      .then(({ data, error }) => { if (alive && !error) setTaught(data || []) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, typing])

  function ask(raw) {
    const text = String(raw || '').trim()
    if (!text || typing) return
    setDraft('')
    setMessages((old) => [...old, { from: 'me', text }])
    setTyping(true)
    timerRef.current = setTimeout(() => {
      const result = answerQuestion(text, taughtRef.current)
      setTyping(false)
      if (result) setMessages((old) => [...old, { from: 'pupa', text: result.answer }])
    }, 620)
  }

  return (
    <div className="modal-back pupa-back" onClick={onClose}>
      <main className="pupa" role="dialog" aria-modal="true" aria-label="Pupa, asistente de OyeChat"
        onClick={(e) => e.stopPropagation()}>
        <header className="pupa-head">
          <span className="pupa-avatar" aria-hidden="true">👮</span>
          <span className="pupa-who">
            <b>Pupa</b>
            <small><i className="pupa-dot" /> Asistente de OyeChat · te digo cómo va la cosa</small>
          </span>
          <button type="button" className="pupa-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>

        <div className="pupa-messages" aria-live="polite">
          {messages.map((m, i) => (
            <div key={i} className={`pupa-row ${m.from}`}>
              {m.from === 'pupa' && <span className="pupa-mini" aria-hidden="true">👮</span>}
              <div className="pupa-bubble"><RichText text={m.text} /></div>
            </div>
          ))}
          {typing && (
            <div className="pupa-row pupa">
              <span className="pupa-mini" aria-hidden="true">👮</span>
              <div className="pupa-bubble pupa-typing" aria-label="Pupa está escribiendo">
                <i /><i /><i />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="pupa-chips">
          {SUGGESTED.map((q) => (
            <button key={q} type="button" disabled={typing} onClick={() => ask(q)}>{q}</button>
          ))}
        </div>

        <form className="pupa-composer" onSubmit={(e) => { e.preventDefault(); ask(draft) }}>
          <input value={draft} maxLength={300} autoFocus
            placeholder="Pregúntale a Pupa…"
            onChange={(e) => setDraft(e.target.value)} />
          <button className="send" title="Preguntar" disabled={typing || !draft.trim()}>➤</button>
        </form>
        <p className="pupa-note">
          Pupa responde con respuestas escritas y enseñadas por los admins; no es una IA.
        </p>
      </main>
    </div>
  )
}

const EMPTY = { id: null, question: '', keywords: '', answer: '', enabled: true }

// Sección del panel admin. Solo se pinta a quien puede, y la base de
// datos lo vuelve a comprobar en cada cambio.
export function TeachPupa({ user, fail }) {
  const [rows, setRows] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('oye_bot_answers')
      .select('*').order('updated_at', { ascending: false }).limit(500)
    setLoaded(true)
    if (error) { setMissing(true); return }
    setMissing(false)
    setRows(data || [])
  }, [])

  useEffect(() => { load() }, [load])

  async function save(ev) {
    ev.preventDefault()
    const payload = {
      question: form.question.trim(),
      keywords: form.keywords.trim(),
      answer: form.answer.trim(),
      enabled: Boolean(form.enabled),
      updated_by: user.id,
    }
    if (!payload.question || !payload.answer) return
    setBusy(true)
    const { error } = form.id
      ? await supabase.from('oye_bot_answers').update(payload).eq('id', form.id)
      : await supabase.from('oye_bot_answers').insert(payload)
    setBusy(false)
    if (error) return fail(error)
    setForm(EMPTY)
    setOpen(false)
    load()
  }

  async function change(row, patch) {
    setBusy(true)
    const { error } = await supabase.from('oye_bot_answers')
      .update({ ...patch, updated_by: user.id }).eq('id', row.id)
    setBusy(false)
    if (error) return fail(error)
    load()
  }

  async function remove(row) {
    if (!confirm(`¿Quitarle a Pupa la respuesta “${row.question}”?`)) return
    setBusy(true)
    const { error } = await supabase.from('oye_bot_answers').delete().eq('id', row.id)
    setBusy(false)
    if (error) return fail(error)
    if (form.id === row.id) { setForm(EMPTY); setOpen(false) }
    load()
  }

  return (
    <>
      <h3 className="section">👮 Enseñar a Pupa ({rows.length})</h3>
      <div className="admin-card pupa-teach">
        <p className="muted small-text pupa-teach-intro">
          Escribe una pregunta, las palabras que la disparan y lo que Pupa debe contestar.
          Lo enseñado manda sobre lo que trae de fábrica. Ojo: las respuestas activadas
          las puede leer cualquiera, así que nada de secretos.
        </p>
        {missing && loaded ? (
          <p className="notice">
            Falta la tabla de Pupa en Supabase. Pega <b>pupa-sql.txt</b> en el SQL Editor,
            pulsa Run y vuelve aquí. Mientras tanto Pupa responde con lo de fábrica.
          </p>
        ) : (
          <>
            {!open && (
              <button className="primary small" onClick={() => { setForm(EMPTY); setOpen(true) }}>
                + Enseñar una respuesta
              </button>
            )}
            {open && (
              <form className="pupa-form" onSubmit={save}>
                <label>
                  Pregunta
                  <input required maxLength={200} autoFocus value={form.question}
                    placeholder="¿Cuándo es el próximo evento?"
                    onChange={(e) => setForm({ ...form, question: e.target.value })} />
                </label>
                <label>
                  Palabras clave, separadas por comas
                  <input maxLength={400} value={form.keywords}
                    placeholder="evento, torneo, party, event"
                    onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
                </label>
                <label>
                  Lo que Pupa contesta
                  <textarea required rows={4} maxLength={2000} value={form.answer}
                    placeholder="Oye, mi hermano…"
                    onChange={(e) => setForm({ ...form, answer: e.target.value })} />
                </label>
                <label className="pupa-enabled">
                  <input type="checkbox" checked={form.enabled}
                    onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
                  <span>Activada: Pupa ya la puede usar</span>
                </label>
                <div className="admin-actions">
                  <button className="primary small" disabled={busy}>
                    {busy ? 'Guardando…' : form.id ? 'Guardar cambios' : 'Enseñar a Pupa'}
                  </button>
                  <button type="button" className="ghost small"
                    onClick={() => { setForm(EMPTY); setOpen(false) }}>Cancelar</button>
                </div>
              </form>
            )}
            {loaded && !rows.length && !open && (
              <p className="muted small-text">Todavía no le enseñaste nada. Pupa sabe lo de fábrica.</p>
            )}
            {rows.map((row) => (
              <div key={row.id} className={`pupa-taught ${row.enabled ? '' : 'off'}`}>
                <b>{row.enabled ? '👮' : '💤'} {row.question}</b>
                {row.keywords && <small>Palabras: {row.keywords}</small>}
                <p>{row.answer}</p>
                <div className="admin-actions">
                  <button className="ghost small" disabled={busy}
                    onClick={() => { setForm({ ...row }); setOpen(true) }}>✏️ Editar</button>
                  <button className="ghost small" disabled={busy}
                    onClick={() => change(row, { enabled: !row.enabled })}>
                    {row.enabled ? '💤 Apagar' : '✅ Activar'}
                  </button>
                  <button className="ghost small danger-text" disabled={busy}
                    onClick={() => remove(row)}>🗑️ Borrar</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  )
}
