import { useState } from 'react'

function RecentSearchCard({ entry, onClick }) {
  const tracks = entry.previewTracks || []

  return (
    <div className="rs-card" onClick={onClick} title={`Search: ${entry.term}`}>
      <div className="rs-art">
        {tracks.length === 0 ? (
          <div className="rs-art-fb">🎵</div>
        ) : tracks.length < 4 ? (
          <img
            className="rs-art-single"
            src={`/api/art?path=${encodeURIComponent(tracks[0].path)}`}
            alt=""
            onError={e => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <div className="rs-art-grid">
            {tracks.map((t, i) => (
              <div key={i} className="rs-art-cell">
                <img
                  src={`/api/art?path=${encodeURIComponent(t.path)}`}
                  alt=""
                  onError={e => { e.currentTarget.style.display = 'none' }}
                />
              </div>
            ))}
          </div>
        )}
        <div className="rs-card-overlay">
          <span className="rs-play-icon">▶</span>
        </div>
      </div>
      <div className="rs-card-body">
        <span className="rs-card-term">{entry.term}</span>
        <span className="rs-card-count">{entry.count} track{entry.count !== 1 ? 's' : ''}</span>
      </div>
    </div>
  )
}

const TYPE_COLORS = {
  MP3:  '#a78bfa',
  M4A:  '#34d399',
  FLAC: '#60a5fa',
  WAV:  '#fbbf24',
  OPUS: '#f472b6',
}

function TrackCard({ track, onSelect, onFindSimilar, onPlay }) {
  const [artFailed, setArtFailed] = useState(false)
  const accentColor = TYPE_COLORS[track.type] || '#9490b8'

  return (
    <div className="track-card">
      <div className="card-art">
        {!artFailed ? (
          <img
            src={`/api/art?path=${encodeURIComponent(track.path)}`}
            alt=""
            onError={() => setArtFailed(true)}
          />
        ) : (
          <div className="card-art-placeholder">
            <span className="card-art-note">♪</span>
          </div>
        )}
        <span className="card-type-badge" style={{ color: accentColor }}>
          {track.type}
        </span>

        {/* Hover overlay: centered play + bottom secondary actions */}
        <div className="card-actions-overlay">
          <button
            className="card-play-btn"
            onClick={e => { e.stopPropagation(); onPlay(track) }}
            title="Play"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" width="26" height="26">
              <path d="M8 5v14l11-7z"/>
            </svg>
          </button>
          <div className="card-secondary-btns">
            <button
              className="card-action-btn"
              onClick={e => { e.stopPropagation(); onSelect(track) }}
              title="View track info"
            >
              <span className="card-action-icon">ℹ</span>Info
            </button>
            <button
              className="card-action-btn card-action-btn--similar"
              onClick={e => { e.stopPropagation(); onFindSimilar(track) }}
              title="Find harmonically similar tracks"
            >
              <span className="card-action-icon">🎼</span>Similar
            </button>
          </div>
        </div>
      </div>

      <div className="card-body" onClick={() => onSelect(track)} style={{ cursor: 'pointer' }}>
        <p className="card-name" title={track.name}>{track.name}</p>
        <p className="card-category" title={track.category}>{track.category}</p>
      </div>
    </div>
  )
}

export default function SearchResults({ results, running, onTrackSelect, onFindSimilar, onPlay, recentSearches = [], onRecentSearch, onClearRecent }) {

  if (running) {
    return (
      <div className="search-results-panel state-center">
        <div className="search-spinner">
          <span className="spinner-ring" />
          <span className="spinner-label">Searching library…</span>
        </div>
      </div>
    )
  }

  if (results === null) {
    if (recentSearches.length > 0) {
      return (
        <div className="search-results-panel">
          <div className="rs-header">
            <span className="rs-title">Recent Searches</span>
            <button className="rs-clear-btn" onClick={onClearRecent}>Clear all</button>
          </div>
          <div className="rs-grid">
            {recentSearches.map((entry, i) => (
              <RecentSearchCard key={i} entry={entry} onClick={() => onRecentSearch(entry)} />
            ))}
          </div>
        </div>
      )
    }
    return (
      <div className="search-results-panel state-center">
        <div className="search-empty">
          <span className="search-empty-icon">🎵</span>
          <p>Enter a search term and click <strong>Run</strong> to find tracks</p>
        </div>
      </div>
    )
  }

  if (results.length === 0) {
    return (
      <div className="search-results-panel state-center">
        <div className="search-empty">
          <span className="search-empty-icon">🔍</span>
          <p>No tracks matched your search</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="search-results-panel">
        <div className="results-header">
          <span className="results-count">
            {results.length} track{results.length !== 1 ? 's' : ''} found
          </span>
          <span className="results-types">
            {[...new Set(results.map((r) => r.type))].map((t) => (
              <span
                key={t}
                className="results-type-pill"
                style={{ borderColor: TYPE_COLORS[t] || '#9490b8', color: TYPE_COLORS[t] || '#9490b8' }}
              >
                {t}
              </span>
            ))}
          </span>
        </div>

        <div className="card-grid">
          {results.map((track, i) => (
            <TrackCard
              key={i}
              track={track}
              onSelect={onTrackSelect}
              onFindSimilar={onFindSimilar}
              onPlay={onPlay}
            />
          ))}
        </div>
      </div>
    </>
  )
}
