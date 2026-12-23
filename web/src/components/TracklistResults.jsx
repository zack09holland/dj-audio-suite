import { useState } from 'react'

// ── Tracklist detail (drill-down after clicking a result) ────────────────────
function TracklistDetail({ tracklist, onBack }) {
  const [copiedIdx, setCopiedIdx] = useState(null)

  function copyTrack(track, idx) {
    const text = track.artist ? `${track.artist} - ${track.name}` : track.name
    navigator.clipboard.writeText(text).then(() => {
      setCopiedIdx(idx)
      setTimeout(() => setCopiedIdx(null), 1600)
    })
  }

  return (
    <div className="tl-detail">
      {/* Header: back btn + set image + title/creator + external link */}
      <div className="tl-detail-header">
        <button className="tl-back-btn" onClick={onBack}>← Back</button>

        {tracklist.image && (
          <div className="tl-detail-art">
            <img
              src={tracklist.image}
              alt=""
              onError={e => { e.currentTarget.style.display = 'none' }}
            />
          </div>
        )}

        <div className="tl-detail-info">
          <span className="tl-detail-title">{tracklist.title}</span>
          {tracklist.creator && (
            <span className="tl-detail-creator">by {tracklist.creator}</span>
          )}
        </div>

        <a
          className="tl-detail-link"
          href={tracklist.url}
          target="_blank"
          rel="noreferrer"
          onClick={e => e.stopPropagation()}
        >
          View on 1001tracklists ↗
        </a>
      </div>

      {/* Track table */}
      <div className="tl-track-table">
        <div className="tl-track-head">
          <span className="tl-col-num">#</span>
          <span className="tl-col-art" />
          <span className="tl-col-title">Track</span>
          <span className="tl-col-dur">Time</span>
          <span className="tl-col-genre">Genre</span>
          <span className="tl-col-action" />
        </div>

        {tracklist.tracks.length === 0 && (
          <p className="tl-detail-empty">
            No identified tracks — the tracklist may be private or unidentified.
          </p>
        )}

        {tracklist.tracks.map((t, i) => {
          const isMix = t.name.startsWith('w/')
          return (
            <div
              key={i}
              className={`tl-track-row${isMix ? ' tl-track-row--mix' : ''}`}
            >
              <span className="tl-col-num">{t.num}</span>

              <div className="tl-col-art">
                <div className="tl-track-art">
                  {t.image ? (
                    <img
                      src={t.image}
                      alt=""
                      onError={e => { e.currentTarget.style.display = 'none' }}
                    />
                  ) : (
                    <span className="tl-track-art-fb">♪</span>
                  )}
                </div>
              </div>

              <div className="tl-col-title">
                {t.artist && <span className="tl-track-artist">{t.artist}</span>}
                <span className="tl-track-name">{t.name}</span>
              </div>
              <span className="tl-col-dur">{t.duration || '—'}</span>
              <span className="tl-col-genre">{t.genre || ''}</span>
              <button
                className={`tl-copy-btn${copiedIdx === i ? ' tl-copy-btn--done' : ''}`}
                onClick={() => copyTrack(t, i)}
                title="Copy artist – title to clipboard"
              >
                {copiedIdx === i ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          )
        })}
      </div>

      <div className="tl-detail-footer">
        {tracklist.tracks.length} track{tracklist.tracks.length !== 1 ? 's' : ''} identified
      </div>
    </div>
  )
}

// ── Recent search card ───────────────────────────────────────────────────────
function RecentTracklistCard({ entry, onClick }) {
  const previews = entry.previewResults || []
  const hasImages = previews.some(p => p.image)

  return (
    <div className="rs-card" onClick={onClick} title={`Search: ${entry.query}`}>
      <div className="rs-art">
        {!hasImages ? (
          <div className="rs-art-fb">📋</div>
        ) : previews.length < 4 ? (
          <img
            className="rs-art-single"
            src={previews.find(p => p.image)?.image}
            alt=""
            onError={e => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <div className="rs-art-grid">
            {previews.map((p, i) => (
              <div key={i} className="rs-art-cell">
                {p.image
                  ? <img src={p.image} alt="" onError={e => { e.currentTarget.style.display = 'none' }} />
                  : <span style={{ fontSize: 18 }}>📋</span>
                }
              </div>
            ))}
          </div>
        )}
        <div className="rs-card-overlay">
          <span className="rs-play-icon">▶</span>
        </div>
      </div>
      <div className="rs-card-body">
        <span className="rs-card-term">{entry.query}</span>
        <span className="rs-card-count">{entry.count} tracklist{entry.count !== 1 ? 's' : ''}</span>
      </div>
    </div>
  )
}

// ── Single search result card ────────────────────────────────────────────────
function TracklistCard({ result, onOpen }) {
  const [imgFailed, setImgFailed] = useState(false)

  const genres = result.genres
    ? result.genres.split(',').map(g => g.trim()).filter(Boolean).slice(0, 3)
    : []

  const views = result.views ? Number(result.views).toLocaleString() : null

  return (
    <div className="tl-card" onClick={() => onOpen(result)}>
      {/* Art */}
      <div className="tl-card-art">
        {result.image && !imgFailed ? (
          <img src={result.image} alt="" onError={() => setImgFailed(true)} />
        ) : (
          <div className="tl-card-art-placeholder">
            <span className="tl-card-art-fb">📋</span>
          </div>
        )}
        <div className="tl-card-overlay">
          <span className="tl-card-open-btn">Open ↗</span>
        </div>
      </div>

      {/* Body */}
      <div className="tl-card-body">
        <span className="tl-card-title" title={result.title}>{result.title}</span>
        {result.creator && (
          <span className="tl-card-creator">by {result.creator}</span>
        )}
        {genres.length > 0 && (
          <div className="tl-card-genres">
            {genres.map((g, i) => (
              <span key={i} className="tl-genre-tag">{g}</span>
            ))}
          </div>
        )}
        <div className="tl-card-meta">
          {result.date     && <span className="tl-meta-item">{result.date}</span>}
          {result.duration && <span className="tl-meta-item">⏱ {result.duration}</span>}
          {result.tracks   && <span className="tl-meta-item">🎵 {result.tracks}</span>}
          {views           && <span className="tl-meta-item">👁 {views}</span>}
        </div>
      </div>
    </div>
  )
}

// ── Main component ───────────────────────────────────────────────────────────
export default function TracklistResults({ results, running, recentSearches = [], onRecentSearch, onClearRecent }) {
  const [selectedTracklist, setSelectedTracklist] = useState(null)
  const [loadingTracklist, setLoadingTracklist]   = useState(false)
  const [trError, setTrError]                     = useState(null)

  async function handleOpen(result) {
    setLoadingTracklist(true)
    setTrError(null)
    setSelectedTracklist(null)
    try {
      const res  = await fetch(`/api/tracklists/tracklist?url=${encodeURIComponent(result.url)}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSelectedTracklist({ ...data, title: result.title, creator: result.creator })
    } catch (e) {
      setTrError(e.message)
    } finally {
      setLoadingTracklist(false)
    }
  }

  if (loadingTracklist) {
    return (
      <div className="tl-panel tl-panel--center">
        <div className="search-spinner">
          <span className="spinner-ring" />
          <span className="spinner-label">Loading tracklist…</span>
        </div>
      </div>
    )
  }

  if (selectedTracklist) {
    return (
      <div className="tl-panel">
        <TracklistDetail
          tracklist={selectedTracklist}
          onBack={() => { setSelectedTracklist(null); setTrError(null) }}
        />
      </div>
    )
  }

  if (running) {
    return (
      <div className="tl-panel tl-panel--center">
        <div className="search-spinner">
          <span className="spinner-ring" />
          <span className="spinner-label">Searching 1001tracklists…</span>
        </div>
        <p className="tl-search-note">This may take 10–20 seconds (Playwright browser)</p>
      </div>
    )
  }

  if (results === null) {
    if (recentSearches.length > 0) {
      return (
        <div className="tl-panel">
          <div className="rs-header">
            <span className="rs-title">Recent Searches</span>
            <button className="rs-clear-btn" onClick={onClearRecent}>Clear all</button>
          </div>
          <div className="rs-grid">
            {recentSearches.map((entry, i) => (
              <RecentTracklistCard key={i} entry={entry} onClick={() => onRecentSearch(entry)} />
            ))}
          </div>
        </div>
      )
    }
    return (
      <div className="tl-panel tl-panel--center">
        <div className="search-empty">
          <span className="search-empty-icon">📋</span>
          <p>Enter a DJ name or event and click <strong>Run</strong> to search</p>
        </div>
      </div>
    )
  }

  if (results.length === 0) {
    return (
      <div className="tl-panel tl-panel--center">
        <div className="search-empty">
          <span className="search-empty-icon">🔍</span>
          <p>No tracklists found for this query</p>
        </div>
      </div>
    )
  }

  return (
    <div className="tl-panel">
      {trError && <div className="tl-error">⚠️ {trError}</div>}

      <div className="tl-results-header">
        <span className="results-count">
          {results.length} tracklist{results.length !== 1 ? 's' : ''} found
        </span>
      </div>

      <div className="tl-list">
        {results.map((r, i) => (
          <TracklistCard key={i} result={r} onOpen={handleOpen} />
        ))}
      </div>
    </div>
  )
}
