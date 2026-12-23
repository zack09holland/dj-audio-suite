import { useState } from 'react'

const RECENTS_MAX = 5

function recentsKey(name) {
  return `djsuite_recents_${name}`
}

function getRecents(name) {
  try {
    return JSON.parse(localStorage.getItem(recentsKey(name)) || '[]')
  } catch {
    return []
  }
}

export default function CommandForm({
  command,
  values,
  onChange,
  mode,
  onModeChange,
  onRun,
  onStop,
  onClear,
  running,
}) {
  const [browsing, setBrowsing] = useState(null)
  // Bumped whenever a recent is saved so the list re-renders immediately
  const [recentsVersion, setRecentsVersion] = useState(0)

  const fields = command.modeField
    ? command.modes?.find((m) => m.value === mode)?.fields ?? []
    : command.fields ?? []

  const currentModeObj = command.modeField
    ? command.modes?.find((m) => m.value === mode)
    : null
  const isUiMode = currentModeObj?.uiMode ?? false

  function handleChange(name, value) {
    onChange({ ...values, [name]: value })
  }

  function saveRecent(name, value) {
    if (!value || !value.trim()) return
    const existing = getRecents(name).filter((r) => r !== value)
    localStorage.setItem(
      recentsKey(name),
      JSON.stringify([value, ...existing].slice(0, RECENTS_MAX))
    )
    setRecentsVersion((v) => v + 1)
  }

  function handleBlur(name, value) {
    if (value && value.trim()) saveRecent(name, value.trim())
  }

  async function handleBrowse(field) {
    setBrowsing(field.name)
    try {
      const res = await fetch(`/api/browse?kind=${field.browse}`)
      const { path } = await res.json()
      if (!path) return
      const next = field.multi
        ? [(values[field.name] || '').trim(), path].filter(Boolean).join(' ')
        : path
      handleChange(field.name, next)
      saveRecent(field.name, next)
    } catch {
      // user cancelled or API error — silently ignore
    } finally {
      setBrowsing(null)
    }
  }

  function applyRecent(field, recent) {
    const next = field.multi
      ? [(values[field.name] || '').trim(), recent].filter(Boolean).join(' ')
      : recent
    handleChange(field.name, next)
  }

  function renderField(field) {
    const value = values[field.name] ?? ''

    if (field.type === 'toggle') {
      return (
        <div key={field.name} className="field-group">
          <div className="toggle-row">
            <span className="toggle-label-text">{field.label}</span>
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={!!value}
                onChange={(e) => handleChange(field.name, e.target.checked)}
              />
              <span className="toggle-track" />
            </label>
          </div>
        </div>
      )
    }

    if (field.type === 'select') {
      return (
        <div key={field.name} className="field-group">
          <label className="field-label">
            {field.label}
            {field.required && <span className="field-required">*</span>}
          </label>
          <div className="select-wrapper">
            <select
              className="field-select"
              value={value}
              onChange={(e) => handleChange(field.name, e.target.value)}
            >
              {!field.required && <option value="">— select —</option>}
              {field.options.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      )
    }

    // text / number — with optional browse button and always-visible recents
    const recents = field.browse ? getRecents(field.name) : []

    return (
      <div key={field.name} className="field-group">
        <label className="field-label">
          {field.label}
          {field.required && <span className="field-required">*</span>}
        </label>

        <div className="field-input-row">
          <input
            className="field-input"
            type={field.type === 'number' ? 'number' : 'text'}
            value={value}
            placeholder={field.placeholder ?? ''}
            onChange={(e) => handleChange(field.name, e.target.value)}
            onBlur={(e) => handleBlur(field.name, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !running) onRun() }}
          />
          {field.browse && (
            <button
              type="button"
              className={`btn-browse${browsing === field.name ? ' loading' : ''}`}
              onClick={() => handleBrowse(field)}
              disabled={browsing === field.name}
              title={field.browse === 'folder' ? 'Browse for folder' : 'Browse for file'}
            >
              {browsing === field.name ? '…' : field.browse === 'folder' ? '📁' : '📄'}
            </button>
          )}
        </div>

        {recents.length > 0 && (
          <div className="recents-list">
            <span className="recents-list-label">Recent</span>
            {recents.map((r) => (
              <button
                key={r}
                className="recent-item"
                onClick={() => applyRecent(field, r)}
                title={r}
              >
                <span className="recent-icon">🕐</span>
                <span className="recent-path">{r}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="form-panel">
      <div className="form-header">
        <div className="form-header-icon">{command.icon}</div>
        <div className="form-header-text">
          <span className="form-header-name">{command.label}</span>
          <span className="form-header-desc">{command.description}</span>
        </div>
      </div>

      {command.modeField && (
        <div className="mode-tabs">
          {command.modes.map((m) => (
            <button
              key={m.value}
              className={`mode-tab${mode === m.value ? ' active' : ''}`}
              onClick={() => onModeChange(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div className="form-fields">{fields.map(renderField)}</div>

      {!isUiMode && (
        <div className="form-actions">
          {running ? (
            <button className="btn btn-stop" onClick={onStop}>■ Stop</button>
          ) : (
            <button className="btn btn-run" onClick={onRun}>▶ Run</button>
          )}
          <button className="btn btn-clear" onClick={onClear} disabled={running}>
            ✕ Clear
          </button>
        </div>
      )}
    </div>
  )
}
