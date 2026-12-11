// Pure call-signaling decisions, kept apart from React so they can be
// tested directly in Node.

export function mediaConstraints(kind) {
  return {
    audio: { echoCancellation: true, noiseSuppression: true },
    // An audio call must never ask for the camera.
    video: kind === 'video'
      ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
      : false,
  }
}

export function formatCallTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(rest).padStart(2, '0')
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

// Decide what an inbox broadcast means for this tab:
// - ignore: ours, stale, for somebody else, or not the current call
// - incoming / busy / decline-blocked: a new invite
// - current: a signal belonging to the call already in progress
// - handled: the same incoming call was answered in another of my tabs
export function signalAction({ signal, me, session, current, blockedIds = [] }) {
  if (!signal?.callId || !signal?.from || !signal?.type) return 'ignore'

  if (signal.type === 'handled') {
    return signal.from === me && signal.session !== session && current?.id === signal.callId
      ? 'handled'
      : 'ignore'
  }
  if (signal.from === me) return 'ignore'
  if (signal.to && signal.to !== me) return 'ignore'

  if (signal.type === 'invite') {
    if (blockedIds.includes(signal.from)) return 'decline-blocked'
    if (!current) return 'incoming'
    return current.id === signal.callId ? 'ignore' : 'busy'
  }

  return current?.id === signal.callId && current?.otherId === signal.from
    ? 'current'
    : 'ignore'
}
