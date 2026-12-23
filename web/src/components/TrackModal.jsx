import { useEffect, useState } from 'react'

function fmt_duration(secs) {
  if (!secs) return '—'
  const m = Math.floor(secs / 60)
  const s = Math.floor(secs % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function fmt_size(bytes) {
  if (!bytes) return '—'
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function MetaRow({ label, value }) {
  if (value === null || value === undefined || value === '') return null
  return (
    <div className="meta-row">
      <span className="meta-label">{label}</span>
      <span className="meta-value">{value}</span>
    </div>
  )
}

function MetaSection({ title, children }) {
  const hasContent = Array.isArray(children)
    ? children.some(Boolean)
    : Boolean(children)
  if (!hasContent) return null
  return (
    <div className="meta-section">
      <span className="meta-section-label">{title}</span>
      {children}
    </div>
  )
}

export default function TrackModal({ track, onClose }) {
  const [info, setInfo]       = useState(null)
  const [loading, setLoading] = useState(true)
  const [artFailed, setArtFailed] = useState(false)

  useEffect(() => {
    setLoading(true)
    setInfo(null)
    setArtFailed(false)
    fetch(`/api/track-info?path=${encodeURIComponent(track.path)}`)
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setInfo({}))
      .finally(() => setLoading(false))
  }, [track.path])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const artUrl  = `/api/art?path=${encodeURIComponent(track.path)}`
  const title   = info?.title  || track.name
  const artist  = info?.artist || null

  return (
    <div
      className="modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="modal" role="dialog" aria-modal="true">

        {/* ── Header ── */}
        <div className="modal-header">
          <div className="modal-title-block">
            <span className="modal-track-title" title={title}>{title}</span>
            {artist && <span className="modal-track-artist">{artist}</span>}
          </div>
          <button className="modal-close" onClick={onClose} title="Close (Esc)">✕</button>
        </div>

        {/* ── Body ── */}
        <div className="modal-body">

          {/* Art panel */}
          <div className="modal-art-panel">
            {!artFailed ? (
              <img src={artUrl} alt="" onError={() => setArtFailed(true)} />
            ) : (
              <div className="modal-art-placeholder">♪</div>
            )}
          </div>

          {/* Info panel */}
          <div className="modal-info">
            {loading ? (
              <div className="modal-loading">
                <span className="spinner-ring" />
              </div>
            ) : (
              <>
                <MetaSection title="Tags">
                  <MetaRow label="Title"  value={info?.title} />
                  <MetaRow label="Artist" value={info?.artist} />
                  <MetaRow label="Album"  value={info?.album} />
                  <MetaRow label="Genre"  value={info?.genre} />
                  <MetaRow label="Year"   value={info?.date} />
                  <MetaRow label="BPM"    value={info?.bpm} />
                </MetaSection>

                <MetaSection title="Audio">
                  <MetaRow label="Duration"    value={fmt_duration(info?.duration)} />
                  <MetaRow label="Bitrate"     value={info?.bitrate     ? `${info.bitrate} kbps`                      : null} />
                  <MetaRow label="Sample Rate" value={info?.sample_rate ? `${(info.sample_rate / 1000).toFixed(1)} kHz` : null} />
                  <MetaRow label="Channels"    value={info?.channels === 2 ? 'Stereo' : info?.channels === 1 ? 'Mono' : (info?.channels ?? null)} />
                  <MetaRow label="Format"      value={track.type} />
                  <MetaRow label="Size"        value={fmt_size(info?.file_size)} />
                </MetaSection>

                <MetaSection title="File">
                  <MetaRow label="Category" value={track.category} />
                  <div className="meta-row">
                    <span className="meta-label">Path</span>
                    <span className="meta-value meta-value-path" title={track.path}>
                      {track.path}
                    </span>
                  </div>
                </MetaSection>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
