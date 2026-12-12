import { createClient } from '@supabase/supabase-js'

const env = import.meta.env || {}
const url = env.VITE_SUPABASE_URL
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY

// Lee solo el resultado del enlace de verificación. Nunca guarda ni
// devuelve tokens: supabase-js se encarga de la sesión por su cuenta.
export function parseAuthCallback(hash = '', search = '') {
  const params = new URLSearchParams(String(search).replace(/^\?/, ''))
  const hashParams = new URLSearchParams(String(hash).replace(/^#\/?/, ''))
  hashParams.forEach((value, name) => params.set(name, value))

  const errorCode = params.get('error_code') || params.get('error')
  if (errorCode || params.has('error_description')) {
    return { status: 'error', code: errorCode || 'auth_error' }
  }

  const type = params.get('type')
  if (type === 'recovery') return { status: 'recovery', type }
  if (type === 'signup' || type === 'email') return { status: 'verified', type }
  return null
}

// Hay que capturar esto ANTES de createClient: al iniciar, supabase-js
// consume el callback y limpia los tokens de la barra de direcciones.
export const authCallback = typeof window === 'undefined'
  ? null
  : parseAuthCallback(window.location.hash, window.location.search)

export function clearAuthCallbackUrl() {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  for (const name of [
    'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
    'type', 'code', 'token_hash', 'error', 'error_code', 'error_description',
  ]) params.delete(name)
  const search = params.toString()
  window.history.replaceState(
    null, '', `${window.location.pathname}${search ? `?${search}` : ''}`,
  )
}

export const isConfigured = Boolean(url && key)
export const supabase = isConfigured ? createClient(url, key) : null
