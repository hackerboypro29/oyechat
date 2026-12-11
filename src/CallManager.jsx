import {
  forwardRef, useEffect, useImperativeHandle, useRef, useState,
} from 'react'
import { supabase } from './supabaseClient'
import { formatCallTime, mediaConstraints, signalAction } from './callUtils'
import { UserName } from './AdminTools'

const RING_MS = 45000
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }]

function initials(name = '?') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
}

function CallAvatar({ profile, size = 112 }) {
  return (
    <span className="avatar call-avatar" style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {profile?.avatar_url
        ? <img src={profile.avatar_url} alt="" />
        : initials(profile?.display_name || '?')}
    </span>
  )
}

function mediaErrorText(error, kind) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return kind === 'video'
      ? 'OyeChat no tiene permiso para usar tu cámara y tu micrófono. Actívalos en el navegador e inténtalo otra vez.'
      : 'OyeChat no tiene permiso para usar tu micrófono. Actívalo en el navegador e inténtalo otra vez.'
  }
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') {
    return kind === 'video'
      ? 'No encontré una cámara y un micrófono disponibles.'
      : 'No encontré un micrófono disponible.'
  }
  if (error?.name === 'NotReadableError') {
    return 'Tu cámara o tu micrófono están ocupados por otra app.'
  }
  return 'No pude abrir tu cámara o tu micrófono.'
}

// 1:1 WebRTC calls. Supabase Realtime broadcast is only the signaling
// mailbox (invite / accept / offer / answer / ICE); audio and video go
// peer to peer. Each user listens on oye-calls-<their id> for as long as
// OyeChat is open, so an incoming call can ring from any screen.
const CallManager = forwardRef(function CallManager(
  { user, profile, profiles, blockedIds, adminsById }, ref,
) {
  const [ui, setUi] = useState(null)
  const [notice, setNotice] = useState('')
  const [streamVersion, setStreamVersion] = useState(0)
  const [now, setNow] = useState(Date.now())

  const callRef = useRef(null)
  const senderChannelsRef = useRef(new Map())
  const noticeTimerRef = useRef(null)
  const remoteRef = useRef(null)
  const localRef = useRef(null)
  const sessionRef = useRef(
    globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
  )
  const profilesRef = useRef(profiles)
  const blockedRef = useRef(blockedIds)
  const profileRef = useRef(profile)
  profilesRef.current = profiles
  blockedRef.current = blockedIds
  profileRef.current = profile

  function showNotice(text) {
    clearTimeout(noticeTimerRef.current)
    setNotice(text)
    noticeTimerRef.current = setTimeout(() => setNotice(''), 6000)
  }

  function publish(call = callRef.current) {
    if (!call || callRef.current !== call) return
    setUi({
      phase: call.phase,
      kind: call.kind,
      other: call.other,
      muted: call.muted,
      cameraOff: call.cameraOff,
      startedAt: call.startedAt,
      hasRemote: Boolean(call.remoteStream?.getTracks().length),
    })
    setStreamVersion((v) => v + 1)
  }

  // Installed @supabase/supabase-js 2.120.0 has httpSend(), which sends a
  // broadcast over REST without first subscribing to the other person's
  // inbox. Fall back to send() (also REST while unsubscribed) if an older
  // Realtime server rejects that endpoint.
  async function deliver(to, payload) {
    let channel = senderChannelsRef.current.get(to)
    if (!channel) {
      channel = supabase.channel(`oye-calls-${to}`, {
        config: { broadcast: { self: false } },
      })
      senderChannelsRef.current.set(to, channel)
    }
    if (typeof channel.httpSend === 'function') {
      try {
        const result = await channel.httpSend('signal', payload)
        if (result?.success !== false) return
        throw new Error(result.error || 'httpSend failed')
      } catch {
        // Try the older broadcast route below.
      }
    }
    const result = await channel.send({ type: 'broadcast', event: 'signal', payload })
    if (result !== 'ok') throw new Error('No pude enviar la señal de la llamada.')
  }

  function sendSignal(to, signal, call = null) {
    const payload = {
      ...signal,
      from: user.id,
      to,
      session: sessionRef.current,
    }
    if (!call) return deliver(to, payload)
    // HTTP requests can finish out of order. One chain per call keeps
    // invite/accept/offer/answer/ICE in the order they were produced.
    call.sendChain = call.sendChain
      .catch(() => {})
      .then(() => deliver(to, payload))
    return call.sendChain
  }

  function cleanup(call) {
    if (!call) return
    clearTimeout(call.ringTimer)
    clearTimeout(call.disconnectTimer)
    call.localStream?.getTracks().forEach((track) => track.stop())
    call.remoteStream?.getTracks().forEach((track) => track.stop())
    if (call.pc) {
      call.pc.onicecandidate = null
      call.pc.ontrack = null
      call.pc.onconnectionstatechange = null
      call.pc.oniceconnectionstatechange = null
      call.pc.close()
    }
    call.pendingIce = []
    call.outgoingIce = []
  }

  function finish(call, { notice: text = '', signalType = null } = {}) {
    if (!call || callRef.current !== call) return
    // Detach first: late peer/timer events for this call are then stale.
    callRef.current = null
    setUi(null)
    cleanup(call)
    if (signalType) {
      sendSignal(call.otherId, { type: signalType, callId: call.id }, call)
        .catch(() => {})
    }
    if (text) showNotice(text)
  }

  function failCall(call, text) {
    finish(call, { notice: text, signalType: 'hangup' })
  }

  async function flushPendingIce(call) {
    const queued = call.pendingIce.splice(0)
    for (const candidate of queued) {
      try {
        await call.pc.addIceCandidate(candidate)
      } catch {
        // A candidate can become unusable after an ICE restart/failure;
        // the remaining candidates may still connect the call.
      }
    }
  }

  function flushOutgoingIce(call) {
    call.descriptionSent = true
    call.outgoingIce.splice(0).forEach((candidate) => {
      sendSignal(call.otherId, { type: 'ice', callId: call.id, candidate }, call)
        .catch(() => {})
    })
  }

  function makePeer(call) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    call.pc = pc
    call.remoteStream = new MediaStream()
    call.localStream.getTracks().forEach((track) => pc.addTrack(track, call.localStream))

    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || callRef.current !== call) return
      const plain = candidate.toJSON()
      // Never let ICE overtake the offer/answer that created it.
      if (!call.descriptionSent) call.outgoingIce.push(plain)
      else {
        sendSignal(call.otherId, { type: 'ice', callId: call.id, candidate: plain }, call)
          .catch(() => {})
      }
    }
    pc.ontrack = ({ track }) => {
      if (callRef.current !== call) return
      if (!call.remoteStream.getTracks().some((t) => t.id === track.id)) {
        call.remoteStream.addTrack(track)
      }
      publish(call)
    }
    const connectionChanged = () => {
      if (callRef.current !== call) return
      const state = pc.connectionState
      if (state === 'connected') {
        clearTimeout(call.disconnectTimer)
        clearTimeout(call.ringTimer)
        call.phase = 'active'
        call.startedAt ||= Date.now()
        publish(call)
      } else if (state === 'disconnected') {
        clearTimeout(call.disconnectTimer)
        call.disconnectTimer = setTimeout(() => {
          if (callRef.current === call && pc.connectionState === 'disconnected') {
            failCall(call, 'La llamada se cortó por la conexión.')
          }
        }, 8000)
      } else if (state === 'failed') {
        failCall(call, 'No se pudo conectar la llamada. Algunas redes móviles o Wi-Fi estrictas bloquean las llamadas directas.')
      }
    }
    pc.onconnectionstatechange = connectionChanged
    pc.oniceconnectionstatechange = () => {
      if (callRef.current === call && pc.iceConnectionState === 'failed') {
        failCall(call, 'No se pudo conectar la llamada. Algunas redes móviles o Wi-Fi estrictas bloquean las llamadas directas.')
      }
    }
    return pc
  }

  function newCall({ id, kind, direction, other, phase }) {
    return {
      id,
      kind,
      direction,
      other,
      otherId: other.id,
      phase,
      pc: null,
      localStream: null,
      remoteStream: null,
      pendingIce: [],
      outgoingIce: [],
      descriptionSent: false,
      sendChain: Promise.resolve(),
      ringTimer: null,
      disconnectTimer: null,
      startedAt: null,
      muted: false,
      cameraOff: false,
    }
  }

  async function getMedia(call) {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      throw new Error('Este navegador no permite llamadas de audio o video.')
    }
    call.localStream = await navigator.mediaDevices.getUserMedia(mediaConstraints(call.kind))
  }

  async function startCall(other, kind) {
    if (!other?.id || other.id === user.id) return
    if (callRef.current) return showNotice('Ya tienes una llamada en curso.')
    if (blockedRef.current.includes(other.id)) {
      return showNotice('Bloqueaste a esta persona.')
    }

    const call = newCall({
      id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      kind,
      direction: 'outgoing',
      other,
      phase: 'outgoing',
    })
    callRef.current = call
    publish(call)

    try {
      await getMedia(call)
      if (callRef.current !== call) return cleanup(call)
      makePeer(call)
      publish(call)
      const me = profileRef.current
      await sendSignal(other.id, {
        type: 'invite',
        callId: call.id,
        kind,
        caller: {
          id: user.id,
          display_name: me?.display_name || 'Alguien',
          username: me?.username || '',
          avatar_url: me?.avatar_url || null,
        },
      }, call)
      if (callRef.current !== call) return
      call.ringTimer = setTimeout(() => {
        finish(call, {
          notice: `${other.display_name} no contestó. Recuerda que OyeChat tiene que estar abierto.`,
          signalType: 'cancel',
        })
      }, RING_MS)
    } catch (error) {
      const text = ['NotAllowedError','SecurityError','NotFoundError','OverconstrainedError','NotReadableError','AbortError'].includes(error?.name)
        ? mediaErrorText(error, kind)
        : error?.message || 'No pude empezar la llamada.'
      finish(call, { notice: text })
    }
  }

  async function acceptCall() {
    const call = callRef.current
    if (!call || call.phase !== 'incoming') return
    call.phase = 'connecting'
    clearTimeout(call.ringTimer)
    publish(call)
    // Stop my other tabs ringing, without treating this tab as handled.
    sendSignal(user.id, { type: 'handled', callId: call.id }).catch(() => {})

    try {
      await getMedia(call)
      if (callRef.current !== call) return cleanup(call)
      makePeer(call)
      publish(call)
      await sendSignal(call.otherId, { type: 'accept', callId: call.id }, call)
      // If the offer never arrives, do not leave the camera on forever.
      call.ringTimer = setTimeout(() => {
        if (callRef.current === call && call.phase === 'connecting') {
          failCall(call, 'La llamada no se pudo conectar.')
        }
      }, RING_MS)
    } catch (error) {
      const text = ['NotAllowedError','SecurityError','NotFoundError','OverconstrainedError','NotReadableError','AbortError'].includes(error?.name)
        ? mediaErrorText(error, call.kind)
        : error?.message || 'No pude contestar la llamada.'
      finish(call, { notice: text, signalType: 'decline' })
    }
  }

  function declineCall() {
    const call = callRef.current
    if (!call) return
    sendSignal(user.id, { type: 'handled', callId: call.id }).catch(() => {})
    finish(call, { signalType: 'decline' })
  }

  async function handleCurrent(call, signal) {
    try {
      if (signal.type === 'accept' && call.direction === 'outgoing' && call.phase === 'outgoing') {
        call.phase = 'connecting'
        clearTimeout(call.ringTimer)
        publish(call)
        const offer = await call.pc.createOffer()
        await call.pc.setLocalDescription(offer)
        if (callRef.current !== call) return
        const sending = sendSignal(call.otherId, {
          type: 'offer',
          callId: call.id,
          description: { type: call.pc.localDescription.type, sdp: call.pc.localDescription.sdp },
        }, call)
        flushOutgoingIce(call)
        await sending
        call.ringTimer = setTimeout(() => {
          if (callRef.current === call && call.phase === 'connecting') {
            failCall(call, 'La llamada no se pudo conectar.')
          }
        }, RING_MS)
      } else if (signal.type === 'offer' && call.direction === 'incoming' && call.pc) {
        if (call.pc.remoteDescription) return
        await call.pc.setRemoteDescription(signal.description)
        await flushPendingIce(call)
        const answer = await call.pc.createAnswer()
        await call.pc.setLocalDescription(answer)
        if (callRef.current !== call) return
        const sending = sendSignal(call.otherId, {
          type: 'answer',
          callId: call.id,
          description: { type: call.pc.localDescription.type, sdp: call.pc.localDescription.sdp },
        }, call)
        flushOutgoingIce(call)
        await sending
      } else if (signal.type === 'answer' && call.direction === 'outgoing' && call.pc) {
        if (call.pc.remoteDescription) return
        await call.pc.setRemoteDescription(signal.description)
        await flushPendingIce(call)
      } else if (signal.type === 'ice' && signal.candidate) {
        if (!call.pc?.remoteDescription) call.pendingIce.push(signal.candidate)
        else {
          try { await call.pc.addIceCandidate(signal.candidate) } catch { /* see flushPendingIce */ }
        }
      } else if (signal.type === 'decline') {
        finish(call, { notice: `${call.other.display_name} rechazó la llamada.` })
      } else if (signal.type === 'busy') {
        finish(call, { notice: `${call.other.display_name} está en otra llamada.` })
      } else if (signal.type === 'cancel') {
        finish(call, {
          notice: call.phase === 'incoming' ? `Llamada perdida de ${call.other.display_name}.` : '',
        })
      } else if (signal.type === 'hangup') {
        finish(call, { notice: 'La llamada terminó.' })
      }
    } catch {
      if (callRef.current === call) failCall(call, 'La llamada no se pudo conectar.')
    }
  }

  useEffect(() => {
    const inbox = supabase.channel(`oye-calls-${user.id}`, {
      config: { broadcast: { self: false } },
    })
    senderChannelsRef.current.set(user.id, inbox)
    inbox
      .on('broadcast', { event: 'signal' }, ({ payload: signal }) => {
        const current = callRef.current
        const action = signalAction({
          signal,
          me: user.id,
          session: sessionRef.current,
          current,
          blockedIds: blockedRef.current,
        })
        if (action === 'busy' || action === 'decline-blocked') {
          sendSignal(signal.from, {
            type: action === 'busy' ? 'busy' : 'decline',
            callId: signal.callId,
          }).catch(() => {})
        } else if (action === 'incoming') {
          const known = profilesRef.current.find((p) => p.id === signal.from)
          const other = known || {
            id: signal.from,
            display_name: signal.caller?.display_name || 'Alguien',
            username: signal.caller?.username || '',
            avatar_url: signal.caller?.avatar_url || null,
          }
          const call = newCall({
            id: signal.callId,
            kind: signal.kind === 'video' ? 'video' : 'audio',
            direction: 'incoming',
            other,
            phase: 'incoming',
          })
          callRef.current = call
          publish(call)
          call.ringTimer = setTimeout(() => {
            finish(call, { notice: `Llamada perdida de ${other.display_name}.` })
          }, RING_MS)
        } else if (action === 'handled') {
          finish(current)
        } else if (action === 'current') {
          handleCurrent(current, signal)
        }
      })
      .subscribe()

    return () => {
      const call = callRef.current
      callRef.current = null
      cleanup(call)
      clearTimeout(noticeTimerRef.current)
      senderChannelsRef.current.forEach((channel) => supabase.removeChannel(channel))
      senderChannelsRef.current.clear()
    }
    // The inbox belongs to the signed-in user; refs carry changing data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id])

  useImperativeHandle(ref, () => ({ startCall }))

  useEffect(() => {
    if (remoteRef.current) remoteRef.current.srcObject = callRef.current?.remoteStream || null
    if (localRef.current) localRef.current.srcObject = callRef.current?.localStream || null
  }, [ui, streamVersion])

  useEffect(() => {
    if (ui?.phase !== 'active') return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ui?.phase])

  function toggleMute() {
    const call = callRef.current
    if (!call?.localStream) return
    call.muted = !call.muted
    call.localStream.getAudioTracks().forEach((track) => { track.enabled = !call.muted })
    publish(call)
  }

  function toggleCamera() {
    const call = callRef.current
    if (!call?.localStream || call.kind !== 'video') return
    call.cameraOff = !call.cameraOff
    call.localStream.getVideoTracks().forEach((track) => { track.enabled = !call.cameraOff })
    publish(call)
  }

  if (!ui) return notice ? <div className="toast call-toast" role="status">{notice}</div> : null

  const name = ui.other.display_name
  const status = ui.phase === 'incoming'
    ? ui.kind === 'video' ? 'Videollamada entrante' : 'Llamada de audio entrante'
    : ui.phase === 'outgoing'
      ? ui.kind === 'video' ? 'Llamando por video…' : 'Llamando…'
      : ui.phase === 'connecting'
        ? 'Conectando…'
        : formatCallTime((now - (ui.startedAt || now)) / 1000)
  const showRemoteVideo = ui.kind === 'video' && ui.hasRemote
    && ['connecting', 'active'].includes(ui.phase)

  return (
    <div className={`call-overlay ${showRemoteVideo ? 'has-video' : ''}`} role="dialog" aria-modal="true" aria-label={`Llamada con ${name}`}>
      {ui.kind === 'video'
        ? <video ref={remoteRef} className="call-remote" autoPlay playsInline />
        : <audio ref={remoteRef} autoPlay />}
      {!showRemoteVideo && (
        <div className="call-person">
          <CallAvatar profile={ui.other} />
          <h2><UserName profile={ui.other} adminsById={adminsById} /></h2>
          <p>{status}</p>
        </div>
      )}
      {showRemoteVideo && (
        <div className="call-video-head">
          <b><UserName profile={ui.other} adminsById={adminsById} /></b>
          <span>{status}</span>
        </div>
      )}
      {ui.kind === 'video' && ui.phase !== 'incoming' && (
        <video ref={localRef} className="call-local" autoPlay playsInline muted />
      )}

      <div className="call-controls">
        {ui.phase === 'incoming' ? (
          <>
            <button type="button" className="call-btn decline" onClick={declineCall} aria-label="Rechazar llamada" title="Rechazar">
              <span>📞</span><small>Rechazar</small>
            </button>
            <button type="button" className="call-btn accept" onClick={acceptCall} aria-label="Aceptar llamada" title="Aceptar">
              <span>{ui.kind === 'video' ? '🎥' : '📞'}</span><small>Aceptar</small>
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`call-btn ${ui.muted ? 'off' : ''}`} onClick={toggleMute}
              aria-label={ui.muted ? 'Activar micrófono' : 'Silenciar micrófono'} title={ui.muted ? 'Activar micrófono' : 'Silenciar'}>
              <span>{ui.muted ? '🔇' : '🎙️'}</span><small>{ui.muted ? 'Activar' : 'Silenciar'}</small>
            </button>
            {ui.kind === 'video' && (
              <button type="button" className={`call-btn ${ui.cameraOff ? 'off' : ''}`} onClick={toggleCamera}
                aria-label={ui.cameraOff ? 'Encender cámara' : 'Apagar cámara'} title={ui.cameraOff ? 'Encender cámara' : 'Apagar cámara'}>
                <span>{ui.cameraOff ? '🚫' : '🎥'}</span><small>Cámara</small>
              </button>
            )}
            <button type="button" className="call-btn decline"
              onClick={() => finish(callRef.current, {
                signalType: ui.phase === 'outgoing' ? 'cancel' : 'hangup',
              })}
              aria-label={ui.phase === 'outgoing' ? 'Cancelar llamada' : 'Colgar llamada'}
              title={ui.phase === 'outgoing' ? 'Cancelar' : 'Colgar'}>
              <span>📞</span><small>{ui.phase === 'outgoing' ? 'Cancelar' : 'Colgar'}</small>
            </button>
          </>
        )}
      </div>
      {notice && <div className="toast call-toast" role="status">{notice}</div>}
    </div>
  )
})

export default CallManager
