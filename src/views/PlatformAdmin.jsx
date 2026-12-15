import { useState, useEffect } from 'react'
import { useConfirm } from '../components/ConfirmDialog'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { openSubdomainInNewTab } from '../lib/subdomain'
import { signOut } from '../lib/auth'

// Status of an organisation as a label: Dutch name and tag colour.
const STATUS_TAGS = {
  active: { label: 'Actief', kleur: 'green' },
  trial: { label: 'Proef', kleur: 'yellow' },
  paused: { label: 'Gepauzeerd', kleur: 'red' },
}

const TIER_LABELS = { free: 'Free', pro: 'Pro', enterprise: 'Enterprise' }

function tagKleur(kleur) {
  return { background: `var(--tag-${kleur}-bg)`, color: `var(--tag-${kleur}-text)` }
}

export default function PlatformAdmin() {
  const confirm = useConfirm()
  const { isPlatformAdmin, profile } = useAuth()
  const navigate = useNavigate()

  async function handleSignOut() {
    await signOut()
    window.location.href = '/login'
  }
  const [orgs, setOrgs] = useState([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  // Create form
  const [newName, setNewName] = useState('')
  const [newSlug, setNewSlug] = useState('')
  const [newAdminEmail, setNewAdminEmail] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)

  useEffect(() => { loadOrgs() }, [])

  async function loadOrgs() {
    setLoading(true)
    const { data: orgData } = await supabase
      .from('organizations')
      .select('*')
      .order('created_at', { ascending: false })

    // For each org, get project count and member count
    const enriched = await Promise.all((orgData || []).map(async org => {
      const [projectsRes, membersRes, orgMembersRes] = await Promise.all([
        supabase.from('projects').select('id', { count: 'exact', head: true }).eq('organization_id', org.id),
        supabase.from('memberships').select('id', { count: 'exact', head: true })
          .in('project_id', (await supabase.from('projects').select('id').eq('organization_id', org.id)).data?.map(p => p.id) || []),
        supabase.from('org_members').select('id, role, profile:profiles(full_name, email)').eq('organization_id', org.id),
      ])
      return {
        ...org,
        project_count: projectsRes.count || 0,
        member_count: membersRes.count || 0,
        admins: (orgMembersRes.data || []).filter(m => m.role === 'admin').map(m => m.profile),
      }
    }))

    setOrgs(enriched)
    setLoading(false)
  }

  async function handleCreate(e) {
    e.preventDefault()
    setCreating(true)
    setCreateError(null)

    try {
      const slug = newSlug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-')

      // 1. Create organization
      const { data: org, error: orgError } = await supabase
        .from('organizations')
        .insert({ name: newName.trim(), slug })
        .select()
        .single()
      if (orgError) throw orgError

      // 2. Find admin profile by email
      if (newAdminEmail.trim()) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('id')
          .eq('email', newAdminEmail.trim().toLowerCase())
          .single()

        if (profile) {
          // 3. Add as org admin
          await supabase.from('org_members').insert({
            organization_id: org.id,
            profile_id: profile.id,
            role: 'admin',
          })
        }
      }

      // 4. Setup subdomain
      supabase.functions.invoke('setup-project-domain', {
        body: { slug, project_id: org.id },
      }).catch(() => {}) // non-blocking

      // Reset form
      setNewName('')
      setNewSlug('')
      setNewAdminEmail('')
      setShowCreate(false)
      loadOrgs()
    } catch (err) {
      setCreateError(err.message)
    }
    setCreating(false)
  }

  async function toggleStatus(orgId, currentStatus) {
    // Pausing shuts an organisation out at once: ask first. Activating does not need it.
    if (currentStatus === 'active' && !(await confirm('Deze organisatie pauzeren?', { danger: true, confirmLabel: 'Pauzeren' }))) return
    const newStatus = currentStatus === 'active' ? 'paused' : 'active'
    await supabase.from('organizations').update({ status: newStatus }).eq('id', orgId)
    setOrgs(prev => prev.map(o => o.id === orgId ? { ...o, status: newStatus } : o))
  }

  if (!isPlatformAdmin) {
    return (
      <div className="error-boundary">
        <div className="error-boundary__card">
          <i className="fa-solid fa-lock error-boundary__icon platform-admin__lock" />
          <h2>Geen toegang</h2>
          <p>Je hebt geen platformbeheerdersrechten.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="platform-admin">
      <div className="view-header">
        <div className="view-header__row">
          <h1>Platformbeheer</h1>
          <div className="view-header__tools">
            <button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>
              <i className="fa-solid fa-plus" /> Nieuwe organisatie
            </button>
            <button className="btn-secondary" onClick={handleSignOut} title={profile?.email ? `Uitloggen (${profile.email})` : 'Uitloggen'}>
              <i className="fa-solid fa-right-from-bracket" /> Uitloggen
            </button>
          </div>
        </div>
      </div>

      {/* Stats strip */}
      <div className="platform-admin__stats">
        <div className="platform-admin__stat">
          <span className="platform-admin__stat-value">{orgs.length}</span>
          <span className="platform-admin__stat-label">Organisaties</span>
        </div>
        <div className="platform-admin__stat">
          <span className="platform-admin__stat-value">{orgs.reduce((sum, o) => sum + o.project_count, 0)}</span>
          <span className="platform-admin__stat-label">Projecten</span>
        </div>
        <div className="platform-admin__stat">
          <span className="platform-admin__stat-value">{orgs.reduce((sum, o) => sum + o.member_count, 0)}</span>
          <span className="platform-admin__stat-label">Leden totaal</span>
        </div>
        <div className="platform-admin__stat">
          <span className="platform-admin__stat-value">{orgs.filter(o => o.status === 'active').length}</span>
          <span className="platform-admin__stat-label">Actief</span>
        </div>
      </div>

      {/* Create org form */}
      {showCreate && (
        <form className="platform-admin__create" onSubmit={handleCreate}>
          <h3>Nieuwe organisatie</h3>
          <div className="platform-admin__create-grid">
            <div className="form-group">
              <label>Naam *</label>
              <input type="text" value={newName} onChange={e => { setNewName(e.target.value); if (!newSlug) setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-')) }} placeholder="CommonCity" required />
            </div>
            <div className="form-group">
              <label>Webadres *</label>
              <div className="platform-admin__slug">
                <input type="text" value={newSlug} onChange={e => setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} placeholder="commoncity" required />
                <span className="platform-admin__slug-suffix">.buuur.nl</span>
              </div>
            </div>
            <div className="form-group">
              <label>E-mailadres beheerder</label>
              <input type="email" value={newAdminEmail} onChange={e => setNewAdminEmail(e.target.value)} placeholder="admin@organisatie.nl" />
              <span className="form-hint">Moet een bestaand account zijn. Laat leeg om later toe te voegen.</span>
            </div>
          </div>
          {createError && <p className="form-error" role="alert">{createError}</p>}
          <div className="platform-admin__create-actions">
            <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>Annuleren</button>
            <button type="submit" className="btn-primary" disabled={creating || !newName.trim() || !newSlug.trim()}>
              {creating ? 'Aanmaken...' : 'Organisatie aanmaken'}
            </button>
          </div>
        </form>
      )}

      {/* Org list */}
      {loading ? (
        <div className="loading-inline"><p>Laden...</p></div>
      ) : (
        <div className="platform-admin__orgs">
          {orgs.map(org => {
            const status = STATUS_TAGS[org.status || 'active']
            const isActive = org.status === 'active'
            return (
              <div key={org.id} className="platform-admin__org-card">
                <div className="platform-admin__org-header">
                  <div className="platform-admin__org-id">
                    {org.logo_url ? (
                      <img src={org.logo_url} alt={org.name} className="platform-admin__org-logo" />
                    ) : (
                      <div className="platform-admin__org-logo platform-admin__org-logo--letter">
                        {(org.name || 'O')[0]}
                      </div>
                    )}
                    <div className="platform-admin__org-naming">
                      <h3 className="platform-admin__org-name">{org.name}</h3>
                      <span className="platform-admin__org-url">{org.slug}.buuur.nl</span>
                    </div>
                  </div>
                  <div className="platform-admin__org-tags">
                    <span className="feed-card__tag" style={tagKleur(status?.kleur || 'green')}>
                      {status?.label || org.status}
                    </span>
                    <span className="feed-card__tag" style={tagKleur('blue')}>
                      {TIER_LABELS[org.tier] || 'Free'}
                    </span>
                  </div>
                </div>

                <div className="platform-admin__org-stats">
                  <div><i className="fa-solid fa-diagram-project" /><strong>{org.project_count}</strong> projecten</div>
                  <div><i className="fa-solid fa-users" /><strong>{org.member_count}</strong> leden</div>
                  {org.admins?.length > 0 && (
                    <div>
                      <i className="fa-solid fa-user-shield" />
                      {org.admins.map(a => a?.full_name).join(', ')}
                    </div>
                  )}
                </div>

                <div className="platform-admin__org-actions">
                  <button className="btn-secondary btn-sm" onClick={() => openSubdomainInNewTab(`https://${org.slug}.buuur.nl/admin`)}>
                    <i className="fa-solid fa-arrow-up-right-from-square" /> Dashboard
                  </button>
                  <button
                    className={`${isActive ? 'btn-danger' : 'btn-primary'} btn-sm`}
                    onClick={() => toggleStatus(org.id, org.status)}
                  >
                    <i className={`fa-solid ${isActive ? 'fa-pause' : 'fa-play'}`} />
                    {isActive ? 'Pauzeren' : 'Activeren'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
