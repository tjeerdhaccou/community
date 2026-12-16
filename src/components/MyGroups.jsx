import { useWorkgroups } from '../hooks/useWorkgroups'
import { wgIcon, TYPE_LABELS } from '../views/Beheer/Groepen'

/** Dashboard block: the groups you are in; a row opens the page of the group. */
export default function MyGroups({ onOpen }) {
  const { myWorkgroups, workgroupIdsByProfile } = useWorkgroups()
  if (!myWorkgroups.length) return null
  const count = id => Object.values(workgroupIdsByProfile).filter(ids => ids.has(id)).length

  return (
    <section className="dash-list__sec">
      <h2 className="dash-list__head dash-list__head--plain">Mijn groepen</h2>
      {myWorkgroups.map(g => {
        const n = count(g.id)
        return (
          <button key={g.id} type="button" className="feed-event dash-list__row" onClick={() => onOpen(g.id)}>
            <span className="dash-list__tile" style={{ '--tile-c': 'var(--accent-green)' }}><i className={wgIcon(g.icon)} aria-hidden="true" /></span>
            <span className="feed-event__body">
              <strong>{g.name}</strong>
              <span>{TYPE_LABELS[g.type] || g.type} · {n} {n === 1 ? 'lid' : 'leden'}</span>
            </span>
            <i className="fa-solid fa-chevron-right feed-event__chev" aria-hidden="true" />
          </button>
        )
      })}
    </section>
  )
}
