import { useEffect, useState } from 'react'
import PageSearch from '../components/PageSearch'
import { useSearchParams } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { canDo } from '../lib/permissions'
import { supabase } from '../lib/supabase'
import ClusterTabs from '../components/ClusterTabs'
import Members from './Members'
import Ledenwerving from './Ledenwerving'
import { useUnreviewedMemberUploads } from '../hooks/useUnreviewedMemberUploads'

/**
 * Leden — clustert de ledenlijst en ledenwerving onder één nav-item.
 * De Ledenwerving-tab verschijnt alleen voor moderators+ (manage_intake).
 * Tab is deelbaar via ?tab=leden|werving.
 */
export default function Leden() {
  const { project, role, featureEnabled } = useProject()
  // Werving-tab vereist niet alleen de rol (moderator+) maar ook dat de org de
  // ledenwerving-module aan heeft staan. Zo kan de org bij MO-projecten de
  // ledenwerving-door-de-community uitzetten en zelf centraal de intake draaien.
  const canIntake = canDo(role, 'manage_intake') && featureEnabled('ledenwerving')
  const [pendingCount, setPendingCount] = useState(0)
  // Upload-signaal op de Leden-tab: leden die zelf iets in hun dossier hebben
  // gezet dat het team nog niet heeft gemarkeerd als gezien. Zelfde hook als
  // de Members-view en de sidebar-badge — één bron van waarheid.
  const { memberCount: unreviewedUploadCount } = useUnreviewedMemberUploads()

  // Aantal openstaande aanmeldingen — toont een badge op de Ledenwerving-tab
  // (spiegelt de badge op het Leden-nav-item in de sidebar). Live bijgewerkt
  // zodat de badge meteen daalt wanneer een aanmelding wordt goed-/afgekeurd.
  useEffect(() => {
    if (!project?.id || !canIntake) return
    function fetchCount() {
      supabase
        .from('intake_responses')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', project.id)
        .eq('status', 'pending')
        .then(({ count }) => setPendingCount(count || 0))
    }
    fetchCount()
    const channel = supabase
      .channel(`leden-intake-pending-${project.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'intake_responses',
        filter: `project_id=eq.${project.id}`,
      }, fetchCount)
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [project?.id, canIntake])

  const tabs = [
    { key: 'leden', label: 'Leden', icon: 'fa-solid fa-users', count: unreviewedUploadCount },
    ...(canIntake ? [{ key: 'werving', label: 'Ledenwerving', icon: 'fa-solid fa-clipboard-list', count: pendingCount }] : []),
  ]

  const both = tabs.length > 1
  const [actionsEl, setActionsEl] = useState(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const urlTab = searchParams.get('tab')
  const activeTab = tabs.find(t => t.key === urlTab) ? urlTab : 'leden'
  const setTab = (key) => setSearchParams(key === 'leden' ? {} : { tab: key }, { replace: true })

  return (
    <div className="cluster-view">
      {/* Same build-up as every page: title (with the tab's main button) first,
          then the tabs, then the content. With one tab the view shows its own title. */}
      {both && (
        <div className="view-header view-header--cluster">
          <div className="view-header__row">
            <h1>Leden</h1>
            <div className="view-header__tools">
              <PageSearch />
              <div className="view-header__actions" ref={setActionsEl} />
            </div>
          </div>
        </div>
      )}
      <ClusterTabs tabs={tabs} value={activeTab} onChange={setTab} />
      {activeTab === 'leden' && <Members embedded={both} actionsEl={actionsEl} />}
      {activeTab === 'werving' && <Ledenwerving embedded={both} />}
    </div>
  )
}
