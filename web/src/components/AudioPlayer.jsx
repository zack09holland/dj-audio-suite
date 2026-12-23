import { useState, useRef, useEffect } from 'react'

function fmt(secs) {
  if (!secs || isNaN(secs)) return '0:00'
  const m = Math.floor(secs / 60)
  const s = Math.floor(secs % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

const IconPrev = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
    <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/>
  </svg>
)
const IconNext = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
    <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
  </svg>
)
const IconPlay = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22">
    <path d="M8 5v14l11-7z"/>
  </svg>
)
const IconPause = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22">
    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
  </svg>
)
const IconVolHigh = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
  </svg>
)
const IconVolLow = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
    <path d="M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>
  </svg>
)
const IconMute = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
    <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>
  </svg>
)

export default function AudioPlayer({ track, queue, queueIndex, onTrackChange }) {
  const audioRef   = useRef(null)
  const stateRef   = useRef({ queue, queueIndex, onTrackChange })

  const [playing,     setPlaying]     = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration,    setDuration]    = useState(0)
  const [buffered,    setBuffered]    = useState(0)
  const [volume,      setVolume]      = useState(0.8)
  const [muted,       setMuted]       = useState(false)
  const [artFailed,   setArtFailed]   = useState(false)
  const [trackMeta,   setTrackMeta]   = useState(null)

  const enc = encodeURIComponent

  // Keep ref current so the mounted 'ended' handler always sees latest state
  useEffect(() => {
    stateRef.current = { queue, queueIndex, onTrackChange }
  }, [queue, queueIndex, onTrackChange])

  // Mount stable audio event listeners once
  useEffect(() => {
    const audio = audioRef.current
    const onTime = () => {
      setCurrentTime(audio.currentTime)
      if (audio.buffered.length > 0) {
        setBuffered(audio.buffered.end(audio.buffered.length - 1))
      }
    }
    const onDur   = () => setDuration(isFinite(audio.duration) ? audio.duration : 0)
    const onPlay  = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    const onEnded = () => {
      const { queue: q, queueIndex: qi, onTrackChange: cb } = stateRef.current
      if (qi < q.length - 1) cb(q, qi + 1)
      else setPlaying(false)
    }

    audio.addEventListener('timeupdate',      onTime)
    audio.addEventListener('durationchange',  onDur)
    audio.addEventListener('play',            onPlay)
    audio.addEventListener('pause',           onPause)
    audio.addEventListener('ended',           onEnded)
    return () => {
      audio.removeEventListener('timeupdate',     onTime)
      audio.removeEventListener('durationchange', onDur)
      audio.removeEventListener('play',           onPlay)
      audio.removeEventListener('pause',          onPause)
      audio.removeEventListener('ended',          onEnded)
    }
  }, [])

  // New track → load + autoplay + fetch metadata
  useEffect(() => {
    if (!track) return
    const audio = audioRef.current
    setArtFailed(false)
    setTrackMeta(null)
    setCurrentTime(0)
    setDuration(0)
    setBuffered(0)
    audio.src = `/api/audio?path=${enc(track.path)}`
    audio.volume = muted ? 0 : volume
    audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false))

    fetch(`/api/track-info?path=${enc(track.path)}`)
      .then(r => r.json())
      .then(setTrackMeta)
      .catch(() => {})
  }, [track?.path]) // eslint-disable-line react-hooks/exhaustive-deps

  function togglePlay() {
    const a = audioRef.current
    if (playing) a.pause()
    else a.play()
  }

  function handlePrev() {
    const { queue: q, queueIndex: qi, onTrackChange: cb } = stateRef.current
    if (qi > 0) cb(q, qi - 1)
  }

  function handleNext() {
    const { queue: q, queueIndex: qi, onTrackChange: cb } = stateRef.current
    if (qi < q.length - 1) cb(q, qi + 1)
  }

  function handleSeek(e) {
    if (!duration) return
    const rect = e.currentTarget.getBoundingClientRect()
    const pct  = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    audioRef.current.currentTime = pct * duration
  }

  function handleVolume(e) {
    const v = parseFloat(e.target.value)
    setVolume(v)
    setMuted(v === 0)
    audioRef.current.volume = v
  }

  function toggleMute() {
    const a = audioRef.current
    const next = !muted
    setMuted(next)
    a.volume = next ? 0 : volume
  }

  const pct          = duration ? (currentTime / duration) * 100 : 0
  const bufferedPct  = duration ? (buffered    / duration) * 100 : 0
  const displayTitle = track ? (trackMeta?.title  || track.name) : ''
  const displayArtist= track ? (trackMeta?.artist || null) : null
  const volIcon = muted || volume === 0
    ? <IconMute />
    : volume < 0.5 ? <IconVolLow /> : <IconVolHigh />

  return (
    <>
      <audio ref={audioRef} preload="auto" />
      {track && (
        <div className="player">
          <div className="player-track">
            <div className="player-art">
              {!artFailed ? (
                <img
                  src={`/api/art?path=${enc(track.path)}`}
                  alt=""
                  onError={() => setArtFailed(true)}
                />
              ) : (
                <span className="player-art-fb">♪</span>
              )}
            </div>
            <div className="player-info">
              <span className="player-title" title={displayTitle}>{displayTitle}</span>
              {displayArtist && (
                <span className="player-artist">{displayArtist}</span>
              )}
            </div>
          </div>

          <div className="player-center">
            <div className="player-controls">
              <button
                className="player-btn"
                onClick={handlePrev}
                disabled={queueIndex === 0}
                title="Previous"
              >
                <IconPrev />
              </button>
              <button
                className="player-btn player-btn--play"
                onClick={togglePlay}
                title={playing ? 'Pause' : 'Play'}
              >
                {playing ? <IconPause /> : <IconPlay />}
              </button>
              <button
                className="player-btn"
                onClick={handleNext}
                disabled={queueIndex >= queue.length - 1}
                title="Next"
              >
                <IconNext />
              </button>
            </div>
            <div className="player-scrubber">
              <span className="player-time">{fmt(currentTime)}</span>
              <div className="player-bar" onClick={handleSeek} title="Seek">
                <div className="player-bar-buffered" style={{ width: `${bufferedPct}%` }} />
                <div className="player-bar-fill"     style={{ width: `${pct}%` }} />
                <div className="player-bar-thumb"    style={{ left:  `${pct}%` }} />
              </div>
              <span className="player-time player-time--end">{fmt(duration)}</span>
            </div>
          </div>

          <div className="player-right">
            <button className="player-vol-btn" onClick={toggleMute} title={muted ? 'Unmute' : 'Mute'}>
              {volIcon}
            </button>
            <input
              type="range"
              className="player-vol-slider"
              min="0" max="1" step="0.02"
              value={muted ? 0 : volume}
              onChange={handleVolume}
              title={`Volume ${Math.round(volume * 100)}%`}
            />
            {queue.length > 1 && (
              <span className="player-queue-pos">{queueIndex + 1} / {queue.length}</span>
            )}
          </div>
        </div>
      )}
    </>
  )
}
