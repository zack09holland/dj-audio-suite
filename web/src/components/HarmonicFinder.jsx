import { useState, useRef, useEffect } from 'react'

export default function HarmonicFinder({ cacheFile, seed, onSeedConsumed }) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [showSugg, setShowSugg] = useState(false)
  const [selected, setSelected] = useState(null)
  const [recs, setRecs] = useState([])
  const [loading, setLoading] = useState(false)
  const [cacheTotal, setCacheTotal] = useState(0)
  const [error, setError] = useState(null)
  const [artistView, setArtistView] = useState(null) // { artist, tracks }
  const debounceRef = useRef(null)
  const cache = cacheFile || 'library_analysis.json'
  const enc = encodeURIComponent

  // Clear state when cache file changes
  useEffect(() => {
    setSelected(null)
    setRecs([])
    setQuery('')
    setSuggestions([])
    setError(null)
    setArtistView(null)
  }, [cache])

  // Auto-search when a seed track arrives from local search "Find Similar"
  useEffect(() => {
    if (!seed) return
    onSeedConsumed?.()

    const searchName = seed.name || seed.stem || seed.title || ''
    if (!searchName) return

    setArtistView(null)
    setShowSugg(false)
    setLoading(true)
    setError(null)

    const run = async () => {
      try {
        const res = await fetch(`/api/harmonic/search?q=${enc(searchName)}&cache=${enc(cache)}`)
        const data = await res.json()
        if (data.total) setCacheTotal(data.total)

        const match = data.results?.[0]
        if (!match) {
          setError(`"${searchName}" not found in harmonic cache — run Analyze Library first.`)
          setLoading(false)
          return
        }

        setSelected(match)
        setQuery(match.artist ? `${match.artist} - ${match.title}` : match.title || match.stem)

        const recRes = await fetch(`/api/harmonic/recommend?track=${enc(match.stem)}&cache=${enc(cache)}&limit=30`)
        const recData = await recRes.json()
        if (recData.error) { setError(recData.error); setRecs([]) }
        else setRecs(recData.similar || [])
      } catch (e) {
        setError(e.message)
      } finally {
        setLoading(false)
      }
    }
    run()
  }, [seed]) // eslint-disable-line react-hooks/exhaustive-deps

  function handleQueryChange(val) {
    setQuery(val)
    setShowSugg(true)
    clearTimeout(debounceRef.current)
    if (!val.trim()) { setSuggestions([]); return }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/harmonic/search?q=${enc(val)}&cache=${enc(cache)}`)
        const data = await res.json()
        setSuggestions(data.results || [])
        if (data.total) setCacheTotal(data.total)
      } catch { setSuggestions([]) }
    }, 280)
  }

  // Core: run harmonic recommendations for a track.
  // keepArtistView=true when navigating from within an artist view.
  async function handleSelect(track, keepArtistView = false) {
    setSelected(track)
    if (!keepArtistView) setArtistView(null)
    setQuery(track.artist ? `${track.artist} - ${track.title}` : track.title || track.stem)
    setShowSugg(false)
    setSuggestions([])
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/harmonic/recommend?track=${enc(track.stem)}&cache=${enc(cache)}&limit=30`)
      const data = await res.json()
      if (data.error) { setError(data.error); setRecs([]) }
      else setRecs(data.similar || [])
    } catch (e) { setError(e.message); setRecs([]) }
    finally { setLoading(false) }
  }

  // Click an artist card: load all their library tracks + seed recommendations
  // from the best-matching track by that artist in the current results.
  async function handleArtistClick(artist) {
    const seedTrack = recs.find(r => r.artist === artist)

    // Fetch all tracks by this artist from cache
    try {
      const res = await fetch(`/api/harmonic/search?q=${enc(artist)}&cache=${enc(cache)}&limit=100`)
      const data = await res.json()
      const tracks = (data.results || []).filter(
        t => t.artist?.toLowerCase() === artist.toLowerCase()
      )
      setArtistView({ artist, tracks })
    } catch {
      setArtistView({ artist, tracks: [] })
    }

    if (seedTrack) await handleSelect(seedTrack, true)
  }

  function handleClear() {
    setQuery(''); setSuggestions([]); setSelected(null); setRecs([]); setError(null); setArtistView(null)
  }

  const relatedArtists = [
    ...new Map(
      recs.filter(r => r.artist).map(r => [r.artist, r])
    ).values()
  ].slice(0, 10)

  return (
    <div className="hf-root">
      {/* ── Search bar ── */}
      <div className="hf-searchbar">
        <div className="hf-search-wrap">
          <svg className="hf-search-icon" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
          </svg>
          <input
            className="hf-search-input"
            type="text"
            placeholder="Search your library..."
            value={query}
            onChange={e => handleQueryChange(e.target.value)}
            onFocus={() => query && suggestions.length && setShowSugg(true)}
            onBlur={() => setTimeout(() => setShowSugg(false), 160)}
          />
          {query && <button className="hf-search-clear" onClick={handleClear}>×</button>}
        </div>

        {showSugg && suggestions.length > 0 && (
          <div className="hf-suggestions">
            {suggestions.map(t => (
              <button key={t.stem} className="hf-sug-item" onMouseDown={() => handleSelect(t)}>
                <div className="hf-sug-art">
                  <img src={`/api/art?path=${enc(t.file)}`} alt=""
                    onError={e => { e.currentTarget.style.display = 'none' }} />
                  <span className="hf-sug-art-fb">♪</span>
                </div>
                <div className="hf-sug-text">
                  <span className="hf-sug-title">{t.title || t.stem}</span>
                  {t.artist && <span className="hf-sug-artist">{t.artist}</span>}
                </div>
                <div className="hf-sug-badges">
                  {t.camelot && <span className="hf-badge hf-badge-camelot">{t.camelot}</span>}
                  {t.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(t.bpm)} BPM</span>}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Body ── */}
      <div className="hf-body">
        {!selected && !loading && !error && (
          <div className="hf-empty">
            <div className="hf-empty-icon">🎼</div>
            <p className="hf-empty-title">Find Your Next Track</p>
            <p className="hf-empty-sub">
              Search for any song in your library to discover harmonically compatible matches
              using BPM, key, energy, and spectral audio features.
            </p>
            {cacheTotal > 0 && (
              <span className="hf-empty-count">{cacheTotal.toLocaleString()} tracks indexed</span>
            )}
            {cacheTotal === 0 && (
              <span className="hf-empty-count hf-empty-warn">
                No cache found — run Analyze Library first
              </span>
            )}
          </div>
        )}

        {error && (
          <div className="hf-empty">
            <div className="hf-empty-icon">⚠️</div>
            <p className="hf-empty-title">Something went wrong</p>
            <p className="hf-empty-sub">{error}</p>
          </div>
        )}

        {loading && (
          <div className="hf-loading">
            <div className="hf-spinner" />
            <span>Finding similar tracks...</span>
          </div>
        )}

        {selected && !loading && (
          <div className="hf-content">
            {/* ── Hero ── */}
            <div className="hf-hero">
              <div className="hf-hero-art">
                <img src={`/api/art?path=${enc(selected.file)}`} alt="art"
                  onError={e => { e.currentTarget.style.display = 'none' }} />
                <span className="hf-hero-art-fb">♪</span>
              </div>
              <div className="hf-hero-info">
                <span className="hf-hero-label">Based on</span>
                <h2 className="hf-hero-title">{selected.title || selected.stem}</h2>
                {selected.artist && <p className="hf-hero-artist">{selected.artist}</p>}
                <div className="hf-hero-tags">
                  {selected.camelot && <span className="hf-badge hf-badge-camelot">{selected.camelot}</span>}
                  {selected.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(selected.bpm)} BPM</span>}
                  {selected.key && <span className="hf-badge hf-badge-key">{selected.key}</span>}
                </div>
              </div>
            </div>

            {/* ── Artist View ── */}
            {artistView && (
              <section className="hf-section">
                <div className="hf-section-header">
                  <h3 className="hf-section-title">
                    Tracks by {artistView.artist}
                    <span className="hf-section-count">{artistView.tracks.length}</span>
                  </h3>
                  <button className="hf-section-close" onClick={() => setArtistView(null)} title="Close">×</button>
                </div>
                <div className="hf-tracks">
                  {artistView.tracks.length === 0 && (
                    <p className="hf-empty-sub" style={{ padding: '12px 0' }}>No tracks found for this artist.</p>
                  )}
                  {artistView.tracks.map((t, i) => (
                    <div
                      key={t.stem ?? i}
                      className="hf-track-row hf-track-clickable"
                      onClick={() => handleSelect(t)}
                      title="Find similar tracks"
                    >
                      <span className="hf-track-idx">{i + 1}</span>
                      <div className="hf-track-art">
                        <img src={`/api/art?path=${enc(t.file)}`} alt=""
                          onError={e => { e.currentTarget.style.display = 'none' }} />
                        <span className="hf-track-art-fb">♪</span>
                      </div>
                      <div className="hf-track-info">
                        <span className="hf-track-title">{t.title || t.stem}</span>
                        {t.artist && <span className="hf-track-artist">{t.artist}</span>}
                      </div>
                      <div className="hf-track-tags">
                        {t.camelot && <span className="hf-badge hf-badge-camelot">{t.camelot}</span>}
                        {t.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(t.bpm)}</span>}
                      </div>
                      <span className="hf-track-action-hint">▶ Find similar</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ── Related Artists ── */}
            {relatedArtists.length > 0 && (
              <section className="hf-section">
                <h3 className="hf-section-title">Related Artists</h3>
                <div className="hf-artists-row">
                  {relatedArtists.map(r => {
                    const count = recs.filter(x => x.artist === r.artist).length
                    const isActive = artistView?.artist === r.artist
                    return (
                      <div
                        key={r.artist}
                        className={`hf-artist-card hf-artist-clickable${isActive ? ' hf-artist-active' : ''}`}
                        onClick={() => handleArtistClick(r.artist)}
                        title={`View all tracks by ${r.artist}`}
                      >
                        <div className="hf-artist-img">
                          <img src={`/api/art?path=${enc(r.file)}`} alt={r.artist}
                            onError={e => { e.currentTarget.style.display = 'none' }} />
                          <span className="hf-artist-img-fb">♪</span>
                        </div>
                        <span className="hf-artist-name">{r.artist}</span>
                        <span className="hf-artist-count">{count} track{count !== 1 ? 's' : ''}</span>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* ── Recommended Tracks ── */}
            <section className="hf-section">
              <h3 className="hf-section-title">
                Recommended Tracks
                <span className="hf-section-count">{recs.length}</span>
              </h3>
              <div className="hf-tracks">
                {recs.map((t, i) => {
                  const pct = Math.round((t.similarity ?? 0) * 100)
                  const simColor = pct >= 90 ? 'var(--green)' : pct >= 75 ? 'var(--accent-light)' : pct >= 60 ? 'var(--yellow)' : 'var(--text-muted)'
                  return (
                    <div
                      key={t.stem ?? i}
                      className="hf-track-row hf-track-clickable"
                      onClick={() => handleSelect(t)}
                      title="Find similar tracks"
                    >
                      <span className="hf-track-idx">{i + 1}</span>
                      <div className="hf-track-art">
                        <img src={`/api/art?path=${enc(t.file)}`} alt=""
                          onError={e => { e.currentTarget.style.display = 'none' }} />
                        <span className="hf-track-art-fb">♪</span>
                      </div>
                      <div className="hf-track-info">
                        <span className="hf-track-title">{t.title || t.stem}</span>
                        {t.artist && <span className="hf-track-artist">{t.artist}</span>}
                      </div>
                      <div className="hf-track-tags">
                        {t.camelot && <span className="hf-badge hf-badge-camelot">{t.camelot}</span>}
                        {t.bpm && <span className="hf-badge hf-badge-bpm">{Math.round(t.bpm)}</span>}
                      </div>
                      <div className="hf-sim">
                        <div className="hf-sim-bar">
                          <div className="hf-sim-fill" style={{ width: `${pct}%`, background: simColor }} />
                        </div>
                        <span className="hf-sim-pct" style={{ color: simColor }}>{pct}%</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
