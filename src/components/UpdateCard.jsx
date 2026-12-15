import { useState, useRef, useEffect } from 'react'
import { useProject } from '../contexts/ProjectContext'
import { canDo } from '../lib/permissions'
import { UPDATE_TAG_COLORS, timeAgo, REACTIONS, REACTION_MAP } from '../lib/constants'

export default function UpdateCard({ update, onEdit, onTogglePin, onReaction, onClick, featured = false }) {
  const { role } = useProject()
  const [showReactions, setShowReactions] = useState(false)
  const tagStyle = UPDATE_TAG_COLORS[update.tag] || { bg: 'var(--bg-hover)', color: 'var(--text-secondary)' }
  const canManage = canDo(role, 'publish_update')
  const [showMenu, setShowMenu] = useState(false)
  const menuRef = useRef(null)

  // Same menu behaviour as PostCard: a click outside closes it.
  useEffect(() => {
    if (!showMenu) return
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [showMenu])

  return (
    <article className={`update-card${featured ? ' update-card--featured' : ''}`} onClick={onClick} style={{ cursor: 'pointer' }}>
      {update.image_url && (
        <div className="update-card__image">
          <img src={update.image_url} alt={update.title || ''} />
        </div>
      )}
      <div className="update-card__body">
        {update.is_pinned && (
          <div className="feed-card__pinned">
            <i className="fa-solid fa-thumbtack" /> Vastgepind
          </div>
        )}
        <div className="update-card__meta">
          {update.tag && (
            <span className="feed-card__tag" style={{ background: tagStyle.bg, color: tagStyle.color }}>
              {update.tag}
            </span>
          )}
          <span className="update-card__visibility">
            <i className={`fa-solid ${update.is_public ? 'fa-eye' : 'fa-lock'}`} />
            {update.is_public ? 'Openbaar' : 'Alleen leden'}
          </span>

          {/* Card menu, same pattern as PostCard */}
          {canManage && (onTogglePin || onEdit) && (
            <div className="feed-card__menu-wrap" ref={menuRef} onClick={e => e.stopPropagation()}>
              <button className="feed-card__menu-btn" onClick={() => setShowMenu(!showMenu)} aria-label="Menu">
                <i className="fa-solid fa-ellipsis" />
              </button>
              {showMenu && (
                <div className="feed-card__menu">
                  {onEdit && (
                    <button onClick={() => { onEdit(update); setShowMenu(false) }}>
                      <i className="fa-solid fa-pen" /> Bewerken
                    </button>
                  )}
                  {onTogglePin && (
                    <button onClick={() => { onTogglePin(update); setShowMenu(false) }}>
                      <i className="fa-solid fa-thumbtack" /> {update.is_pinned ? 'Losmaken' : 'Vastpinnen'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <h3 className="update-card__title">{update.title}</h3>
        <p className="update-card__text">{update.body}</p>

        <div className="update-card__footer">
          <div className="update-card__author">
            {update.author?.avatar_url ? (
              <img src={update.author.avatar_url} alt={update.author.full_name || ''} className="update-card__avatar" />
            ) : (
              <div className="update-card__avatar update-card__avatar--placeholder">
                {(update.author?.full_name || 'U')[0]}
              </div>
            )}
            <span>{update.author?.full_name || 'Onbekend'}</span>
          </div>
          <div className="update-card__date">{timeAgo(update.created_at)}</div>
        </div>

        {/* Reactions + comments bar */}
        <div className="update-card__actions" onClick={e => e.stopPropagation()}>
          <div className="update-card__actions-left">
            {/* Comment count */}
            <span className="feed-card__action-btn" onClick={onClick}>
              <i className={`${update.comment_count > 0 ? 'fa-solid' : 'fa-regular'} fa-comment`} />
              {update.comment_count > 0 && <span>{update.comment_count}</span>}
            </span>
            {/* Attachment count */}
            {update.attachment_count > 0 && (
              <span className="feed-card__action-btn" onClick={onClick} title={`${update.attachment_count} bijlage${update.attachment_count !== 1 ? 'n' : ''}`}>
                <i className="fa-solid fa-paperclip" />
                <span>{update.attachment_count}</span>
              </span>
            )}
          </div>

          <div className="update-card__actions-right">
            {/* Reaction summary */}
            {update.totalReactions > 0 && (
              <div className="feed-card__reaction-summary">
                {Object.entries(update.reactions || {}).filter(([, c]) => c > 0).map(([emoji]) => {
                  const r = REACTION_MAP[emoji]
                  return r ? <i key={emoji} className={`${r.icon} feed-card__reaction-icon`} style={{ color: r.color }} /> : null
                })}
                <span className="feed-card__reaction-count">{update.totalReactions}</span>
              </div>
            )}

            {/* Reaction picker */}
            <div className="feed-reaction-picker-wrap">
              <button
                className="feed-card__action-btn"
                onClick={() => setShowReactions(!showReactions)}
                title="Reageer"
              >
                <i className="fa-regular fa-face-smile" />
              </button>
              {showReactions && (
                <div className="feed-reaction-picker">
                  {REACTIONS.map(r => (
                    <button
                      key={r.key}
                      className={`feed-reaction-picker__btn ${update.myReactions?.has(r.key) ? 'feed-reaction-picker__btn--active' : ''}`}
                      onClick={() => { onReaction?.(update.id, r.key); setShowReactions(false) }}
                      title={r.label}
                    >
                      <i className={r.icon} style={{ color: r.color }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  )
}
