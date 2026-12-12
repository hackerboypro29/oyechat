// Traductor local de la interfaz: español -> inglés, sin internet,
// sin claves y sin tocar lo que escribe la gente (oyes, mensajes, nombres,
// bios, encuestas y respuestas de Pupa quedan tal cual).
//
// Cómo funciona: un diccionario escrito a mano (translations.js) se aplica
// a los textos y atributos de la interfaz, y un MutationObserver traduce
// lo que React pinte después (modales, avisos, tiempo real). Se guarda el
// original de cada nodo, así apagarlo devuelve el español al momento, sin
// recargar. La elección vive en localStorage: queda encendido hasta que la
// persona lo apague.
import { EXACT, PATTERNS } from './translations.js'

export const LANG_KEY = 'oye-lang'
export const getLang = () => {
  try { return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'es' } catch { return 'es' }
}

// Contenido de la gente y zonas que nunca se tocan.
const SKIP = [
  '[data-no-translate]', 'script', 'style', 'textarea', '[contenteditable]',
  '.oye-body',           // texto de los oyes (y citados)
  '.bubble p',           // mensajes de chat
  '.quote',              // mensaje citado en un chat
  '.conv-bottom',        // vista previa del último mensaje
  '.tarima-bio',         // bio del perfil
  '.social-aviso-post',  // pedazo de oye dentro de un aviso
  '.oye-poll-option',    // opciones de encuesta escritas por la gente
  '.pupa-bubble',        // preguntas y respuestas de Pupa
  '.composer-note',      // puede traer el mensaje al que respondes
  '.attach-file',        // nombres de archivo
].join(',')

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt']

export function translateString(raw) {
  if (!raw) return raw
  const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/)
  const [, before, core, after] = m
  if (!core) return raw
  if (Object.prototype.hasOwnProperty.call(EXACT, core)) return before + EXACT[core] + after
  // React a veces junta fragmentos con espacios dobles; probamos normalizado.
  const squashed = core.replace(/\s+/g, ' ')
  if (squashed !== core && Object.prototype.hasOwnProperty.call(EXACT, squashed)) {
    return before + EXACT[squashed] + after
  }
  for (const [re, make] of PATTERNS) {
    const hit = squashed.match(re)
    if (hit) return before + make(hit) + after
  }
  return raw
}

let enabled = false
let observer = null
let originalTitle = null
const textNodes = new Map() // nodo -> { original, shown }
const attrEls = new Map()   // elemento -> Map(attr -> { original, shown })

const skipped = (el) => !el || Boolean(el.closest?.(SKIP))

function doText(node) {
  if (skipped(node.parentElement)) return
  const known = textNodes.get(node)
  if (known && node.nodeValue === known.shown) return
  const original = node.nodeValue
  const shown = translateString(original)
  if (shown === original) { textNodes.delete(node); return }
  textNodes.set(node, { original, shown })
  node.nodeValue = shown
}

function doAttrs(el) {
  // Los atributos (placeholder/title/aria) son interfaz aunque el texto de
  // adentro sea de la gente; solo se respeta el botón del traductor.
  if (!el || el.closest?.('[data-no-translate],script,style')) return
  for (const attr of ATTRS) {
    if (attr === 'alt' && el.closest?.('.bubble,.oye-card,.oye-quoted')) continue
    const value = el.getAttribute?.(attr)
    if (!value) continue
    let byAttr = attrEls.get(el)
    const known = byAttr?.get(attr)
    if (known && value === known.shown) continue
    const shown = translateString(value)
    if (shown === value) { byAttr?.delete(attr); continue }
    if (!byAttr) { byAttr = new Map(); attrEls.set(el, byAttr) }
    byAttr.set(attr, { original: value, shown })
    el.setAttribute(attr, shown)
  }
}

function sweep(root) {
  if (!root) return
  if (root.nodeType === 3) { doText(root); return }
  if (root.nodeType !== 1) return
  doAttrs(root)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let n
  while ((n = walker.nextNode())) {
    if (n.nodeType === 3) doText(n)
    else doAttrs(n)
  }
}

function prune() {
  for (const node of textNodes.keys()) if (!node.isConnected) textNodes.delete(node)
  for (const el of attrEls.keys()) if (!el.isConnected) attrEls.delete(el)
}

function restore() {
  for (const [node, { original, shown }] of textNodes) {
    if (node.isConnected && node.nodeValue === shown) node.nodeValue = original
  }
  for (const [el, byAttr] of attrEls) {
    if (!el.isConnected) continue
    for (const [attr, { original, shown }] of byAttr) {
      if (el.getAttribute(attr) === shown) el.setAttribute(attr, original)
    }
  }
  textNodes.clear()
  attrEls.clear()
}

// confirm()/alert() también son interfaz: se traducen solo si está encendido.
let patched = false
function patchDialogs() {
  if (patched || typeof window === 'undefined') return
  patched = true
  const realConfirm = window.confirm.bind(window)
  const realAlert = window.alert.bind(window)
  const realPrompt = window.prompt.bind(window)
  window.confirm = (msg) => realConfirm(enabled ? translateString(String(msg ?? '')) : msg)
  window.alert = (msg) => realAlert(enabled ? translateString(String(msg ?? '')) : msg)
  window.prompt = (msg, def) => realPrompt(enabled ? translateString(String(msg ?? '')) : msg, def)
}

export function setLanguage(lang) {
  const on = lang === 'en'
  try { localStorage.setItem(LANG_KEY, on ? 'en' : 'es') } catch { /* sin almacenamiento, igual funciona ahora */ }
  patchDialogs()
  document.documentElement.lang = on ? 'en' : 'es'
  if (originalTitle === null) originalTitle = document.title
  document.title = on ? translateString(originalTitle) : originalTitle

  if (!on) {
    enabled = false
    observer?.disconnect()
    observer = null
    restore()
    return
  }
  enabled = true
  prune()
  sweep(document.body)
  if (observer) return
  observer = new MutationObserver((mutations) => {
    if (!enabled) return
    observer.disconnect() // nuestros propios cambios no se re-observan
    try {
      for (const mut of mutations) {
        if (mut.type === 'characterData') doText(mut.target)
        else if (mut.type === 'attributes') doAttrs(mut.target)
        else for (const node of mut.addedNodes) sweep(node)
      }
    } finally {
      if (enabled) observe()
    }
  })
  observe()
}

function observe() {
  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRS,
  })
}
