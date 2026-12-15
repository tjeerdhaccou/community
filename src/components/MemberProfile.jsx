import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import FilePickSheet from './FilePickSheet'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'
import { canDo } from '../lib/permissions'
import { ROLES, ROLE_LABELS, ROLE_COLORS, PROFESSIONAL_LABELS, PROFESSIONAL_COLORS, FUNNEL_STAGES, FUNNEL_LABELS, FUNNEL_COLORS, FUNNEL_ICONS, formatFileSize, fileIcon, fileIconColor, tagStyle } from '../lib/constants'
import { uploadFile, downloadProjectFile, viewSensitiveFile } from '../lib/storage'
import { isSensitiveCategory, identityDocumentLabel, formatDateNl, IDENTITY_DOCUMENT_TYPES } from '../lib/sensitive'
import { useIsProjectReviewer } from '../hooks/useIsProjectReviewer'
import { labelForValue } from '../lib/intakeFields'
import { useAuth } from '../contexts/AuthContext'
import { useAdminDocumentRequests } from '../hooks/useDocumentRequests'
import { useUnreviewedMemberUploads } from '../hooks/useUnreviewedMemberUploads'
import { useFileRemovalRequests } from '../hooks/useFileRemovalRequests'
import ConfirmModal from './ConfirmModal'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'

const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000

export default function MemberProfile({ profileId, membership, onClose, canManage, canRemove, canApprove, canAssignAdminRole = false, onRoleChange, onFunnelChange, onRemove, onApprove, onReject, isMe }) {
  const [profile, setProfile] = useState(null)
  const [postCount, setPostCount] = useState(0)
  const [intakeData, setIntakeData] = useState(null)
  const [intakeQuestions, setIntakeQuestions] = useState([])
  const [loading, setLoading] = useState(true)
  const [showRoleMenu, setShowRoleMenu] = useState(false)
  const roleBtnRef = useRef(null)
  const roleMenuRef = useRef(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [expandedPhoto, setExpandedPhoto] = useState(null)
  const [activeTab, setActiveTab] = useState('profile')
  const navigate = useNavigate()
  const { project, basePath, role: viewerRole, featureEnabled, readOnly } = useProject()
  const { user } = useAuth()
  const { hasUnreviewed: hasUnreviewedUploads, markReviewed: markUploadsReviewed } = useUnreviewedMemberUploads()
  const showDossierDot = canManage && !isMe && hasUnreviewedUploads(profileId)

  // Zodra de admin het Dossier-tab opent, alle ongelezen zelf-uploads van dit
  // lid markeren als gezien. Dot verdwijnt daarna in sidebar + ledenlijst.
  useEffect(() => {
    if (activeTab === 'dossier' && canManage && !isMe && hasUnreviewedUploads(profileId)) {
      markUploadsReviewed(profileId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, profileId])

  useEffect(() => {
    if (!profileId) return
    const queries = [
      supabase.from('profiles').select('*').eq('id', profileId).single(),
      supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', profileId),
    ]

    Promise.all(queries).then(async ([profileRes, postRes]) => {
      setProfile(profileRes.data)
      setPostCount(postRes.count || 0)

      // Load intake data if this is a guest (pending approval)
      if (profileRes.data?.email && membership?.role === 'guest' && project?.id) {
        const [intakeRes, questionsRes] = await Promise.all([
          supabase.from('intake_responses').select('*').eq('email', profileRes.data.email).eq('project_id', project.id).limit(1).single(),
          supabase.from('intake_questions').select('*').eq('project_id', project.id).eq('active', true).order('sort_order'),
        ])
        if (intakeRes.data) setIntakeData(intakeRes.data)
        if (questionsRes.data) setIntakeQuestions(questionsRes.data)
      }

      setLoading(false)
    })
  }, [profileId, membership?.role, project?.id])

  if (!profileId) return null

  // "Bericht" starts (or reopens) a direct conversation: only when the viewer
  // can use the member chat and the other person is someone who can chat.
  const canMessage = !readOnly && featureEnabled('chat') && canDo(viewerRole, 'use_member_chat')
    && ['member', 'moderator', 'admin'].includes(membership?.role)

  const role = membership?.role
  const roleLabel = ROLE_LABELS[role] || role
  const roleColor = ROLE_COLORS[role] || '#9ba1b0'
  const proType = profile?.professional_type
  const proLabel = PROFESSIONAL_LABELS[proType]
  const proColor = PROFESSIONAL_COLORS[proType]
  const isProfessional = !!proType && !!profile?.company_logo_url
  const isNew = membership?.joined_at && (Date.now() - new Date(membership.joined_at).getTime() < FOURTEEN_DAYS)
  const joinDate = membership?.joined_at
    ? new Date(membership.joined_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })
    : null
  const birthYearVal = profile?.date_of_birth
    ? new Date(profile.date_of_birth).getFullYear()
    : profile?.birth_year || null
  const age = birthYearVal ? new Date().getFullYear() - birthYearVal : null

  // Close role menu on outside click
  useEffect(() => {
    if (!showRoleMenu) return
    const close = (e) => {
      if (roleBtnRef.current?.contains(e.target)) return
      if (roleMenuRef.current?.contains(e.target)) return
      setShowRoleMenu(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [showRoleMenu])

  function handleRoleChange(newRole) {
    onRoleChange?.(membership.id, newRole)
    setShowRoleMenu(false)
  }

  function handleRemove() {
    onRemove?.(membership.id)
    setConfirmRemove(false)
    onClose()
  }

  function handleApprove() {
    onApprove?.(membership.id)
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card--profile" onClick={e => e.stopPropagation()}>
        {/* Close button — always top-right */}
        <button className="modal-close modal-close--profile" onClick={onClose} aria-label="Sluiten">
          <i className="fa-solid fa-xmark" />
        </button>

        {loading ? (
          <div className="loading-inline"><p>Laden...</p></div>
        ) : profile ? (
          <div className="member-profile member-profile--v2">
            {/* Header: photo, name, role and the quick actions, centred */}
            <header className="mp-head">
              <div className="member-profile__avatar-section">
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt={profile.full_name || ''} className="member-profile__avatar" />
                ) : (
                  <div className="member-profile__avatar member-profile__avatar--placeholder">
                    {(profile.full_name || '?')[0]}
                  </div>
                )}
                {isProfessional && (
                  <img src={profile.company_logo_url} alt={profile.company ? profile.company + ' logo' : ''} className="member-profile__logo-overlay" />
                )}
              </div>

              <h2 className="mp-name">{profile.full_name || 'Onbekend'}</h2>

              <div className="mp-tags">
                {role && <span className="feed-card__tag" style={tagStyle(roleColor)}>{roleLabel}</span>}
                {proLabel && <span className="feed-card__tag" style={tagStyle(proColor)}>{proLabel}</span>}
                {isNew && <span className="feed-card__tag" style={{ background: 'var(--tag-green-bg)', color: 'var(--tag-green-text)' }}>Nieuw</span>}
              </div>

              {/* Message for everyone who can chat; phone and e-mail are private, admins only */}
              {!isMe && (canMessage || (canManage && (profile.phone || profile.email))) && (
                <div className="mp-actions">
                  {canMessage && (
                    <button type="button" className="mp-action" onClick={() => { onClose(); navigate(`${basePath}/chat?met=${profileId}`) }}>
                      <span className="mp-action__ic"><i className="fa-solid fa-comment" aria-hidden="true" /></span>
                      Bericht
                    </button>
                  )}
                  {canManage && profile.phone && (
                    <a className="mp-action" href={`tel:${profile.phone}`}>
                      <span className="mp-action__ic"><i className="fa-solid fa-phone" aria-hidden="true" /></span>
                      Bellen
                    </a>
                  )}
                  {canManage && profile.email && (
                    <a className="mp-action" href={`mailto:${profile.email}`}>
                      <span className="mp-action__ic"><i className="fa-solid fa-envelope" aria-hidden="true" /></span>
                      Mail
                    </a>
                  )}
                </div>
              )}

              {isMe && (
                <button className="btn-secondary mp-edit" onClick={() => { onClose(); navigate(`/p/${project?.slug}/profile`) }}>
                  <i className="fa-solid fa-pen" /> Profiel bewerken
                </button>
              )}
            </header>

            {/* Profiel or Dossier, for admins */}
            {canManage && !isMe && (
              <div className="mp-seg" role="tablist">
                <button type="button" role="tab" aria-selected={activeTab === 'profile'} className={`mp-seg__btn ${activeTab === 'profile' ? 'mp-seg__btn--on' : ''}`} onClick={() => setActiveTab('profile')}>
                  Profiel
                </button>
                <button type="button" role="tab" aria-selected={activeTab === 'dossier'} className={`mp-seg__btn ${activeTab === 'dossier' ? 'mp-seg__btn--on' : ''}`} onClick={() => setActiveTab('dossier')}>
                  Dossier
                  {showDossierDot && <span className="member-profile__dossier-dot" aria-label="Nieuwe uploads" title="Nieuwe uploads" />}
                </button>
              </div>
            )}

            {activeTab === 'profile' ? (
              <>
                {profile.bio && <p className="mp-bio">{profile.bio}</p>}

                {/* The facts, one per row */}
                <div className="mp-group">
                  {joinDate && <Row icon="fa-calendar" label="Lid sinds" value={joinDate} />}
                  <Row icon="fa-pen-to-square" label="Berichten op het prikbord" value={postCount} />
                  {age && <Row icon="fa-cake-candles" label="Leeftijd" value={`${age} jaar`} />}
                  {profile.household && <Row icon="fa-people-roof" label="Huishouden" value={labelForValue('household', profile.household)} />}
                  {profile.company && (
                    <Row icon="fa-building" label="Bedrijf" value={<>
                      {profile.company}
                      {profile.company_logo_url && !isProfessional && (
                        <img src={profile.company_logo_url} alt="" className="member-profile__company-logo" />
                      )}
                    </>} />
                  )}
                  {profile.website && (
                    <Row icon="fa-globe" label="Website" value={
                      <a href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`} target="_blank" rel="noopener noreferrer">
                        {profile.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                      </a>
                    } />
                  )}
                  {canManage && profile.phone && (
                    <Row icon="fa-phone" label="Telefoon" value={<a href={`tel:${profile.phone}`}>{profile.phone}</a>} />
                  )}
                </div>

                {profile.housing_dream && (
                  <>
                    <div className="mp-label">Woondroom</div>
                    <p className="mp-group mp-text">{profile.housing_dream}</p>
                  </>
                )}

                {profile.photo_urls?.length > 0 && (
                  <div className="member-profile__gallery mp-gallery">
                    {profile.photo_urls.map((url, i) => (
                      <img
                        key={i}
                        src={url}
                        alt=""
                        className={`member-profile__gallery-img ${expandedPhoto === i ? 'member-profile__gallery-img--expanded' : ''}`}
                        onClick={() => setExpandedPhoto(expandedPhoto === i ? null : i)}
                      />
                    ))}
                  </div>
                )}

                {/* Intake answers: private, admins only */}
                {canManage && intakeData && intakeQuestions.length > 0 && (
                  <>
                    <div className="mp-label">Uit de aanmelding</div>
                    <div className="mp-group">
                      {intakeQuestions.map(q => {
                        const answer = intakeData.answers?.[q.id]
                        if (!answer) return null
                        return (
                          <div key={q.id} className="mp-row mp-row--stacked">
                            <span className="mp-row__label">{q.question_text}</span>
                            <span className="mp-row__answer">{answer}</span>
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}

                {canApprove && (
                  <div className="member-profile__approve-banner mp-approve">
                    <p>Dit lid wacht op goedkeuring</p>
                    <div className="member-profile__approve-actions">
                      <button className="btn-secondary" onClick={onReject}>
                        <i className="fa-solid fa-xmark" /> Afwijzen
                      </button>
                      <button className="btn-primary" onClick={handleApprove}>
                        <i className="fa-solid fa-check" /> Goedkeuren
                      </button>
                    </div>
                  </div>
                )}

                {/* Admin: role, status and removing the member */}
                {canManage && role !== 'guest' && (
                  <>
                    <div className="mp-label">Beheer</div>
                    <div className="mp-group">
                      <button ref={roleBtnRef} type="button" className="mp-row mp-row--button" onClick={() => setShowRoleMenu(!showRoleMenu)} aria-haspopup="menu" aria-expanded={showRoleMenu}>
                        <span className="mp-row__label">Rol</span>
                        <span className="mp-row__value">{roleLabel} <i className="fa-solid fa-chevron-right mp-row__chev" aria-hidden="true" /></span>
                      </button>
                      {showRoleMenu && createPortal(
                        <div ref={roleMenuRef} className="member-profile__role-menu member-profile__role-menu--portal" style={(() => {
                          const r = roleBtnRef.current?.getBoundingClientRect()
                          // Hang from the right edge of the row so it never runs off a phone screen.
                          return r ? { top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) } : {}
                        })()}>
                          {ROLES.filter(r => r !== 'guest' && r !== role && (r !== 'admin' || canAssignAdminRole)).map(r => (
                            <button key={r} onClick={() => handleRoleChange(r)}>
                              <span className="member-profile__role-dot" style={{ background: tagStyle(ROLE_COLORS[r]).color }} />
                              {ROLE_LABELS[r]}
                            </button>
                          ))}
                        </div>,
                        document.body
                      )}
                      {/* The native select lies invisibly over the row, so the phone shows its own picker. */}
                      <label className="mp-row mp-row--button">
                        <span className="mp-row__label">Status</span>
                        <span className="mp-row__value">{FUNNEL_LABELS[membership.funnel_stage || 'nieuw']} <i className="fa-solid fa-chevron-right mp-row__chev" aria-hidden="true" /></span>
                        <select
                          className="mp-row__native"
                          aria-label="Status"
                          value={membership.funnel_stage || 'nieuw'}
                          onChange={e => onFunnelChange?.(membership.id, e.target.value)}
                        >
                          {FUNNEL_STAGES.map(st => (
                            <option key={st} value={st}>{FUNNEL_LABELS[st]}</option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {canRemove && (
                      <div className="mp-group">
                        <button type="button" className="mp-row mp-row--danger" onClick={() => setConfirmRemove(true)}>
                          Lid verwijderen
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <MemberDossier profileId={profileId} projectId={project?.id} />
            )}
          </div>
        ) : (
          <div className="empty-inline"><i className="fa-solid fa-circle-question" /><p>Profiel niet gevonden</p></div>
        )}
      </div>

      {confirmRemove && (
        <ConfirmModal
          message={`Weet je zeker dat je ${profile?.full_name || 'dit lid'} wilt verwijderen uit het project?`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={handleRemove}
          onCancel={() => setConfirmRemove(false)}
        />
      )}

    </div>
  )
}

/** One fact in the profile: icon and label on the left, the value on the right. */
function Row({ icon, label, value }) {
  return (
    <div className="mp-row">
      <span className="mp-row__label"><i className={`fa-solid ${icon}`} aria-hidden="true" />{label}</span>
      <span className="mp-row__value">{value}</span>
    </div>
  )
}

function MemberDossier({ profileId, projectId }) {
  const toast = useToast()
  const confirm = useConfirm()
  const { user } = useAuth()
  const [files, setFiles] = useState([])
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [newNote, setNewNote] = useState('')
  const [noteType, setNoteType] = useState('note')
  const [savingNote, setSavingNote] = useState(false)
  const fileInputRef = useRef(null)

  useEffect(() => {
    if (!profileId || !projectId) return
    fetchDossier()
  }, [profileId, projectId])

  async function fetchDossier() {
    setLoading(true)
    const [filesRes, notesRes] = await Promise.all([
      supabase
        .from('member_files')
        .select('*')
        .eq('profile_id', profileId)
        .eq('project_id', projectId)
        .order('created_at', { ascending: false }),
      supabase
        .from('member_notes')
        .select('*, author:profiles!author_id(full_name)')
        .eq('profile_id', profileId)
        .eq('project_id', projectId)
        .order('created_at', { ascending: false }),
    ])
    setFiles(filesRes.data || [])
    setNotes(notesRes.data || [])
    setLoading(false)
  }

  // Picked files wait in a review sheet; nothing is uploaded until confirmed.
  const [picked, setPicked] = useState(null)

  function handlePick(e) {
    const chosen = Array.from(e.target.files || [])
    e.target.value = ''
    if (!chosen.length) return
    setPicked(prev => [...(prev || []), ...chosen])
  }

  async function handleFileUpload(list) {
    setUploading(true)
    try {
      for (const file of list) {
        // Owner-scoped path: last folder segment (member profile id) = file owner,
        // so the member can read their own document via the storage RLS policy.
        const { path } = await uploadFile(file, 'member-files', `${projectId}/${profileId}`)
        const { error } = await supabase.from('member_files').insert({
          profile_id: profileId,
          project_id: projectId,
          title: file.name,
          file_name: file.name,
          file_path: path,
          file_size: file.size,
          file_type: file.type,
          uploaded_by: user.id,
          is_visible_to_member: true,
        })
        if (error) throw error
      }
      setPicked(null)
    } catch (err) {
      console.error('Upload failed:', err)
      toast.error('Upload mislukt: ' + (err.message || err))
    } finally {
      await fetchDossier()
      setUploading(false)
    }
  }

  // Gevoelige stukken alleen bekijken (link van 60 seconden), niet downloaden.
  async function handleOpenFile(f) {
    if (isSensitiveCategory(f.category)) {
      const ok = await viewSensitiveFile(f.file_path, 'member-files')
      if (!ok) toast.error('Het bestand kon niet worden geopend. Sta pop-ups toe voor deze site.')
      return
    }
    await downloadProjectFile(f.file_path, { bucket: 'member-files', fileName: f.file_name })
  }

  async function handleToggleVisibility(fileId, currentVisibility) {
    await supabase.from('member_files').update({ is_visible_to_member: !currentVisibility }).eq('id', fileId)
    setFiles(prev => prev.map(f => f.id === fileId ? { ...f, is_visible_to_member: !currentVisibility } : f))
  }

  async function handleDeleteFile(fileId) {
    if (!(await confirm('Dit document verwijderen?', { danger: true }))) return
    // Eerst het bestand zelf, dan de rij: anders blijft het in de opslag staan.
    const file = files.find(f => f.id === fileId)
    if (file?.file_path) await supabase.storage.from('member-files').remove([file.file_path])
    const { error } = await supabase.from('member_files').delete().eq('id', fileId)
    if (error) { toast.error('Verwijderen mislukt.'); return }
    setFiles(prev => prev.filter(f => f.id !== fileId))
  }

  async function handleAddNote(e) {
    e.preventDefault()
    if (!newNote.trim()) return
    setSavingNote(true)
    try {
      const { error } = await supabase.from('member_notes').insert({
        profile_id: profileId,
        project_id: projectId,
        author_id: user.id,
        type: noteType,
        body: newNote.trim(),
      })
      if (error) throw error
      setNewNote('')
      await fetchDossier()
    } catch (err) {
      console.error('Note save failed:', err)
    } finally {
      setSavingNote(false)
    }
  }

  const NOTE_TYPES = [
    { value: 'note', label: 'Notitie', short: 'Notitie', icon: 'fa-solid fa-note-sticky' },
    { value: 'call', label: 'Telefoongesprek', short: 'Gebeld', icon: 'fa-solid fa-phone' },
    { value: 'email_sent', label: 'E-mail verstuurd', short: 'Mail', icon: 'fa-solid fa-envelope' },
    { value: 'meeting', label: 'Afspraak', short: 'Afspraak', icon: 'fa-solid fa-handshake' },
  ]

  const NOTE_ICONS = {
    note: 'fa-solid fa-note-sticky',
    call: 'fa-solid fa-phone',
    email_sent: 'fa-solid fa-envelope',
    email_received: 'fa-solid fa-envelope-open',
    meeting: 'fa-solid fa-handshake',
    status_change: 'fa-solid fa-arrow-right',
    system: 'fa-solid fa-gear',
  }

  if (loading) return <div className="loading-inline"><p>Laden...</p></div>

  return (
    <div className="member-dossier">
      {/* AVG verwijderingsverzoeken van deze member — hoogste prio, dus bovenaan. */}
      <DossierRemovalRequests profileId={profileId} onFileRemoved={fetchDossier} />

      {/* Document requests section */}
      <DossierRequests profileId={profileId} projectId={projectId} />

      {/* Files section */}
      <div className="member-dossier__section">
        <div className="member-dossier__section-header">
          <h4>Documenten</h4>
          <button className="btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-upload'}`} />
            {uploading ? 'Uploaden...' : 'Uploaden'}
          </button>
          <input ref={fileInputRef} type="file" multiple onChange={handlePick} style={{ display: 'none' }} />
          {picked && (
            <FilePickSheet
              files={picked}
              onChange={setPicked}
              onCancel={() => setPicked(null)}
              onConfirm={handleFileUpload}
              onPickMore={() => fileInputRef.current?.click()}
              busy={uploading}
              title="Documenten toevoegen aan het dossier"
            />
          )}
        </div>

        {files.length === 0 ? (
          <p className="member-dossier__empty">Nog geen documenten</p>
        ) : (
          <div className="member-dossier__files">
            {files.map(f => (
              <div key={f.id} className="doc-row">
                <div className="doc-row__icon" style={{ color: fileIconColor(f.file_type) }}>
                  <i className={fileIcon(f.file_type)} />
                </div>
                <div className="doc-row__info">
                  <span className="doc-row__title">{f.title || f.file_name}</span>
                  <div className="doc-row__meta">
                    <span>{formatFileSize(f.file_size)}</span>
                    <span>{new Date(f.created_at).toLocaleDateString('nl-NL')}</span>
                    {f.is_visible_to_member && <span>Zichtbaar voor lid</span>}
                    {(isSensitiveCategory(f.category) || f.uploaded_by === f.profile_id) && <span>Alleen voor beoordelaars</span>}
                    {isSensitiveCategory(f.category) && f.expires_at && <span>Wordt verwijderd op {formatDateNl(f.expires_at)}</span>}
                  </div>
                </div>
                <div className="doc-row__actions">
                  <button
                    type="button"
                    className="doc-row__btn"
                    onClick={() => handleToggleVisibility(f.id, f.is_visible_to_member)}
                    title={f.is_visible_to_member ? 'Verberg voor lid' : 'Toon aan lid'}
                    aria-label={f.is_visible_to_member ? 'Verberg voor lid' : 'Toon aan lid'}
                  >
                    <i className={`fa-solid ${f.is_visible_to_member ? 'fa-eye' : 'fa-eye-slash'}`} />
                  </button>
                  <button
                    type="button"
                    className="doc-row__btn"
                    onClick={() => handleOpenFile(f)}
                    title={isSensitiveCategory(f.category) ? 'Bekijken' : 'Downloaden'}
                    aria-label={isSensitiveCategory(f.category) ? 'Bekijken' : 'Downloaden'}
                  >
                    <i className={`fa-solid ${isSensitiveCategory(f.category) ? 'fa-eye' : 'fa-download'}`} />
                  </button>
                  <button type="button" className="doc-row__btn doc-row__btn--danger" onClick={() => handleDeleteFile(f.id)} title="Verwijderen" aria-label="Verwijderen">
                    <i className="fa-solid fa-trash" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Notes timeline */}
      <div className="member-dossier__section">
        <h4>Tijdlijn</h4>

        <form onSubmit={handleAddNote} className="member-dossier__note-form">
          <div className="tag-filter" role="group" aria-label="Soort notitie">
            {NOTE_TYPES.map(t => (
              <button
                key={t.value}
                type="button"
                className={`tag-filter__pill ${noteType === t.value ? 'tag-filter__pill--active' : ''}`}
                aria-pressed={noteType === t.value}
                onClick={() => setNoteType(t.value)}
              >
                <i className={t.icon} aria-hidden="true" />{t.short}
              </button>
            ))}
          </div>
          <div className="form-group">
            <textarea
              value={newNote}
              onChange={e => setNewNote(e.target.value)}
              placeholder="Schrijf een notitie..."
              aria-label="Notitie"
              rows={2}
            />
          </div>
          <button type="submit" className="btn-primary" disabled={savingNote || !newNote.trim()}>
            {savingNote ? 'Opslaan...' : 'Opslaan'}
          </button>
        </form>

        {notes.length === 0 ? (
          <p className="member-dossier__empty">Nog geen notities</p>
        ) : (
          <div className="member-dossier__timeline">
            {notes.map(n => (
              <div key={n.id} className="member-dossier__note">
                <div className="member-dossier__note-dot">
                  <i className={NOTE_ICONS[n.type] || 'fa-solid fa-circle'} />
                </div>
                <div className="member-dossier__note-content">
                  <div className="member-dossier__note-header">
                    <span className="member-dossier__note-author">{n.author?.full_name || 'Systeem'}</span>
                    <span className="member-dossier__note-date">
                      {new Date(n.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  {n.subject && <span className="member-dossier__note-subject">{n.subject}</span>}
                  <p className="member-dossier__note-body">{n.body}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Status labels use the shared tag colours, as in Mijn dossier.
const REQUEST_STATUS_CONFIG = {
  pending: { label: 'Wacht op lid', background: 'var(--tag-orange-bg)', color: 'var(--tag-orange-text)' },
  submitted: { label: 'Ingediend', background: 'var(--tag-blue-bg)', color: 'var(--tag-blue-text)' },
  approved: { label: 'Goedgekeurd', background: 'var(--tag-green-bg)', color: 'var(--tag-green-text)' },
  rejected: { label: 'Afgekeurd', background: 'var(--tag-red-bg)', color: 'var(--tag-red-text)' },
}
const NEUTRAL_TAG = { background: 'var(--bg-hover)', color: 'var(--text-secondary)' }

const REQUEST_TYPE_OPTIONS = [
  { value: 'upload_request', label: 'Upload gevraagd' },
  { value: 'sign_request', label: 'Ter ondertekening' },
  { value: 'review_document', label: 'Ter inzage' },
  { value: 'identity_check', label: 'Identiteitscontrole (zonder upload)', reviewerOnly: true },
]

// 'identiteit' staat hier alleen nog voor het label van bestaande verzoeken;
// kiezen kan niet meer. Een identiteitsbewijs wordt niet geüpload.
const CATEGORY_OPTIONS = [
  { value: 'identiteit', label: 'Identiteitsbewijs', hidden: true },
  { value: 'financieel', label: 'Financieel', reviewerOnly: true },
  { value: 'contract', label: 'Contract' },
  { value: 'formulier', label: 'Formulier' },
  { value: 'correspondentie', label: 'Correspondentie' },
  { value: 'overig', label: 'Overig' },
]

function DossierRequests({ profileId, projectId }) {
  const toast = useToast()
  const confirm = useConfirm()
  const { requests, loading, createRequest, reviewRequest, recordIdentityCheck, deleteRequest } = useAdminDocumentRequests(profileId)
  const isReviewer = useIsProjectReviewer()
  const typeOptions = REQUEST_TYPE_OPTIONS.filter(o => isReviewer || !o.reviewerOnly)
  const categoryOptions = CATEGORY_OPTIONS.filter(o => !o.hidden && (isReviewer || !o.reviewerOnly))
  const [idForm, setIdForm] = useState({ documentType: 'paspoort', validUntil: '', checkedOn: new Date().toISOString().slice(0, 10), note: '' })
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ type: 'upload_request', category: 'overig', title: '', description: '', deadline: '' })
  const [saving, setSaving] = useState(false)
  const [reviewingId, setReviewingId] = useState(null)
  const [reviewNote, setReviewNote] = useState('')

  async function handleCreate(e) {
    e.preventDefault()
    if (!form.title.trim()) return
    setSaving(true)
    try {
      await createRequest({
        type: form.type,
        category: form.category,
        title: form.title.trim(),
        description: form.description.trim() || null,
        deadline: form.deadline || null,
      })
      setForm({ type: 'upload_request', category: 'overig', title: '', description: '', deadline: '' })
      setShowForm(false)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleReview(requestId, approved) {
    try {
      await reviewRequest(requestId, approved, reviewNote.trim() || null)
      setReviewingId(null)
      setReviewNote('')
    } catch (err) {
      toast.error(err.message)
    }
  }

  async function handleOpenResponse(file) {
    if (isSensitiveCategory(file.category)) {
      const ok = await viewSensitiveFile(file.file_path, 'member-files')
      if (!ok) toast.error('Het bestand kon niet worden geopend. Sta pop-ups toe voor deze site.')
      return
    }
    await downloadProjectFile(file.file_path, { bucket: 'member-files', fileName: file.file_name })
  }

  async function handleIdentityCheck(requestId, approved) {
    if (approved && !idForm.validUntil) { toast.error('Vul in tot wanneer het document geldig is.'); return }
    try {
      await recordIdentityCheck(requestId, { approved, ...idForm })
      setReviewingId(null)
      setIdForm(f => ({ ...f, validUntil: '', note: '' }))
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <div className="member-dossier__section">
      <div className="member-dossier__section-header">
        <h4>Documentverzoeken</h4>
        <button className="btn-secondary btn-sm" onClick={() => setShowForm(s => !s)}>
          <i className={`fa-solid ${showForm ? 'fa-xmark' : 'fa-plus'}`} />
          {showForm ? 'Annuleren' : 'Nieuw verzoek'}
        </button>
      </div>

      {showForm && (
        <form className="doc-request-form" onSubmit={handleCreate}>
          <div className="doc-request-form__row">
            <div className="form-group">
              <label htmlFor="docreq-type">Soort</label>
              <select id="docreq-type" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                {typeOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {form.type !== 'identity_check' && (
              <div className="form-group">
                <label htmlFor="docreq-category">Categorie</label>
                <select id="docreq-category" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                  {categoryOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            )}
          </div>
          {form.type === 'identity_check' && (
            <p className="doc-request-form__hint">Het lid uploadt niets. Je legt alleen de uitkomst van de controle vast.</p>
          )}
          <div className="form-group">
            <label htmlFor="docreq-title">Titel</label>
            <input
              id="docreq-title"
              type="text"
              placeholder={form.type === 'identity_check' ? 'Identiteitscontrole' : 'Jaaropgave'}
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="docreq-description">Toelichting (optioneel)</label>
            <textarea
              id="docreq-description"
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              rows={2}
            />
          </div>
          <div className="form-group">
            <label htmlFor="docreq-deadline">Deadline (optioneel)</label>
            <input
              id="docreq-deadline"
              type="date"
              value={form.deadline}
              onChange={e => setForm(f => ({ ...f, deadline: e.target.value }))}
            />
          </div>
          <button type="submit" className="btn-primary" disabled={saving || !form.title.trim()}>
            {saving ? 'Aanmaken...' : 'Verzoek aanmaken'}
          </button>
        </form>
      )}

      {loading ? (
        <p className="member-dossier__empty">Laden...</p>
      ) : requests.length === 0 ? (
        <p className="member-dossier__empty">Geen documentverzoeken</p>
      ) : (
        <div className="member-dossier__files">
          {requests.map(req => {
            const sc = REQUEST_STATUS_CONFIG[req.status]
            const isReviewing = reviewingId === req.id
            const overdue = req.deadline && new Date(req.deadline) < new Date() && req.status === 'pending'
            return (
              <div key={req.id} className="doc-row admin-request-row">
                <div className="doc-row__info">
                  <span className="doc-row__title">{req.title}</span>
                  <div className="doc-row__meta">
                    <span className="feed-card__tag" style={{ background: sc.background, color: sc.color }}>{sc.label}</span>
                    <span className="feed-card__tag" style={NEUTRAL_TAG}>{CATEGORY_OPTIONS.find(c => c.value === req.category)?.label || req.category}</span>
                    <span>{new Date(req.created_at).toLocaleDateString('nl-NL')}</span>
                    {req.deadline && (
                      <span className={overdue ? 'admin-request-row__overdue' : undefined}>
                        Deadline: {new Date(req.deadline).toLocaleDateString('nl-NL')}
                      </span>
                    )}
                  </div>
                  {req.review_note && (
                    <p className="admin-request-row__note">Notitie: {req.review_note}</p>
                  )}
                  {/* Identity check: the outcome is recorded, there is no file */}
                  {req.type === 'identity_check' && req.status === 'approved' && (
                    <p className="admin-request-row__note">
                      Gecontroleerd op {formatDateNl(req.identity_checked_on)} door {req.reviewer?.full_name || 'een beoordelaar'}: {identityDocumentLabel(req.identity_document_type).toLowerCase()}, geldig tot {formatDateNl(req.identity_valid_until)}.
                    </p>
                  )}
                </div>

                <div className="doc-row__actions">
                  <button type="button" className="doc-row__btn doc-row__btn--danger" onClick={async () => { if (await confirm('Dit verzoek verwijderen?', { danger: true })) deleteRequest(req.id) }} title="Verwijderen" aria-label="Verwijderen">
                    <i className="fa-solid fa-trash" />
                  </button>
                </div>

                {req.type === 'identity_check' && req.status === 'pending' && (
                  <div className="admin-request-row__review">
                    {isReviewing ? (
                      <>
                        <div className="doc-request-form__row">
                          <div className="form-group">
                            <label htmlFor={`idcheck-type-${req.id}`}>Soort document</label>
                            <select id={`idcheck-type-${req.id}`} value={idForm.documentType} onChange={e => setIdForm(f => ({ ...f, documentType: e.target.value }))}>
                              {IDENTITY_DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                          </div>
                          <div className="form-group">
                            <label htmlFor={`idcheck-valid-${req.id}`}>Geldig tot</label>
                            <input id={`idcheck-valid-${req.id}`} type="date" value={idForm.validUntil} onChange={e => setIdForm(f => ({ ...f, validUntil: e.target.value }))} />
                          </div>
                          <div className="form-group">
                            <label htmlFor={`idcheck-on-${req.id}`}>Gecontroleerd op</label>
                            <input id={`idcheck-on-${req.id}`} type="date" value={idForm.checkedOn} max={new Date().toISOString().slice(0, 10)} onChange={e => setIdForm(f => ({ ...f, checkedOn: e.target.value }))} />
                          </div>
                        </div>
                        <p className="doc-request-form__hint">
                          Leg geen BSN of documentnummer vast en bewaar geen kopie of schermafbeelding.
                        </p>
                        <div className="admin-request-row__buttons">
                          <button type="button" className="btn-secondary btn-sm" onClick={() => setReviewingId(null)}>Annuleren</button>
                          <button type="button" className="btn-secondary btn-sm" onClick={() => handleIdentityCheck(req.id, false)}>
                            <i className="fa-solid fa-xmark" /> Niet akkoord
                          </button>
                          <button type="button" className="btn-primary btn-sm" onClick={() => handleIdentityCheck(req.id, true)}>
                            <i className="fa-solid fa-check" /> Controle vastleggen
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="admin-request-row__buttons">
                        <button type="button" className="btn-primary btn-sm" onClick={() => setReviewingId(req.id)}>
                          <i className="fa-solid fa-id-card" /> Uitkomst vastleggen
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Review controls for submitted requests */}
                {req.status === 'submitted' && (
                  <div className="admin-request-row__review">
                    {!req.response_file && req.response_file_id && (
                      <p className="doc-request-form__hint">
                        Het lid heeft een bestand ingediend. Alleen beoordelaars van dit project kunnen het inzien.
                      </p>
                    )}
                    {req.response_file && (
                      <button type="button" className="btn-secondary btn-sm admin-request-row__file" onClick={() => handleOpenResponse(req.response_file)}>
                        <i className={`fa-solid ${isSensitiveCategory(req.response_file.category) ? 'fa-eye' : 'fa-download'}`} />
                        <span>{req.response_file.file_name}</span>
                      </button>
                    )}
                    {isReviewing && (
                      <div className="form-group">
                        <label htmlFor={`review-note-${req.id}`}>Notitie (optioneel)</label>
                        <input
                          id={`review-note-${req.id}`}
                          type="text"
                          value={reviewNote}
                          onChange={e => setReviewNote(e.target.value)}
                        />
                      </div>
                    )}
                    <div className="admin-request-row__buttons">
                      {isReviewing ? (
                        <>
                          <button type="button" className="btn-secondary btn-sm" onClick={() => { setReviewingId(null); setReviewNote('') }}>Annuleren</button>
                          <button type="button" className="btn-secondary btn-sm" onClick={() => handleReview(req.id, false)}>
                            <i className="fa-solid fa-xmark" /> Afkeuren
                          </button>
                          <button type="button" className="btn-primary btn-sm" onClick={() => handleReview(req.id, true)}>
                            <i className="fa-solid fa-check" /> Goedkeuren
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn-primary btn-sm" onClick={() => setReviewingId(req.id)}>
                          <i className="fa-solid fa-magnifying-glass" /> Beoordelen
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Sectie in het admin-dossier: pending AVG-verwijderingsverzoeken van deze
// member. Approve = file wordt echt weg (storage + DB); reject vereist een
// notitie zodat de member weet waarom (audit trail bewaard).
function DossierRemovalRequests({ profileId, onFileRemoved }) {
  const toast = useToast()
  const { requests, approve, reject } = useFileRemovalRequests({ scope: 'project' })
  const [rejectTarget, setRejectTarget] = useState(null) // request row
  const [rejectNote, setRejectNote] = useState('')
  const [busy, setBusy] = useState(null) // request.id

  const pending = requests.filter(r => r.requested_by === profileId && r.status === 'pending')
  if (pending.length === 0) return null

  async function handleApprove(req) {
    setBusy(req.id)
    try {
      await approve(req, null)
      onFileRemoved?.()
    } catch (err) {
      toast.error('Goedkeuren mislukt: ' + (err.message || err))
    } finally {
      setBusy(null)
    }
  }

  async function handleReject() {
    if (!rejectTarget || !rejectNote.trim()) return
    setBusy(rejectTarget.id)
    try {
      await reject(rejectTarget, rejectNote)
      setRejectTarget(null)
      setRejectNote('')
    } catch (err) {
      toast.error('Afwijzen mislukt: ' + (err.message || err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="member-dossier__section">
      <div className="member-dossier__section-header">
        <h4>Verwijderingsverzoeken <span className="my-docs__count">{pending.length}</span></h4>
      </div>
      <div className="member-dossier__files">
        {pending.map(req => (
          <div key={req.id} className="doc-row admin-request-row">
            <div className="doc-row__icon">
              <i className="fa-solid fa-file" />
            </div>
            <div className="doc-row__info">
              <span className="doc-row__title">{req.member_file?.title || req.member_file?.file_name || 'Bestand niet meer beschikbaar'}</span>
              <div className="doc-row__meta">
                <span>Aangevraagd door {req.requester?.full_name || 'onbekend'}</span>
                <span>{new Date(req.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              </div>
              {req.reason && <p className="admin-request-row__note">Reden: {req.reason}</p>}
            </div>
            <div className="admin-request-row__review">
              <div className="admin-request-row__buttons">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setRejectTarget(req)}
                  disabled={busy === req.id}
                >
                  <i className="fa-solid fa-xmark" /> Afwijzen
                </button>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => handleApprove(req)}
                  disabled={busy === req.id || !req.member_file_id}
                  title={!req.member_file_id ? 'Bestand is al verwijderd' : 'Goedkeuren en bestand verwijderen'}
                >
                  <i className={`fa-solid ${busy === req.id ? 'fa-spinner fa-spin' : 'fa-check'}`} />
                  Goedkeuren
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {rejectTarget && (
        <div className="modal-overlay" onClick={() => setRejectTarget(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h2>Verzoek afwijzen</h2>
              <button className="modal-close" onClick={() => setRejectTarget(null)} aria-label="Sluiten">
                <i className="fa-solid fa-xmark" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <p style={{ margin: 0, fontSize: 'var(--type-text)', color: 'var(--text-secondary)' }}>
                Leg uit waarom je dit verwijderingsverzoek afwijst. Het lid ziet deze uitleg.
              </p>
              <div className="form-group">
                <label htmlFor="reject-note">Toelichting <span style={{ color: 'var(--accent-red)' }}>*</span></label>
                <textarea
                  id="reject-note"
                  value={rejectNote}
                  onChange={e => setRejectNote(e.target.value)}
                  rows={3}
                  maxLength={500}
                  autoFocus
                  placeholder="Bijv. 'Dit document is nodig voor onze administratie en mag conform de bewaartermijn niet worden verwijderd.'"
                />
              </div>
              <div className="modal-actions" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn-secondary" onClick={() => setRejectTarget(null)}>Annuleren</button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleReject}
                  disabled={!rejectNote.trim() || busy === rejectTarget.id}
                >
                  Verzoek afwijzen
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
