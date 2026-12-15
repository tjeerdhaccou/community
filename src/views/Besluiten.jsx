import { useMemo, useState } from 'react'
import PageSearch from '../components/PageSearch'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { useProposals } from '../hooks/useProposals'
import { useWorkgroups } from '../hooks/useWorkgroups'
import { canDo } from '../lib/permissions'
import { promptDemoSignup } from '../lib/demo'
import {
  FORM_LABEL, STATUS_LABEL, STATUS_TAG, formatDate, submitGroupsFor, timeLeft,
} from '../lib/decisions'
import ProposalModal from '../components/ProposalModal'
import Skeleton from '../components/Skeleton'

const FILTER_LABEL = { consent: 'Consent', vote: 'Stemming', meeting: 'Vergadering' }

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'lijst', label: 'Besluitenlijst' },
  { key: 'commissie', label: 'Commissie' },
]

/**
 * Besluiten — voor leden: wat loopt er en wat wacht op mij, plus de
 * besluitenlijst. Voor commissie- en bestuursleden: concepten en het
 * inbrengen van nieuwe voorstellen.
 */
export default function Besluiten() {
  const { basePath, role, readOnly } = useProject()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { proposals, pendingIds, eligibleIds, log, rules, loading, refresh } = useProposals()
  const { allWorkgroups, myWorkgroupIds } = useWorkgroups()
  const [modal, setModal] = useState(null) // null | 'new'
  const [query, setQuery] = useState('')
  const [formFilter, setFormFilter] = useState('alles')

  const isModerator = canDo(role, 'moderate_board')
  const submitGroups = useMemo(
    () => submitGroupsFor(allWorkgroups, myWorkgroupIds, isModerator),
    [allWorkgroups, myWorkgroupIds, isModerator],
  )
  const canSubmit = submitGroups.length > 0
  const tabs = TABS.filter(t => t.key !== 'commissie' || canSubmit)
  const tab = tabs.some(t => t.key === searchParams.get('tab')) ? searchParams.get('tab') : 'open'
  const setTab = (key) => setSearchParams(key === 'open' ? {} : { tab: key }, { replace: true })

  const running = proposals.filter(p => p.status === 'published')
  const waiting = running.filter(p => pendingIds.has(p.id))
  const otherRunning = running.filter(p => !pendingIds.has(p.id))
  const myGroupIds = new Set(submitGroups.map(g => g.id))
  const drafts = proposals.filter(p => p.status === 'draft')
  const myRunning = running.filter(p => myGroupIds.has(p.workgroup_id))

  const logForms = useMemo(() => [...new Set(log.map(i => i.form).filter(Boolean))], [log])
  const activeForm = logForms.length > 1 && logForms.includes(formFilter) ? formFilter : 'alles'
  const filteredLog = useMemo(() => {
    const q = query.trim().toLowerCase()
    return log.filter(i =>
      (activeForm === 'alles' || i.form === activeForm)
      && (!q || `${i.title} ${i.summary_line || ''} ${i.workgroup_name || ''}`.toLowerCase().includes(q)))
  }, [log, query, activeForm])

  const open = (id) => navigate(`${basePath}/besluiten/${id}`)

  if (loading) return <Skeleton.Page rows={4} />

  return (
    <div className="view-besluiten">
      <div className="view-header">
        <div className="view-header__row">
          <h1>Besluiten</h1>
          <div className="view-header__tools">
            <PageSearch />
            {canSubmit && (
              <button className="btn-primary" onClick={() => (readOnly ? promptDemoSignup() : setModal('new'))}>
                <i className="fa-solid fa-plus" /> Nieuw voorstel
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="seg-tabs besluiten-tabs">
        {tabs.map(t => (
          <button key={t.key} className={`seg-tab ${tab === t.key ? 'seg-tab--active' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}
            {t.key === 'open' && waiting.length > 0 && <span className="seg-tab__count">{waiting.length}</span>}
            {t.key === 'commissie' && drafts.length > 0 && <span className="seg-tab__count">{drafts.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'open' && (
        running.length === 0 ? (
          <div className="empty-inline">
            <i className="fa-solid fa-check-to-slot" />
            <p>Geen lopende voorstellen</p>
            {log.length > 0 && <button className="btn-secondary" onClick={() => setTab('lijst')}>Bekijk de besluitenlijst</button>}
          </div>
        ) : (
          <div className="besluiten-feed">
            {waiting.length > 0 && (
              <section>
                <h3 className="besluiten-feed__label">Wacht op jouw reactie</h3>
                {waiting.map(p => <ProposalCard key={p.id} p={p} mine="pending" onClick={() => open(p.id)} />)}
              </section>
            )}
            {otherRunning.length > 0 && (
              <section>
                {waiting.length > 0 && <h3 className="besluiten-feed__label">Ook lopend</h3>}
                {otherRunning.map(p => <ProposalCard key={p.id} p={p} mine={eligibleIds.has(p.id) ? 'done' : readOnly ? null : 'none'} onClick={() => open(p.id)} />)}
              </section>
            )}
          </div>
        )
      )}

      {tab === 'lijst' && (
        <div className="besluiten-log">
          {log.length > 0 && (
            <div className="besluiten-log__filters">
              <div className="besluiten-search">
                <i className="fa-solid fa-magnifying-glass" />
                <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Zoek in besluiten" aria-label="Zoek in besluiten" />
              </div>
              {/* Only the kinds that occur, and only when there is a choice. */}
              {logForms.length > 1 && (
                <div className="tag-filter">
                  {[['alles', 'Alles'], ...logForms.map(f => [f, FILTER_LABEL[f] || FORM_LABEL[f] || f])].map(([k, l]) => (
                    <button key={k} className={`tag-filter__pill ${activeForm === k ? 'tag-filter__pill--active' : ''}`} onClick={() => setFormFilter(k)}>{l}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {filteredLog.length === 0 ? (
            <div className="empty-inline">
              <i className="fa-solid fa-book" />
              <p>{log.length === 0 ? 'Nog geen besluiten' : 'Geen besluiten gevonden'}</p>
            </div>
          ) : (
            <ul className="besluiten-log__list">
              {filteredLog.map(i => {
                const isProposal = i.source === 'proposal'
                const form = FORM_LABEL[i.form] || i.form
                // A meeting decision repeats its form in the summary line.
                const summary = (i.summary_line || '').replace(/^Vergaderbesluit:\s*/i, '') || (isProposal ? STATUS_LABEL[i.status] : '')
                const meta = [formatDate(i.decided_at), form, i.workgroup_name, i.version > 1 ? `versie ${i.version}` : null].filter(Boolean)
                return (
                  <li key={`${i.source}-${i.id}`}>
                    <button className="besluiten-log__row" disabled={!isProposal} onClick={() => isProposal && open(i.id)}>
                      <span className="besluiten-log__main">
                        <span className="besluiten-log__title">{i.title}</span>
                        {summary && <span className="besluiten-log__summary">{summary}</span>}
                        <span className="besluiten-muted">{meta.join(' · ')}</span>
                      </span>
                      {isProposal && <i className="fa-solid fa-chevron-right besluiten-log__chevron" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {tab === 'commissie' && canSubmit && (
        <div className="besluiten-feed">
          {drafts.length === 0 && myRunning.length === 0 && (
            <div className="empty-inline">
              <i className="fa-solid fa-pen-to-square" />
              <p>Geen concepten of lopende voorstellen</p>
            </div>
          )}
          {drafts.length > 0 && (
            <section>
              <h3 className="besluiten-feed__label">Concepten</h3>
              {drafts.map(p => <ProposalCard key={p.id} p={p} onClick={() => open(p.id)} />)}
            </section>
          )}
          {myRunning.length > 0 && (
            <section>
              <h3 className="besluiten-feed__label">Lopend namens jouw groep</h3>
              {myRunning.map(p => <ProposalCard key={p.id} p={p} onClick={() => open(p.id)} />)}
            </section>
          )}
        </div>
      )}

      {modal === 'new' && (
        <ProposalModal
          groups={submitGroups}
          rules={rules}
          onClose={() => setModal(null)}
          onSaved={(id) => { setModal(null); refresh(); open(id) }}
        />
      )}
    </div>
  )
}

export function StatusTag({ status }) {
  const s = STATUS_TAG[status] || STATUS_TAG.closed
  // The same tag as on a post on the board: one look for every label in the app.
  return <span className="feed-card__tag" style={{ background: s.bg, color: s.color }}>{STATUS_LABEL[status] || status}</span>
}

function ProposalCard({ p, mine, onClick }) {
  const total = p.electorate_size || 0
  const pct = total > 0 ? Math.min(100, Math.round((p.response_count / total) * 100)) : 0
  const running = p.status === 'published'
  const kind = [FORM_LABEL[p.form], p.is_heavy ? 'zwaar besluit' : null, p.version > 1 ? `versie ${p.version}` : null].filter(Boolean).join(' · ')
  return (
    <button className="proposal-card" onClick={onClick}>
      <div className="proposal-card__top">
        {/* Everything in Open is running: only another status gets a tag. */}
        {!running && <StatusTag status={p.status} />}
        <span className="besluiten-muted">{kind}</span>
        {running && <span className="proposal-card__time">{timeLeft(p.deadline)}</span>}
      </div>
      <h3 className="proposal-card__title">{p.title}</h3>
      {p.summary && <p className="proposal-card__summary">{p.summary}</p>}
      <div className="proposal-card__bottom">
        {running && (
          <span className="proposal-card__progress" title={`${p.response_count} van ${total} reageerden`}>
            <span className="proposal-progress"><span style={{ width: `${pct}%` }} /></span>
            <span className="besluiten-muted">{p.response_count}/{total}</span>
          </span>
        )}
        {p.workgroup?.name && <span className="besluiten-muted">{p.workgroup.name}</span>}
        {mine === 'pending' && <span className="proposal-card__mine proposal-card__mine--todo">Reageren <i className="fa-solid fa-arrow-right" /></span>}
        {mine === 'done' && <span className="proposal-card__mine proposal-card__mine--done"><i className="fa-solid fa-check" /> Gereageerd</span>}
      </div>
    </button>
  )
}
