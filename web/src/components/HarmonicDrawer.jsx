import { useState, useEffect } from 'react'

export default function HarmonicDrawer({ track, cacheFile, onClose }) {
  const [loading, setLoading]       = useState(false)
  const [selected, setSelected]     = useState(null)   // current cache entry being explored
  const [recs, setRecs]             = useState([])
  const [error, setError]           = useState(null)
  const [artistView, setArtistView] = useState(null)   // { artist, tracks }
  const cache = cacheFile || 'library_analysis.json'
  const enc = encodeURIComponent

  // Fetch recommendations whenever the source track changes
  useEffect(() => {
    if (!track) return
    loadForTrackName(track.name)
  }, [track?.path]) // eslint-disable-line react-hooks/exhaustive-deps

  async function loadForTrackName(name) {
    setLoading(true)
    setError(null)
    setSelected(null)
    setRecs([])
    setArtistView(null)
    try {
      const sr = await fetch(`/api/harmonic/search?q=${enc(name)}&cache=${enc(cache)}`)
      const sd = await sr.json()
      const match = sd.results?.[0]
      if (!match) {
        setError(`"${name}" not found in harmonic cache.\nRun Analyze Library first.`)
        return
      }
      setSelected(match)
      await loadRecs(match)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  async function loadRecs(cacheEntry) {
    const rr = await fetch(`/api/harmonic/recommend?track=${enc(cacheEntry.stem)}&cache=${enc(cache)}&limit=25`)
    const rd = await rr.json()
    if (rd.error) { setError(rd.error); setRecs([]) }
    else setRecs(rd.similar || [])
  }

  // Click a recommendation — pivot to recommendations for that track
  async function handleRecClick(t) {
    setLoading(true)
    setError(null)
    setArtistView(null)
    setSelected(t)
    try { await loadRecs(t) }
    catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  // Click an artist pill — show all their tracks + pivot recs
  async function handleArtistClick(artist) {
    const seed = recs.find(r => r.artist === artist)
    try {
      const ar = await fetch(`/api/harmonic/search?q=${enc(artist)}&cache=${enc(cache)}&limit=100`)
      const ad = await ar.json()
      const tracks = (ad.results || []).filter(t => t.artist?.toLowerCase() === artist.toLowerCase())
      setArtistView({ artist, tracks })
    } catch { setArtistView({ artist, tracks: [] }) }
    if (seed) await handleRecClick(seed)
  }

  const relatedArtists = [
    ...new Map(recs.filter(r => r.artist).map(r => [r.artist, r])).values()
  ].slice(0, 6)

  const displayName = selected
    ? (selected.artist ? `${selected.artist} - ${selected.title}` : selected.title || selected.stem)
    : track?.name

  return (
    <div className="hd-root">
      {/* ── Header ── */}
      <div className="hd-header">
        <div className="hd-header-art">
          <img
            src={`/api/art?path=${enc(track.path)}`} alt=""
            onError={e => { e.currentTarget.style.display = 'none' }}
          />
          <span className="hd-header-art-fb">♪</span>
        </div>
        <div className="hd-header-info">
          <span className="hd-header-label">Similar to</span>
          <span className="hd-header-name" title={displayName}>{displayName}</span>
          {selected && (
            <div className="hd-header-tags">
              {selected.camelot && <span className="hf-badge hf-badge-camelot">{selected.camelot}</span>}
              {selected.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(selected.bpm)} BPM</span>}
              {selected.key && <span className="hf-badge hf-badge-key">{selected.key}</span>}
            </div>
          )}
        </div>
        <button className="hd-close" onClick={onClose} title="Close panel">×</button>
      </div>

      {/* ── Body ── */}
      <div className="hd-body">

        {loading && (
          <div className="hd-state">
            <div className="hd-spinner" />
            <span>Finding similar tracks…</span>
          </div>
        )}

        {!loading && error && (
          <div className="hd-state hd-state--error">
            <span className="hd-state-icon">⚠️</span>
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && selected && (
          <>
            {/* Artist view */}
            {artistView && (
              <div className="hd-section">
                <div className="hd-section-head">
                  <span className="hd-section-title">Tracks by {artistView.artist}</span>
                  <button className="hd-section-x" onClick={() => setArtistView(null)}>×</button>
                </div>
                <div className="hd-track-list">
                  {artistView.tracks.map((t, i) => (
                    <div
                      key={t.stem ?? i}
                      className="hd-track-row"
                      onClick={() => handleRecClick(t)}
                      title="Find similar"
                    >
                      <div className="hd-track-art">
                        <img src={`/api/art?path=${enc(t.file)}`} alt=""
                          onError={e => { e.currentTarget.style.display = 'none' }} />
                        <span className="hd-track-art-fb">♪</span>
                      </div>
                      <div className="hd-track-info">
                        <span className="hd-track-title">{t.title || t.stem}</span>
                        <div className="hd-track-badges">
                          {t.camelot && <span className="hf-badge hf-badge-camelot">{t.camelot}</span>}
                          {t.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(t.bpm)} BPM</span>}
                          {t.key && <span className="hf-badge hf-badge-key">{t.key}</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Related artists */}
            {relatedArtists.length > 0 && (
              <div className="hd-section">
                <span className="hd-section-title">Related Artists</span>
                <div className="hd-artists-row">
                  {relatedArtists.map(r => (
                    <div
                      key={r.artist}
                      className={`hd-artist${artistView?.artist === r.artist ? ' hd-artist--active' : ''}`}
                      onClick={() => handleArtistClick(r.artist)}
                      title={r.artist}
                    >
                      <div className="hd-artist-img">
                        <img src={`/api/art?path=${enc(r.file)}`} alt={r.artist}
                          onError={e => { e.currentTarget.style.display = 'none' }} />
                        <span className="hd-artist-img-fb">♪</span>
                      </div>
                      <span className="hd-artist-name">{r.artist}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recommended tracks */}
            <div className="hd-section">
              <div className="hd-section-head">
                <span className="hd-section-title">Recommended</span>
                <span className="hd-section-count">{recs.length}</span>
              </div>
              <div className="hd-track-list">
                {recs.map((t, i) => {
                  const pct = Math.round((t.similarity ?? 0) * 100)
                  const simColor = pct >= 90 ? 'var(--green)' : pct >= 75 ? 'var(--accent-light)' : pct >= 60 ? 'var(--yellow)' : 'var(--text-muted)'
                  return (
                    <div
                      key={t.stem ?? i}
                      className="hd-track-row"
                      onClick={() => handleRecClick(t)}
                      title="Find similar"
                    >
                      <span className="hd-track-idx">{i + 1}</span>
                      <div className="hd-track-art">
                        <img src={`/api/art?path=${enc(t.file)}`} alt=""
                          onError={e => { e.currentTarget.style.display = 'none' }} />
                        <span className="hd-track-art-fb">♪</span>
                      </div>
                      <div className="hd-track-info">
                        <span className="hd-track-title">{t.title || t.stem}</span>
                        {t.artist && <span className="hd-track-artist">{t.artist}</span>}
                        <div className="hd-track-badges">
                          {t.camelot && <span className="hf-badge hf-badge-camelot">{t.camelot}</span>}
                          {t.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(t.bpm)} BPM</span>}
                          {t.key && <span className="hf-badge hf-badge-key">{t.key}</span>}
                        </div>
                      </div>
                      <div className="hd-track-sim">
                        <div className="hd-sim-bar">
                          <div className="hd-sim-fill" style={{ width: `${pct}%`, background: simColor }} />
                        </div>
                        <span className="hd-sim-pct" style={{ color: simColor }}>{pct}%</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
