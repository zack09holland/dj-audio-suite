import { useRef, useEffect } from 'react'

// Strip ANSI escape codes from a string
function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*[mGKH]/g, '')
}

// Classify a cleaned log line into a CSS class
function classifyLine(line) {
  if (!line || line.trim() === '') return 'log-empty'
  const l = line.trim()
  if (l.startsWith('$') || l.startsWith('> ') && l.length > 2) return 'log-cmd'
  const lower = l.toLowerCase()
  if (lower.includes('error') || lower.startsWith('[error]')) return 'log-error'
  if (lower.includes('warning') || lower.startsWith('[warning]') || lower.startsWith('[warn]'))
    return 'log-warning'
  if (lower.startsWith('[info]') || lower.startsWith('info:')) return 'log-info'
  if (lower.startsWith('[debug]') || lower.startsWith('debug:')) return 'log-debug'
  return 'log-default'
}

export default function OutputConsole({ lines, running }) {
  const bodyRef = useRef(null)

  // Auto-scroll to bottom on new lines
  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [lines])

  const isEmpty = lines.length === 0

  return (
    <div className="console">
      {/* macOS-style header */}
      <div className="console-header">
        <div className="console-dots">
          <span className="console-dot red" />
          <span className="console-dot yellow" />
          <span className="console-dot green" />
        </div>
        <span className="console-title">— output —</span>
      </div>

      <div className="console-body" ref={bodyRef}>
        {isEmpty ? (
          <div className="console-empty">
            <span className="console-empty-icon">⌨</span>
            <span>Output will appear here...</span>
          </div>
        ) : (
          lines.map((line, i) => {
            const clean = stripAnsi(line)
            const cls = classifyLine(clean)
            const isLast = i === lines.length - 1
            return (
              <span
                key={i}
                className={`log-line ${cls}${isLast && running ? ' log-cursor' : ''}`}
              >
                {clean || '\u00A0'}
                {'\n'}
              </span>
            )
          })
        )}
      </div>
    </div>
  )
}
