import { useState } from 'react'

function Avatar({ profile, className }) {
  const name = profile?.full_name || ''
  if (profile?.avatar_url) return <img src={profile.avatar_url} alt="" className={className} />
  return <span className={`${className} ${className}--placeholder`} aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
}

/**
 * The poll in a post: options with their share, the faces of who chose what
 * (once you have voted yourself), and the list of voters behind the total.
 */
export default function Poll({ post, onVote }) {
  const [showVoters, setShowVoters] = useState(false)
  const total = post.totalVotes
  const canSee = post.hasVoted && total > 0

  return (
    <div className="feed-poll" onClick={e => e.stopPropagation()}>
      {post.pollOptions.map(opt => {
        const pct = total > 0 ? Math.round((opt.vote_count / total) * 100) : 0
        const voters = opt.voters || []
        return (
          <button
            key={opt.id}
            className={`feed-poll__option ${opt.my_vote ? 'feed-poll__option--voted' : ''}`}
            onClick={() => onVote?.(opt.id)}
          >
            <span className="feed-poll__bar" style={{ width: `${pct}%` }} />
            <span className="feed-poll__text">{opt.text}</span>
            {post.hasVoted && (
              <span className="feed-poll__right">
                {voters.length > 0 && (
                  <span className="feed-poll__faces">
                    {voters.slice(0, 3).map(v => <Avatar key={v.id} profile={v} className="feed-poll__face" />)}
                    {voters.length > 3 && <span className="feed-poll__face feed-poll__face--more">+{voters.length - 3}</span>}
                  </span>
                )}
                <span className="feed-poll__pct">{pct}%</span>
              </span>
            )}
          </button>
        )
      })}
      {canSee ? (
        <button type="button" className="feed-poll__total feed-poll__total--link" onClick={() => setShowVoters(true)}>
          {total} {total === 1 ? 'stem' : 'stemmen'} <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      ) : (
        <span className="feed-poll__total">{total} {total === 1 ? 'stem' : 'stemmen'}</span>
      )}

      {showVoters && (
        <div className="modal-overlay" onClick={() => setShowVoters(false)}>
          <div className="modal-card modal-card--confirm poll-voters" role="dialog" aria-label="Stemmen" onClick={e => e.stopPropagation()}>
            <div className="poll-voters__head">
              <h3>Stemmen</h3>
              <button type="button" className="poll-voters__close" onClick={() => setShowVoters(false)} aria-label="Sluiten">
                <i className="fa-solid fa-xmark" />
              </button>
            </div>
            <div className="poll-voters__body">
              {post.pollOptions.map(opt => (
                <section key={opt.id}>
                  <h4>{opt.text}<span>{opt.vote_count}</span></h4>
                  {(opt.voters || []).map(v => (
                    <div key={v.id} className="poll-voters__row">
                      <Avatar profile={v} className="feed-poll__face" />
                      <span>{v.full_name || 'Onbekend'}</span>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
