import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { canDo } from '../lib/permissions'
import ClusterTabs from '../components/ClusterTabs'
import AdviseurTeam from './AdviseurTeam'
import Groepen from './Beheer/Groepen'

/**
 * Organisatie — clustert het adviseursteam en de groepen/commissies onder één
 * nav-item. Tabs verschijnen op basis van rechten: Team voor professional+,
 * Groepen voor moderators+ (manage_workgroups). Tab is deelbaar via
 * ?tab=team|groepen.
 */
export default function Organisatie() {
  const { role, featureEnabled } = useProject()
  const showTeam = canDo(role, 'view_team') && featureEnabled('team')
  const showGroepen = canDo(role, 'manage_workgroups')

  const tabs = [
    ...(showTeam ? [{ key: 'team', label: 'Adviseursteam', icon: 'fa-solid fa-helmet-safety' }] : []),
    ...(showGroepen ? [{ key: 'groepen', label: 'Groepen', icon: 'fa-solid fa-people-group' }] : []),
  ]

  const both = tabs.length > 1
  const [actionsEl, setActionsEl] = useState(null)
  const defaultTab = tabs[0]?.key || 'team'
  const [searchParams, setSearchParams] = useSearchParams()
  const urlTab = searchParams.get('tab')
  const activeTab = tabs.find(t => t.key === urlTab) ? urlTab : defaultTab
  const setTab = (key) => setSearchParams(key === defaultTab ? {} : { tab: key }, { replace: true })

  return (
    <div className="cluster-view">
      {/* With both tabs the page is Organisatie, like the menu item, and the tab
          names what you are looking at. With one tab the view shows its own title. */}
      {both && (
        <div className="view-header view-header--cluster">
          <div className="view-header__row">
            <h1>Organisatie</h1>
            <div className="view-header__actions" ref={setActionsEl} />
          </div>
        </div>
      )}
      <ClusterTabs tabs={tabs} value={activeTab} onChange={setTab} />
      {activeTab === 'team' && showTeam && <AdviseurTeam embedded={both} actionsEl={actionsEl} />}
      {activeTab === 'groepen' && showGroepen && <Groepen embedded={both} actionsEl={actionsEl} />}
    </div>
  )
}
