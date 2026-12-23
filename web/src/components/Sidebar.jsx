import { COMMANDS } from '../commands'

export default function Sidebar({ active, onSelect }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <div className="logo-mark">♫</div>
        <div className="logo-text">
          <span className="logo-title">DJ Suite</span>
          <span className="logo-sub">Audio Tools</span>
        </div>
      </div>
      <ul className="sidebar-nav">
        {COMMANDS.map((cmd) => (
          <li
            key={cmd.id}
            className={`nav-item${active.id === cmd.id ? ' active' : ''}`}
            onClick={() => onSelect(cmd)}
            title={cmd.description}
          >
            <span className="nav-icon">{cmd.icon}</span>
            <span>{cmd.label}</span>
          </li>
        ))}
      </ul>
    </aside>
  )
}
