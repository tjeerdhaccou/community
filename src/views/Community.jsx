import { useState, useEffect } from 'react'
import PageSearch from '../components/PageSearch'
import { useSearchParams } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { usePosts } from '../hooks/usePosts'
import { useUpdates } from '../hooks/useUpdates'
import { useWorkgroups } from '../hooks/useWorkgroups'
import { useEvents } from '../hooks/useEvents'
import { markSeen } from '../hooks/useUnreadIndicators'
import { canDo } from '../lib/permissions'
import { promptDemoSignup } from '../lib/demo'
import PostCard from '../components/PostCard'
import PostModal from '../components/PostModal'
import PostDetail from '../components/PostDetail'
import UpdateCard from '../components/UpdateCard'
import DateBlock from '../components/DateBlock'
import UpdateModal from '../components/UpdateModal'
import UpdateDetail from '../components/UpdateDetail'
import EventModal from '../components/EventModal'
import EventDetail from '../components/EventDetail'
import { useToast } from '../components/Toast'
import ConfirmModal from '../components/ConfirmModal'

import { POST_TAGS } from '../lib/constants'
import CollapsibleTagFilter from '../components/CollapsibleTagFilter'
// Filter for messages from the project team (the `updates` table).
const TEAM = 'Update'

export default function Community() {
  const { project, role, readOnly, featureEnabled } = useProject()
  const { profile } = useAuth()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  // One page for everything that is posted: messages from members (posts) and
  // from the project team (updates, filter "Update"), plus a card for a
  // new event. The two keep their own tables, rights and windows; this page only
  // shows them in one list. Either module can be off, and an advisor sees team
  // messages only.
  const boardOn = featureEnabled('board') && canDo(role, 'read_board') && role !== 'professional'
  const teamOn = featureEnabled('updates')
  const canPost = boardOn && canDo(role, 'post_on_board') && !readOnly
  const canPublish = teamOn && canDo(role, 'publish_update') && !readOnly
  const teamApi = useUpdates()
  const { events: allEvents, upcoming: upcomingEvents, rsvp, updateEvent, deleteEvent } = useEvents()
  const [editingEvent, setEditingEvent] = useState(null)
  // Events open in place, like on the dashboard, instead of loading the Events page first.
  const [openEventId, setOpenEventId] = useState(null)
  const openEvent = openEventId ? allEvents.find(e => e.id === openEventId) : null
  const { posts, loading, createPost, toggleLike, toggleReaction, toggleFollow, votePoll, deletePost, updatePost, togglePin } = usePosts()
  // In de demo zijn schrijfacties read-only: toon in plaats daarvan de prompt.
  const guard = (fn) => readOnly ? () => promptDemoSignup() : fn
  const { myWorkgroups } = useWorkgroups()
  const [activeTag, setActiveTag] = useState(() => {
    const f = searchParams.get('filter')
    if (f === 'team' && teamOn) return TEAM
    if (f?.startsWith('wg:') && boardOn) return f
    return 'Alles'
  })
  const [modalOpen, setModalOpen] = useState(false)
  const [composeAs, setComposeAs] = useState('post') // 'post' | 'team'
  const [editingUpdate, setEditingUpdate] = useState(null)
  const [selectedUpdateId, setSelectedUpdateId] = useState(null)
  const [confirmDeleteUpdate, setConfirmDeleteUpdate] = useState(null)
  const [editPost, setEditPost] = useState(null) // post object for editing
  const [selectedPostId, setSelectedPostId] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null) // postId to delete
  const selectedPost = posts.find(p => p.id === selectedPostId) || null
  const isModerator = canDo(role, 'moderate_board')

  const boardPosts = boardOn ? posts : []
  // An advisor only sees team messages that are public.
  const teamPosts = !teamOn ? [] : role === 'professional' ? teamApi.updates.filter(u => u.is_public) : teamApi.updates
  const eventCards = featureEnabled('events')
    ? upcomingEvents.filter(e => !e.visibility || e.visibility === 'public' || canDo(role, 'view_events'))
    : []
  const selectedUpdate = teamPosts.find(u => u.id === selectedUpdateId) || null

  const items = (activeTag === 'Alles'
    ? [
        ...boardPosts.map(p => ({ kind: 'post', key: `p${p.id}`, at: p.created_at, pinned: !!p.is_pinned, post: p })),
        ...teamPosts.map(u => ({ kind: 'team', key: `u${u.id}`, at: u.created_at, pinned: !!u.is_pinned, update: u })),
        ...eventCards.map(e => ({ kind: 'event', key: `e${e.id}`, at: e.created_at || e.date, pinned: false, event: e })),
      ]
    : activeTag === TEAM
      ? teamPosts.map(u => ({ kind: 'team', key: `u${u.id}`, at: u.created_at, pinned: !!u.is_pinned, update: u }))
      : (activeTag.startsWith('wg:')
          ? boardPosts.filter(p => p.workgroup_id === activeTag.slice(3))
          : boardPosts.filter(p => p.tag === activeTag)
        ).map(p => ({ kind: 'post', key: `p${p.id}`, at: p.created_at, pinned: !!p.is_pinned, post: p }))
  ).sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : (b.at || '').localeCompare(a.at || '')))
  const listLoading = (boardOn && loading) || (teamOn && teamApi.loading)
  // Only filters that have something behind them. The active filter stays visible,
  // so a filter that just emptied (last post deleted) can still be seen and left.
  const keep = (key, has) => has || activeTag === key
  const filterTags = [
    'Alles',
    ...(teamOn && keep(TEAM, teamPosts.length > 0) ? [TEAM] : []),
    ...(boardOn ? POST_TAGS.filter(t => keep(t, boardPosts.some(p => p.tag === t))) : []),
  ]
  const filterGroups = boardOn ? myWorkgroups.filter(wg => keep(`wg:${wg.id}`, boardPosts.some(p => p.workgroup_id === wg.id))) : []

  const isGroupFilter = activeTag.startsWith('wg:')
  const activeFilterLabel = isGroupFilter
    ? (myWorkgroups.find(wg => `wg:${wg.id}` === activeTag)?.name ?? 'deze groep')
    : activeTag

  // Markeer 'Prikbord' als gezien wanneer de gebruiker hier is en zodra er
  // een nieuwe post bij komt terwijl die hier is — voorkomt dat een dot in
  // de sidebar verschijnt voor je eigen net-geposte bericht.
  useEffect(() => {
    if (!project?.id) return
    if (boardOn) markSeen(project.id, 'board')
    if (teamOn) markSeen(project.id, 'updates')
  }, [project?.id, posts.length, teamApi.updates.length, boardOn, teamOn])

  // Deep link: ?item=<id> (search, notifications, the old /updates address) opens a team message.
  useEffect(() => {
    const itemId = searchParams.get('item')
    if (!itemId || teamApi.loading) return
    if (teamApi.updates.some(u => u.id === itemId)) setSelectedUpdateId(itemId)
    searchParams.delete('item')
    setSearchParams(searchParams, { replace: true })
  }, [searchParams, teamApi.loading, teamApi.updates, setSearchParams])

  // Deep link: ?post=<id> (search) opens a board post; ?filter=wg:<id> picks a group.
  useEffect(() => {
    const postId = searchParams.get('post')
    const f = searchParams.get('filter')
    if (f?.startsWith('wg:') && boardOn) setActiveTag(f)
    if (!postId || loading) return
    if (posts.some(p => p.id === postId)) setSelectedPostId(postId)
    searchParams.delete('post')
    setSearchParams(searchParams, { replace: true })
  }, [searchParams, loading, posts, boardOn, setSearchParams])

  // Populair: top 3 op interacties. Eerst deze week; is het zo lang stil
  // geweest, dan de afgelopen maand en anders alles. Zo staat de zijkolom er
  // altijd en blijven de berichten op een prettige breedte.
  const engagement = p => p.totalReactions + p.comment_count + p.like_count
  const DAY = 24 * 60 * 60 * 1000
  const candidates = boardPosts.filter(p => !p.is_pinned)
  const since = days => candidates.filter(p => Date.now() - new Date(p.created_at).getTime() < days * DAY)
  const [trendingTitle, trendingPool] =
    since(7).length > 0 ? ['Populair deze week', since(7)]
    : since(30).length > 0 ? ['Populair deze maand', since(30)]
    : ['Populaire berichten', candidates]
  const trending = [...trendingPool].sort((a, b) => engagement(b) - engagement(a)).slice(0, 3)

  function handleDelete(postId) {
    setConfirmDelete(postId)
  }

  async function confirmDeletePost() {
    if (!confirmDelete) return
    await deletePost(confirmDelete)
    setConfirmDelete(null)
    if (selectedPostId === confirmDelete) setSelectedPostId(null)
  }

  function handleEdit(post) {
    setEditPost(post)
    setModalOpen(true)
  }

  async function handleSave(data) {
    if (editPost) {
      await updatePost(editPost.id, {
        text: data.text,
        tag: data.tag,
        audience: data.audience,
        workgroup_id: data.audience === 'workgroup' ? data.workgroup_id : null,
        image_url: data.image_url,
      })
    } else {
      await createPost(data)
    }
  }

  function closeModal() {
    setModalOpen(false)
    setEditPost(null)
    setEditingUpdate(null)
  }

  function openComposer() {
    setEditPost(null)
    setEditingUpdate(null)
    setComposeAs(canPost ? 'post' : 'team')
    setModalOpen(true)
  }

  function handleEditUpdate(update) {
    setSelectedUpdateId(null)
    setEditingUpdate(update)
    setComposeAs('team')
    setModalOpen(true)
  }

  async function handleSaveUpdate(data) {
    return data.id ? await teamApi.editUpdate(data.id, data) : await teamApi.createUpdate(data)
  }

  async function handleTogglePinUpdate(update) {
    try {
      await teamApi.togglePin(update.id, !!update.is_pinned)
      toast.success(update.is_pinned ? 'Bericht losgemaakt' : 'Bericht vastgezet')
    } catch (err) {
      toast.error(err.message || 'Vastzetten mislukt')
    }
  }

  // An admin removes any team message, others only their own.
  const canDeleteUpdate = (update) => !!update && (role === 'admin' || update.author_id === profile?.id)

  async function doDeleteUpdate() {
    if (!confirmDeleteUpdate) return
    try {
      await teamApi.deleteUpdate(confirmDeleteUpdate.id)
      if (selectedUpdateId === confirmDeleteUpdate.id) setSelectedUpdateId(null)
      toast.success('Bericht verwijderd')
    } catch (err) {
      toast.error(err.message || 'Verwijderen mislukt')
    } finally {
      setConfirmDeleteUpdate(null)
    }
  }

  // Who may post both ways chooses in the window itself.
  const composeSwitch = canPost && canPublish && !editPost && !editingUpdate ? (
    <div className="compose-switch" role="tablist" aria-label="Hoe plaats je dit bericht">
      {[['post', 'Aan de groep'], ['team', 'Als projectteam']].map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={composeAs === key}
          className={`compose-switch__btn ${composeAs === key ? 'compose-switch__btn--on' : ''}`}
          onClick={() => setComposeAs(key)}>
          {label}
        </button>
      ))}
    </div>
  ) : null

  return (
    <div className="view-community">
      <div className="view-header">
        <div className="view-header__row">
          <h1>{boardOn ? 'Prikbord' : 'Projectnieuws'}</h1>
          <div className="view-header__tools">
            <PageSearch />
            {(canPost || canPublish) && (
              <button className="btn-primary" onClick={openComposer}>
                <i className="fa-solid fa-plus" /> Nieuw bericht
              </button>
            )}
          </div>
        </div>
      </div>

      {(filterTags.length > 1 || filterGroups.length > 0) && (
        <CollapsibleTagFilter>
          {filterTags.map(tag => (
            <button
              key={tag}
              className={`tag-filter__pill ${activeTag === tag ? 'tag-filter__pill--active' : ''}`}
              onClick={() => setActiveTag(tag)}
            >
              {tag}
            </button>
          ))}
          {filterGroups.length > 0 && (
            <>
              <span className="tag-filter__divider" aria-hidden="true" />
              {filterGroups.map(wg => (
                <button
                  key={wg.id}
                  className={`tag-filter__pill ${activeTag === `wg:${wg.id}` ? 'tag-filter__pill--active' : ''}`}
                  onClick={() => setActiveTag(`wg:${wg.id}`)}
                >
                  <i className="fa-solid fa-users" style={{ marginRight: '5px', fontSize: 'var(--fs-12)' }} /> {wg.name}
                </button>
              ))}
            </>
          )}
        </CollapsibleTagFilter>
      )}

      <div className="feed-layout">
        {/* Main feed — single column */}
        <div className="feed-main">
          {listLoading ? (
            <div className="loading-inline"><p>Berichten laden...</p></div>
          ) : items.length === 0 ? (
            <div className="feed-empty">
              <div className="feed-empty__icon">
                <i className="fa-solid fa-thumbtack" />
              </div>
              <h3>
                {activeTag === 'Alles'
                  ? 'Hier staat nog niets'
                  : activeTag === TEAM
                    ? 'Nog geen updates'
                    : isGroupFilter
                      ? `Nog geen berichten in ${activeFilterLabel}`
                      : `Nog geen berichten met tag "${activeFilterLabel}"`
                }
              </h3>
              {canPost && activeTag !== TEAM && <p>Deel een vraag, idee of nieuwtje met de groep.</p>}
              {(canPost || canPublish) && (
                <button className="btn-primary" onClick={openComposer}>
                  <i className="fa-solid fa-pen" /> Eerste bericht plaatsen
                </button>
              )}
            </div>
          ) : (
            <div className="feed-list">
              {items.map(item => item.kind === 'post' ? (
                <PostCard
                  key={item.key}
                  post={item.post}
                  onReaction={guard(toggleReaction)}
                  onFollow={guard(toggleFollow)}
                  onVotePoll={guard(votePoll)}
                  onDelete={handleDelete}
                  onEdit={handleEdit}
                  onPin={togglePin}
                  canModerate={isModerator}
                  currentUserId={profile?.id}
                  onClick={() => setSelectedPostId(item.post.id)}
                />
              ) : item.kind === 'team' ? (
                <div key={item.key} className="feed-team">
                  <UpdateCard
                    update={item.update}
                    onEdit={canPublish ? handleEditUpdate : undefined}
                    onTogglePin={canPublish ? handleTogglePinUpdate : undefined}
                    onReaction={readOnly ? () => promptDemoSignup() : teamApi.toggleReaction}
                    onClick={() => setSelectedUpdateId(item.update.id)}
                  />
                </div>
              ) : (
                <button
                  key={item.key}
                  type="button"
                  className="feed-event"
                  onClick={() => setOpenEventId(item.event.id)}
                >
                  <DateBlock date={item.event.date} />
                  <span className="feed-event__body">
                    <strong>{item.event.title}</strong>
                    <span>
                      Event · {new Date(item.event.date).toLocaleDateString('nl-NL', { weekday: 'short' })} {new Date(item.event.date).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                      {item.event.location ? ` · ${item.event.location.split(',')[0].trim()}` : ''}
                    </span>
                  </span>
                  <i className="fa-solid fa-chevron-right feed-event__chev" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Zijkolom — altijd aanwezig, zodat de berichten niet te breed worden */}
        <aside className="feed-sidebar">
          {trending.length > 0 && (
            <section className="feed-sidebar__section feed-sidebar__section--trending">
              <h3 className="feed-sidebar__title">
                <i className="fa-solid fa-fire" /> {trendingTitle}
              </h3>
              {trending.map((p, i) => (
                <div
                  key={p.id}
                  className="feed-trending-item"
                  onClick={() => setSelectedPostId(p.id)}
                  role="button"
                  tabIndex={0}
                >
                  <span className="feed-trending-item__rank">{i + 1}</span>
                  <div className="feed-trending-item__content">
                    <p className="feed-trending-item__text">{(p.text || '').slice(0, 80)}{(p.text || '').length > 80 ? '...' : ''}</p>
                    <span className="feed-trending-item__meta">
                      {p.author?.full_name} · {engagement(p)} {engagement(p) === 1 ? 'interactie' : 'interacties'}
                    </span>
                  </div>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>

      {modalOpen && composeAs === 'post' && (
        <PostModal
          onSave={handleSave}
          onClose={closeModal}
          editPost={editPost}
          topSlot={composeSwitch}
        />
      )}

      {modalOpen && composeAs === 'team' && (
        <UpdateModal
          update={editingUpdate}
          onSave={handleSaveUpdate}
          onClose={closeModal}
          onDelete={canDeleteUpdate(editingUpdate) ? (u) => { closeModal(); setConfirmDeleteUpdate(u) } : undefined}
          onAddAttachment={teamApi.addAttachment}
          onRemoveAttachment={teamApi.removeAttachment}
          topSlot={composeSwitch}
        />
      )}

      {openEvent && (
        <EventDetail event={openEvent} onClose={() => setOpenEventId(null)} onRsvp={readOnly ? () => promptDemoSignup() : rsvp}
          onEdit={readOnly ? undefined : (ev) => { setOpenEventId(null); setEditingEvent(ev) }}
          onDelete={async (ev) => { await deleteEvent(ev.id); setOpenEventId(null) }} />
      )}
      {editingEvent && (
        <EventModal
          event={editingEvent}
          onSave={async (data) => { await updateEvent(editingEvent.id, data); setEditingEvent(null) }}
          onClose={() => setEditingEvent(null)}
        />
      )}

      {selectedUpdate && (
        <UpdateDetail
          update={selectedUpdate}
          onClose={() => setSelectedUpdateId(null)}
          onEdit={handleEditUpdate}
          onTogglePin={canPublish ? handleTogglePinUpdate : undefined}
          onReaction={readOnly ? () => promptDemoSignup() : teamApi.toggleReaction}
          canEdit={canPublish}
        />
      )}

      {confirmDeleteUpdate && (
        <ConfirmModal
          message={`Weet je zeker dat je het bericht "${confirmDeleteUpdate.title}" wilt verwijderen? Bijlagen en reacties worden ook verwijderd. Dit kan niet ongedaan worden gemaakt.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={doDeleteUpdate}
          onCancel={() => setConfirmDeleteUpdate(null)}
        />
      )}

      {selectedPost && (
        <PostDetail
          post={selectedPost}
          onClose={() => setSelectedPostId(null)}
          onLike={guard(toggleLike)}
          onReaction={guard(toggleReaction)}
          onFollow={guard(toggleFollow)}
          onVotePoll={guard(votePoll)}
          onDelete={handleDelete}
          onEdit={handleEdit}
          onPin={togglePin}
          canModerate={isModerator}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          message="Weet je zeker dat je dit bericht wilt verwijderen?"
          confirmLabel="Verwijderen"
          danger
          onConfirm={confirmDeletePost}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}
