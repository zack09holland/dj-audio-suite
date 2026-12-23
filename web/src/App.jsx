import { useState, useRef } from 'react'
import Sidebar from './components/Sidebar'
import CommandForm from './components/CommandForm'
import OutputConsole from './components/OutputConsole'
import SearchResults from './components/SearchResults'
import TrackInfoPanel from './components/TrackInfoPanel'
import HarmonicFinder from './components/HarmonicFinder'
import HarmonicDrawer from './components/HarmonicDrawer'
import TracklistResults from './components/TracklistResults'
import AudioPlayer from './components/AudioPlayer'
import { COMMANDS } from './commands'

// ── status helpers ──────────────────────────────────────────
function StatusBadge({ running, exitCode }) {
  if (running) {
    return (
      <span className="status-badge running">
        <span className="status-dot" />
        Running
      </span>
    )
  }
  if (exitCode === null) {
    return (
      <span className="status-badge idle">
        <span className="status-dot" />
        Idle
      </span>
    )
  }
  if (exitCode === 0) {
    return (
      <span className="status-badge done">
        <span className="status-dot" />
        Done
      </span>
    )
  }
  return (
    <span className="status-badge error">
      <span className="status-dot" />
      Error ({exitCode})
    </span>
  )
}

// ── arg builder ─────────────────────────────────────────────
function buildArgs(command, values, mode) {
  const args = [...command.args]

  if (command.modeField && mode) args.push(mode)

  const fields = command.modeField
    ? command.modes?.find((m) => m.value === mode)?.fields ?? []
    : command.fields ?? []

  for (const field of fields) {
    const value = values[field.name]

    if (field.type === 'toggle') {
      if (value) args.push(field.flag)
      continue
    }

    if (!value && value !== 0) continue

    if (field.multi) {
      const tokens = String(value).trim().split(/\s+/).filter(Boolean)
      if (tokens.length) args.push(field.flag, ...tokens)
      continue
    }

    args.push(field.flag, String(value))
  }

  if (command.extraArgs) args.push(...command.extraArgs)

  return args
}

// ── Main App ────────────────────────────────────────────────
export default function App() {
  const [active, setActive] = useState(COMMANDS[0])

  // All per-command state in one map — survives navigation between pages
  const [cmdState, setCmdState] = useState({})

  // Global running flag (only one command runs at a time)
  const [running, setRunning] = useState(false)

  // Seed to trigger harmonic auto-search when navigating to harmonic page
  const [harmonicSeed, setHarmonicSeed] = useState(null)
  // Track that opened the harmonic drawer on the search page
  const [searchHarmonicTrack, setSearchHarmonicTrack] = useState(null)

  // ── Browse helper for search topbar ───────────────────────
  async function handleBrowseMusicDir() {
    try {
      const res = await fetch('/api/browse?kind=folder')
      const { path } = await res.json()
      if (path) updateCS({ values: { ...cmdState[active.id]?.values, music_dir: path } })
    } catch {}
  }

  // ── Music player state ─────────────────────────────────────
  const [playerQueue, setPlayerQueue] = useState([])
  const [playerIndex, setPlayerIndex] = useState(0)
  const playerTrack = playerQueue[playerIndex] ?? null

  function handlePlay(track, allResults) {
    const queue = allResults || [track]
    const idx   = queue.findIndex(r => r.path === track.path)
    setPlayerQueue(queue)
    setPlayerIndex(idx >= 0 ? idx : 0)
  }

  function handleTrackChange(queue, newIndex) {
    setPlayerQueue(queue)
    setPlayerIndex(newIndex)
  }

  const abortRef = useRef(null)

  // ── Per-command state selectors ────────────────────────────
  const cs            = cmdState[active.id] ?? {}
  const values        = cs.values        ?? {}
  const mode          = cs.mode          ?? (active.modeField ? active.modes?.[0]?.value ?? null : null)
  const lines         = cs.lines         ?? []
  const exitCode      = cs.exitCode      ?? null
  const searchResults    = cs.searchResults    ?? null
  const tracklistResults = cs.tracklistResults ?? null
  const selectedTrack    = cs.selectedTrack    ?? null

  function updateCS(updates, cmdId = active.id) {
    setCmdState(prev => ({
      ...prev,
      [cmdId]: { ...(prev[cmdId] ?? {}), ...updates },
    }))
  }

  const setValues        = v => updateCS({ values: v })
  const setMode          = m => updateCS({ mode: m })
  const setExitCode      = c => updateCS({ exitCode: c })  // eslint-disable-line no-unused-vars
  const setSearchResults = r => updateCS({ searchResults: r })
  const setSelectedTrack = t => updateCS({ selectedTrack: t })

  // ── Navigation — state persists per command ────────────────
  function handleSelectCommand(cmd) {
    setActive(cmd)
  }

  // ── Find Similar handler ───────────────────────────────────
  // On the search page → open drawer. Anywhere else → navigate to harmonic.
  function handleFindSimilar(track) {
    if (active.id === 'search') {
      setSearchHarmonicTrack(track)
    } else {
      const harmonicCmd = COMMANDS.find(c => c.id === 'harmonic')
      updateCS({ mode: 'find' }, 'harmonic')
      setActive(harmonicCmd)
      setHarmonicSeed(track)
    }
  }

  // ── Recent searches (persisted in localStorage) ───────────
  const [recentSearches, setRecentSearches] = useState(() => {
    try { return JSON.parse(localStorage.getItem('djsuite_recent_searches') || '[]') }
    catch { return [] }
  })

  function handleRecentSearch(entry) {
    const v = { search_term: entry.term, music_dir: entry.music_dir }
    updateCS({ values: v })
    handleSearchRun(v)
  }

  function handleClearRecent() {
    setRecentSearches([])
    localStorage.removeItem('djsuite_recent_searches')
  }

  // ── Recent tracklist searches (persisted in localStorage) ──
  const [recentTracklistSearches, setRecentTracklistSearches] = useState(() => {
    try { return JSON.parse(localStorage.getItem('djsuite_recent_tracklists') || '[]') }
    catch { return [] }
  })

  function handleRecentTracklist(entry) {
    handleTracklistRun(entry.query)
  }

  function handleClearRecentTracklists() {
    setRecentTracklistSearches([])
    localStorage.removeItem('djsuite_recent_tracklists')
  }

  // ── Local music search ─────────────────────────────────────
  async function handleSearchRun(overrideValues = null) {
    const v = overrideValues || values
    if (overrideValues) updateCS({ values: overrideValues })
    updateCS({ searchResults: null, exitCode: null })
    setRunning(true)
    try {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          search_term: v.search_term || '',
          music_dir: v.music_dir || '',
        }),
      })
      const { results } = await res.json()

      // Save to recent searches on success
      if (v.search_term && results && results.length > 0) {
        const entry = {
          term: v.search_term,
          music_dir: v.music_dir || '',
          timestamp: Date.now(),
          count: results.length,
          previewTracks: results.slice(0, 4).map(r => ({ path: r.path, name: r.name })),
        }
        setRecentSearches(prev => {
          const filtered = prev.filter(r => r.term.toLowerCase() !== entry.term.toLowerCase())
          const next = [entry, ...filtered].slice(0, 8)
          localStorage.setItem('djsuite_recent_searches', JSON.stringify(next))
          return next
        })
      }

      updateCS({ searchResults: results, exitCode: 0 })
    } catch {
      updateCS({ searchResults: [], exitCode: 1 })
    } finally {
      setRunning(false)
    }
  }

  // ── 1001 Tracklists search ────────────────────────────────
  async function handleTracklistRun(overrideQuery = null) {
    const query = overrideQuery !== null ? overrideQuery : (values.query || '')
    if (overrideQuery !== null) updateCS({ values: { ...cmdState['tracklists']?.values, query: overrideQuery } }, 'tracklists')
    updateCS({ tracklistResults: null, exitCode: null })
    setRunning(true)
    try {
      const res  = await fetch('/api/tracklists/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)

      if (query && data.results?.length > 0) {
        const entry = {
          query,
          timestamp: Date.now(),
          count: data.results.length,
          previewResults: data.results.slice(0, 4).map(r => ({
            title: r.title,
            creator: r.creator,
            image: r.image || null,
          })),
        }
        setRecentTracklistSearches(prev => {
          const filtered = prev.filter(r => r.query.toLowerCase() !== query.toLowerCase())
          const next = [entry, ...filtered].slice(0, 8)
          localStorage.setItem('djsuite_recent_tracklists', JSON.stringify(next))
          return next
        })
      }

      updateCS({ tracklistResults: data.results, exitCode: 0 })
    } catch {
      updateCS({ tracklistResults: [], exitCode: 1 })
    } finally {
      setRunning(false)
    }
  }

  // ── SSE command runner ─────────────────────────────────────
  async function handleRun() {
    if (active.id === 'search')     return handleSearchRun()
    if (active.id === 'tracklists') return handleTracklistRun()

    const activeId = active.id
    const args = buildArgs(active, values, mode)
    const cmdLine = '$ python run.py ' + args.join(' ')

    updateCS({ lines: [cmdLine, ''], exitCode: null }, activeId)
    setRunning(true)

    const controller = new AbortController()
    abortRef.current = controller

    function appendLine(line) {
      setCmdState(prev => ({
        ...prev,
        [activeId]: {
          ...(prev[activeId] ?? {}),
          lines: [...(prev[activeId]?.lines ?? []), line],
        },
      }))
    }

    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ args }),
        signal: controller.signal,
      })

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop()

        for (const event of events) {
          const dataLine = event.split('\n').find(l => l.startsWith('data: '))
          if (!dataLine) continue
          try {
            const payload = JSON.parse(dataLine.slice(6))
            if (payload.line !== undefined) appendLine(payload.line)
            if (payload.done) {
              updateCS({ exitCode: payload.code }, activeId)
              setRunning(false)
            }
            if (payload.error) {
              appendLine(`[ERROR] ${payload.error}`)
              updateCS({ exitCode: 1 }, activeId)
              setRunning(false)
            }
          } catch { /* ignore JSON parse errors in stream */ }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setCmdState(prev => ({
          ...prev,
          [activeId]: {
            ...(prev[activeId] ?? {}),
            lines: [...(prev[activeId]?.lines ?? []), `[ERROR] ${err.message}`],
            exitCode: 1,
          },
        }))
      }
      setRunning(false)
    }
  }

  function handleStop() {
    abortRef.current?.abort()
    setRunning(false)
    setCmdState(prev => {
      const cur = prev[active.id]?.lines ?? []
      return {
        ...prev,
        [active.id]: {
          ...(prev[active.id] ?? {}),
          lines: [...cur, '', '[Stopped by user]'],
        },
      }
    })
  }

  function handleClear() {
    updateCS({ lines: [], exitCode: null })
  }

  // ── Layout ─────────────────────────────────────────────────
  const isHarmonicFind = active.id === 'harmonic' && mode === 'find'
  const harmonicValues = cmdState['harmonic']?.values ?? {}

  return (
    <div className="app">
      <div className="app-body">
      <Sidebar active={active} onSelect={handleSelectCommand} />

      <div className="main">
        <div className="topbar">
          <span className="topbar-title">{active.label}</span>
          <span className="topbar-desc">{active.description}</span>
          <span className="topbar-spacer" />
          <StatusBadge running={running} exitCode={exitCode} />
        </div>

        <div className="workspace">
          {active.id === 'search' ? (
            /* ── Search page: horizontal top bar + full-width results ── */
            <div className="search-page">
              <div className="search-topbar">
                <svg className="search-topbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
                  <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                </svg>
                <input
                  className="search-topbar-input"
                  type="text"
                  placeholder="Artist or song name…"
                  value={values.search_term || ''}
                  onChange={e => setValues({ ...values, search_term: e.target.value })}
                  onKeyDown={e => { if (e.key === 'Enter' && !running) handleRun() }}
                  autoFocus
                />
                <div className="search-topbar-dir-group">
                  <input
                    className="search-topbar-dir"
                    type="text"
                    placeholder="Music directory (optional)…"
                    value={values.music_dir || ''}
                    onChange={e => setValues({ ...values, music_dir: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter' && !running) handleRun() }}
                  />
                  <button className="search-topbar-browse" onClick={handleBrowseMusicDir} title="Browse for folder">📁</button>
                </div>
                {running
                  ? <button className="btn btn-stop" onClick={handleStop}>■ Stop</button>
                  : <button className="btn btn-run" onClick={handleRun}>▶ Run</button>
                }
              </div>

              <div className="search-page-body">
                {selectedTrack && (
                  <TrackInfoPanel
                    track={selectedTrack}
                    onClose={() => setSelectedTrack(null)}
                    onFindSimilar={handleFindSimilar}
                  />
                )}
                <div className={`search-workspace${searchHarmonicTrack ? ' has-drawer' : ''}`}>
                  <div className="search-main">
                    <SearchResults
                      results={searchResults}
                      running={running}
                      onTrackSelect={setSelectedTrack}
                      onFindSimilar={handleFindSimilar}
                      onPlay={track => handlePlay(track, searchResults)}
                      recentSearches={recentSearches}
                      onRecentSearch={handleRecentSearch}
                      onClearRecent={handleClearRecent}
                    />
                  </div>
                  {searchHarmonicTrack && (
                    <HarmonicDrawer
                      track={searchHarmonicTrack}
                      cacheFile={harmonicValues.cache || 'library_analysis.json'}
                      onClose={() => setSearchHarmonicTrack(null)}
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* ── All other pages: two-column layout ── */
            <>
              <div className="left-column">
                <CommandForm
                  command={active}
                  values={values}
                  onChange={setValues}
                  mode={mode}
                  onModeChange={setMode}
                  onRun={handleRun}
                  onStop={handleStop}
                  onClear={handleClear}
                  running={running}
                />
                {selectedTrack && (
                  <TrackInfoPanel
                    track={selectedTrack}
                    onClose={() => setSelectedTrack(null)}
                    onFindSimilar={handleFindSimilar}
                  />
                )}
              </div>

              <div className="right-column">
                <div style={{
                  display: isHarmonicFind ? 'flex' : 'none',
                  flex: 1,
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}>
                  <HarmonicFinder
                    cacheFile={harmonicValues.cache || 'library_analysis.json'}
                    seed={harmonicSeed}
                    onSeedConsumed={() => setHarmonicSeed(null)}
                  />
                </div>
                {!isHarmonicFind && (
                  active.id === 'tracklists'
                    ? <TracklistResults
                        results={tracklistResults}
                        running={running}
                        recentSearches={recentTracklistSearches}
                        onRecentSearch={handleRecentTracklist}
                        onClearRecent={handleClearRecentTracklists}
                      />
                    : <OutputConsole lines={lines} running={running} />
                )}
              </div>
            </>
          )}
        </div>
      </div>
      </div>{/* end app-body */}

      <AudioPlayer
        track={playerTrack}
        queue={playerQueue}
        queueIndex={playerIndex}
        onTrackChange={handleTrackChange}
      />
    </div>
  )
}
