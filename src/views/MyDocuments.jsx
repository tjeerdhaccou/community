import { useState, useRef, useEffect } from 'react'
import PageSearch from '../components/PageSearch'
import { useNavigate } from 'react-router-dom'
import { useMyDocuments } from '../hooks/useMyDocuments'
import { useDocumentRequests } from '../hooks/useDocumentRequests'
import { useSignatureRequests } from '../hooks/useSignatureRequests'
import { useFileRemovalRequests } from '../hooks/useFileRemovalRequests'
import { useAuth } from '../contexts/AuthContext'
import { useProject } from '../contexts/ProjectContext'
import { useToast } from '../components/Toast'
import ConfirmModal from '../components/ConfirmModal'
import FilePickSheet from '../components/FilePickSheet'
import { supabase } from '../lib/supabase'
import { isNarrowScreen } from '../lib/scrollLock'
import { openProjectFile, viewSensitiveFile } from '../lib/storage'
import { isSensitiveCategory, isIdentityRequest, identityDocumentLabel, formatDateNl, retentionDays, SENSITIVE_URL_SECONDS } from '../lib/sensitive'
import { logger } from '../lib/logger'
import { formatFileSize, fileIcon, fileIconColor, timeAgo } from '../lib/constants'

const SIGNER_STATUS_CONFIG = {
  pending:  { label: 'Wacht op tekenen', color: 'var(--accent-orange, #F5A623)', bg: 'rgba(245, 166, 35, 0.12)' },
  viewed:   { label: 'Bekeken',          color: 'var(--accent-blue, #4A90D9)',   bg: 'rgba(var(--accent-blue-rgb), 0.12)' },
  signed:   { label: 'Getekend',         color: 'var(--accent-green, #3BD269)',  bg: 'rgba(59, 210, 105, 0.12)' },
  declined: { label: 'Geweigerd',        color: 'var(--accent-red, #E53E3E)',    bg: 'rgba(229, 62, 62, 0.12)' },
}

const CATEGORY_LABELS = {
  contract: 'Contract',
  formulier: 'Formulier',
  correspondentie: 'Correspondentie',
  identiteit: 'Identiteitsbewijs',
  financieel: 'Financieel',
  overig: 'Overig',
}

const TYPE_LABELS = {
  upload_request: 'Upload gevraagd',
  sign_request: 'Ter ondertekening',
  review_document: 'Ter inzage',
  identity_check: 'Identiteitscontrole',
}

const STATUS_CONFIG = {
  pending: { label: 'Actie vereist', color: 'var(--accent-orange, #F5A623)', bg: 'rgba(245, 166, 35, 0.12)' },
  submitted: { label: 'Ingediend', color: 'var(--accent-blue, #4A90D9)', bg: 'rgba(var(--accent-blue-rgb), 0.12)' },
  approved: { label: 'Goedgekeurd', color: 'var(--accent-green, #3BD269)', bg: 'rgba(59, 210, 105, 0.12)' },
  rejected: { label: 'Afgekeurd', color: 'var(--accent-red, #E53E3E)', bg: 'rgba(229, 62, 62, 0.12)' },
}

export default function MyDocuments() {
  const { user } = useAuth()
  const { basePath } = useProject()
  const navigate = useNavigate()
  const toast = useToast()
  const { files, loading: filesLoading, download, view, upload, remove } = useMyDocuments()
  const { requests, loading: requestsLoading, submitResponse, markReviewed } = useDocumentRequests()
  const { requests: signatures, loading: signaturesLoading } = useSignatureRequests()
  const { request: requestRemoval, pendingForFile: pendingRemovalFor, latestForFile: latestRemovalFor } = useFileRemovalRequests({ scope: 'own' })
  const [uploading, setUploading] = useState(null)
  const [ownUploading, setOwnUploading] = useState(false)
  const requestFileRef = useRef(null)
  const ownFileRef = useRef(null)
  const [activeRequestId, setActiveRequestId] = useState(null)
  const [detailRequest, setDetailRequest] = useState(null)
  const [detailFile, setDetailFile] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null) // { id, name }
  const [removalTarget, setRemovalTarget] = useState(null) // { id, name } — voor 'Vraag verwijdering aan' modal
  const [tab, setTab] = useState('verzoeken')

  const loading = filesLoading || requestsLoading || signaturesLoading

  // Tekenverzoeken: cancelled verzoeken (admin trok in) niet tonen — voor lid
  // niet meer relevant. De rest groeperen op signer-status.
  const activeSignatures = signatures.filter(s => s.request_status !== 'cancelled')
  const pendingSignatures = activeSignatures.filter(s => s.status === 'pending' || s.status === 'viewed')
  const signedSignatures  = activeSignatures.filter(s => s.status === 'signed')
  const declinedSignatures = activeSignatures.filter(s => s.status === 'declined')

  const pendingRequests = requests.filter(r => r.status === 'pending')
  const submittedRequests = requests.filter(r => r.status === 'submitted')
  const completedRequests = requests.filter(r => r.status === 'approved' || r.status === 'rejected')

  // Documenten-tab toont zowel wat het team geüpload heeft als eigen uploads.
  // Alleen antwoorden op een verzoek (request_id) horen thuis in Verzoeken.
  const docFiles = files.filter(f => !f.request_id)

  // Picked files wait in a review sheet; nothing is uploaded until confirmed.
  // kind 'request' answers one document request (one file), 'own' adds files
  // of your own.
  const [picked, setPicked] = useState(null) // { kind, files }

  function handleRequestPick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !activeRequestId) return
    setPicked({ kind: 'request', files: [file] })
  }

  function cancelPick() {
    if (picked?.kind === 'request') setActiveRequestId(null)
    setPicked(null)
  }

  async function handleRequestUpload(files) {
    const file = files[0]
    if (!file || !activeRequestId) return
    setUploading(activeRequestId)
    try {
      const request = requests.find(r => r.id === activeRequestId)
      const fileId = await upload(file, activeRequestId, request?.category)
      await submitResponse(activeRequestId, fileId)
      toast.success('Document ingediend')
      setPicked(null)
      setActiveRequestId(null)
    } catch (err) {
      toast.error(err.message || 'Upload mislukt')
    } finally {
      setUploading(null)
    }
  }

  function triggerRequestUpload(requestId) {
    setActiveRequestId(requestId)
    setTimeout(() => requestFileRef.current?.click(), 0)
  }

  // Gevoelige stukken (financieel) alleen bekijken via een link van hooguit
  // 60 seconden, niet downloaden. De categorie zoeken we op bij het bestand.
  function openFile(fileId, filePath, fileName) {
    const known = files.find(f => f.id === fileId)
      || requests.flatMap(r => [r.attached_file, r.response_file]).find(f => f?.id === fileId)
    if (isSensitiveCategory(known?.category)) return view(fileId, filePath)
    return download(fileId, filePath, fileName)
  }

  function triggerOwnUpload() {
    ownFileRef.current?.click()
  }

  function handleOwnPick(e) {
    const chosen = Array.from(e.target.files || [])
    e.target.value = ''
    if (!chosen.length) return
    setPicked(prev => ({ kind: 'own', files: [...(prev?.kind === 'own' ? prev.files : []), ...chosen] }))
  }

  async function handleOwnUpload(files) {
    setOwnUploading(true)
    try {
      for (const file of files) await upload(file)
      toast.success(files.length > 1 ? 'Documenten toegevoegd' : 'Document toegevoegd')
      setPicked(null)
    } catch (err) {
      toast.error(err.message || 'Upload mislukt')
    } finally {
      setOwnUploading(false)
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return
    const { id } = confirmDelete
    setConfirmDelete(null)
    try {
      await remove(id)
      toast.success('Document verwijderd')
      if (detailFile?.id === id) setDetailFile(null)
    } catch (err) {
      toast.error(err.message || 'Verwijderen mislukt')
    }
  }

  async function handleMarkReviewed(requestId) {
    setUploading(requestId)
    try {
      await markReviewed(requestId)
      toast.success('Document als gelezen gemarkeerd')
      if (detailRequest?.id === requestId) setDetailRequest(null)
    } catch (err) {
      toast.error(err.message || 'Markeren mislukt')
    } finally {
      setUploading(null)
    }
  }

  if (loading) {
    return (
      <div className="view-mydocuments">
        <div className="view-header"><h1>Mijn dossier</h1></div>
        <div className="loading-inline"><p>Laden...</p></div>
      </div>
    )
  }

  // Alleen tellen wat actie vraagt / nieuw is voor de lid:
  //  - Verzoeken: pending (nog niet ingediend) — submitted/approved/rejected
  //    liggen bij de admin ter beoordeling, geen actie meer voor lid.
  //  - Documenten: alleen door team klaargezette bestanden (eigen uploads
  //    zijn geen "notificatie" — die weet lid zelf).
  const requestCount = pendingRequests.length + pendingSignatures.length
  const docCount = docFiles.filter(f => f.uploaded_by !== user?.id).length

  return (
    <div className="view-mydocuments">
      <div className="view-header">
        <div className="view-header__row">
          <h1>Mijn dossier</h1>
          <PageSearch />
        </div>
        <p className="view-header__subtitle view-header__subtitle--uitleg">Documenten en verzoeken van het projectteam</p>
      </div>

      <div className="seg-tabs">
        <button className={`seg-tab ${tab === 'verzoeken' ? 'seg-tab--active' : ''}`} onClick={() => setTab('verzoeken')}>
          <i className="fa-solid fa-file-circle-question" />
          Verzoeken
          {requestCount > 0 && <span className="seg-tab__count">{requestCount}</span>}
        </button>
        <button className={`seg-tab ${tab === 'documenten' ? 'seg-tab--active' : ''}`} onClick={() => setTab('documenten')}>
          <i className="fa-solid fa-folder-open" />
          Documenten
          {docCount > 0 && <span className="seg-tab__count">{docCount}</span>}
        </button>
      </div>

      <input ref={requestFileRef} type="file" onChange={handleRequestPick} style={{ display: 'none' }} />
      <input ref={ownFileRef} type="file" multiple onChange={handleOwnPick} style={{ display: 'none' }} />
      {picked && (
        <FilePickSheet
          files={picked.files}
          onChange={files => setPicked(p => ({ ...p, files }))}
          onCancel={cancelPick}
          onConfirm={picked.kind === 'request' ? handleRequestUpload : handleOwnUpload}
          onPickMore={() => (picked.kind === 'request' ? requestFileRef : ownFileRef).current?.click()}
          multiple={picked.kind === 'own'}
          busy={picked.kind === 'request' ? !!uploading : ownUploading}
          title={picked.kind === 'request' ? 'Document indienen' : undefined}
          confirmLabel={picked.kind === 'request' ? 'Indienen' : 'Toevoegen'}
        />
      )}

      {tab === 'verzoeken' && (
        <RequestsTab
          pendingRequests={pendingRequests}
          submittedRequests={submittedRequests}
          completedRequests={completedRequests}
          pendingSignatures={pendingSignatures}
          doneSignatures={[...signedSignatures, ...declinedSignatures]}
          onOpenSignature={(signerId) => navigate(`${basePath}/tekenen/${signerId}`)}
          uploading={uploading}
          onUpload={triggerRequestUpload}
          onMarkReviewed={handleMarkReviewed}
          onDownload={openFile}
          onOpenDetail={setDetailRequest}
        />
      )}

      {tab === 'documenten' && (
        <DocumentsTab
          files={docFiles}
          currentUserId={user?.id}
          uploading={ownUploading}
          onUpload={triggerOwnUpload}
          onOpenDetail={setDetailFile}
          onDelete={(file) => setConfirmDelete({ id: file.id, name: file.title || file.file_name })}
        />
      )}

      {detailRequest && (
        <RequestDetailModal
          request={detailRequest}
          uploading={uploading}
          onClose={() => setDetailRequest(null)}
          onDownload={openFile}
          onUpload={(id) => { setDetailRequest(null); triggerRequestUpload(id) }}
          onMarkReviewed={handleMarkReviewed}
        />
      )}

      {detailFile && (
        <FileDetailModal
          file={detailFile}
          isOwn={detailFile.uploaded_by === user?.id && !detailFile.request_id}
          removalRequest={latestRemovalFor(detailFile.id)}
          hasPendingRemoval={!!pendingRemovalFor(detailFile.id)}
          onClose={() => setDetailFile(null)}
          onDownload={openFile}
          onDelete={() => setConfirmDelete({ id: detailFile.id, name: detailFile.title || detailFile.file_name })}
          onRequestRemoval={() => setRemovalTarget({ id: detailFile.id, name: detailFile.title || detailFile.file_name })}
        />
      )}

      {removalTarget && (
        <RequestRemovalModal
          fileName={removalTarget.name}
          onClose={() => setRemovalTarget(null)}
          onSubmit={async (reason) => {
            try {
              await requestRemoval(removalTarget.id, reason)
              toast.success('Verzoek verstuurd — het projectteam ontvangt een melding')
              setRemovalTarget(null)
              setDetailFile(null)
            } catch (err) {
              toast.error(err.message || 'Verzoek versturen mislukt')
            }
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          message={`Weet je zeker dat je "${confirmDelete.name}" wilt verwijderen?`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}

function RequestsTab({ pendingRequests, submittedRequests, completedRequests, pendingSignatures, doneSignatures, uploading, onUpload, onMarkReviewed, onDownload, onOpenDetail, onOpenSignature }) {
  const [filter, setFilter] = useState('alles') // 'alles' | 'tekenen' | 'aanleveren'
  const signCount = pendingSignatures.length + doneSignatures.length
  const requestCount = pendingRequests.length + submittedRequests.length + completedRequests.length

  if (signCount + requestCount === 0) {
    return (
      <div className="empty-inline">
        <i className="fa-solid fa-file-circle-question" />
        <h3 className="empty-inline__title">Geen verzoeken</h3>
        <p>Het projectteam heeft je nog niets gevraagd.</p>
      </div>
    )
  }

  // The filter only shows when there is something of both kinds.
  const both = signCount > 0 && requestCount > 0
  const active = both ? filter : 'alles'
  const showSign = active !== 'aanleveren'
  const showRequests = active !== 'tekenen'

  const byDate = (x, y) => new Date(y.created_at) - new Date(x.created_at)
  const pending = [
    ...(showSign ? pendingSignatures.map(sig => ({ kind: 'sign', key: `s-${sig.signer_id}`, created_at: sig.created_at, sig })) : []),
    ...(showRequests ? pendingRequests.map(req => ({ kind: 'request', key: `r-${req.id}`, created_at: req.created_at, req })) : []),
  ].sort(byDate)
  const submitted = showRequests ? submittedRequests : []
  const done = [
    ...(showSign ? doneSignatures.map(sig => ({ kind: 'sign', key: `s-${sig.signer_id}`, created_at: sig.signed_at || sig.created_at, sig })) : []),
    ...(showRequests ? completedRequests.map(req => ({ kind: 'request', key: `r-${req.id}`, created_at: req.reviewed_at || req.updated_at, req })) : []),
  ].sort(byDate)

  return (
    <div className="my-docs">
      {both && (
        <div className="my-docs__filter" role="group" aria-label="Soort verzoek">
          {[['alles', 'Alles'], ['tekenen', 'Tekenen'], ['aanleveren', 'Aanleveren']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`my-docs__filter-btn ${active === id ? 'my-docs__filter-btn--active' : ''}`}
              aria-pressed={active === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {pending.length > 0 && (
        <section className="my-docs__section">
          <h2 className="my-docs__section-title">
            <i className="fa-solid fa-circle-exclamation" style={{ color: 'var(--accent-orange, #F5A623)' }} />
            Actie vereist
            <span className="my-docs__count">{pending.length}</span>
          </h2>
          <div className="my-docs__cards">
            {pending.map(item => item.kind === 'sign' ? (
              <SignatureCard key={item.key} signature={item.sig} onOpen={() => onOpenSignature(item.sig.signer_id)} />
            ) : (
              <RequestCard
                key={item.key}
                request={item.req}
                uploading={uploading === item.req.id}
                onUpload={() => onUpload(item.req.id)}
                onMarkReviewed={() => onMarkReviewed(item.req.id)}
                onDownload={onDownload}
                onOpen={() => onOpenDetail(item.req)}
              />
            ))}
          </div>
        </section>
      )}

      {submitted.length > 0 && (
        <section className="my-docs__section">
          <h2 className="my-docs__section-title">
            <i className="fa-solid fa-clock" style={{ color: 'var(--accent-blue, #4A90D9)' }} />
            In behandeling
          </h2>
          <div className="my-docs__cards">
            {submitted.map(req => (
              <RequestCard key={req.id} request={req} onDownload={onDownload} onOpen={() => onOpenDetail(req)} />
            ))}
          </div>
        </section>
      )}

      {done.length > 0 && (
        <section className="my-docs__section">
          <h2 className="my-docs__section-title">
            <i className="fa-solid fa-circle-check" style={{ color: 'var(--accent-green, #3BD269)' }} />
            Afgerond
          </h2>
          <div className="doc-list">
            {done.map(item => item.kind === 'sign' ? (
              <SignatureRow key={item.key} signature={item.sig} onOpen={() => onOpenSignature(item.sig.signer_id)} />
            ) : (
              <CompletedRequestRow key={item.key} request={item.req} onOpen={() => onOpenDetail(item.req)} />
            ))}
          </div>
        </section>
      )}

      {pending.length + submitted.length + done.length === 0 && (
        <div className="empty-inline">
          <p>Niets in deze selectie.</p>
        </div>
      )}
    </div>
  )
}

function CompletedRequestRow({ request: req, onOpen }) {
  const sc = STATUS_CONFIG[req.status]
  return (
    <div className="doc-row" onClick={onOpen} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
      <div className="doc-row__icon" style={{ color: sc.color }}>
        <i className={`fa-solid ${req.status === 'approved' ? 'fa-circle-check' : 'fa-circle-xmark'}`} />
      </div>
      <div className="doc-row__info">
        <span className="doc-row__title">{req.title}</span>
        <div className="doc-row__meta">
          <span className="doc-row__source" style={{ background: sc.bg, color: sc.color }}>{sc.label}</span>
          <span>{CATEGORY_LABELS[req.category] || req.category}</span>
          <span>{timeAgo(req.reviewed_at || req.updated_at)}</span>
        </div>
        {req.review_note && (
          <div style={{ fontSize: 'var(--type-caption)', color: 'var(--text-secondary)', marginTop: 4 }}>
            {req.review_note}
          </div>
        )}
      </div>
      <div style={{ color: 'var(--text-tertiary)', fontSize: 'var(--type-text)', flexShrink: 0 }}>
        <i className="fa-solid fa-chevron-right" />
      </div>
    </div>
  )
}

// A signed or declined signature request as one row under Afgerond.
function SignatureRow({ signature, onOpen }) {
  const sc = SIGNER_STATUS_CONFIG[signature.status]
  const signed = signature.status === 'signed'
  const date = (d) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
  const signedPath = signature.countersigned_file_path || signature.signed_file_path
  return (
    <div className="doc-row" onClick={onOpen} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
      <div className="doc-row__icon" style={{ color: sc.color }}>
        <i className={`fa-solid ${signed ? 'fa-signature' : 'fa-circle-xmark'}`} />
      </div>
      <div className="doc-row__info">
        <span className="doc-row__title">{signature.title}</span>
        <div className="doc-row__meta">
          <span className="doc-row__source" style={{ background: sc.bg, color: sc.color }}>{sc.label}</span>
          {signed && signature.signed_at && <span>{date(signature.signed_at)}</span>}
          {signature.countersigned_at && (
            <span>Bevestigd door {signature.org_name || 'de organisatie'}</span>
          )}
        </div>
      </div>
      {signed && signedPath ? (
        <div className="doc-row__actions">
          <SignedDownloadButton signedPath={signedPath} fileName={signature.file_name} iconOnly />
        </div>
      ) : (
        <div style={{ color: 'var(--text-tertiary)', fontSize: 'var(--type-text)', flexShrink: 0 }}>
          <i className="fa-solid fa-chevron-right" />
        </div>
      )}
    </div>
  )
}

function SignatureCard({ signature, onOpen }) {
  const sc = SIGNER_STATUS_CONFIG[signature.status]
  const isOverdue = signature.due_at && new Date(signature.due_at) < new Date() && signature.status !== 'signed' && signature.status !== 'declined'
  const canSign = signature.status === 'pending' || signature.status === 'viewed'

  return (
    <div className={`request-card ${isOverdue ? 'request-card--overdue' : ''}`} onClick={onOpen} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
      <div className="request-card__header">
        <span className="request-card__type" style={{ background: sc.bg, color: sc.color }}>
          Ter ondertekening
        </span>
        {signature.due_at && (
          <span className={`request-card__deadline ${isOverdue ? 'request-card__deadline--overdue' : ''}`}>
            <i className="fa-solid fa-calendar" />
            {new Date(signature.due_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
          </span>
        )}
      </div>

      <h3 className="request-card__title">{signature.title}</h3>
      {signature.description && <p className="request-card__desc">{signature.description}</p>}

      <div className="request-card__attachment-preview">
        <i className="fa-solid fa-file-pdf" style={{ color: 'var(--accent-red, #E53E3E)' }} />
        <span>{signature.file_name}</span>
      </div>

      <div className="request-card__footer">
        <div className="request-card__meta">
          {signature.creator_name && (
            <span><i className="fa-solid fa-user" /> {signature.creator_name}</span>
          )}
          <span>{timeAgo(signature.created_at)}</span>
        </div>
        {canSign && (
          <button
            type="button"
            className="btn-primary"
            onClick={(e) => { e.stopPropagation(); onOpen() }}
          >
            <i className="fa-solid fa-signature" />
            Bekijken &amp; tekenen
          </button>
        )}
      </div>
    </div>
  )
}

// Knop om de getekende versie van een tekenverzoek te downloaden. Werkt op
// de privé signatures-bucket via een tijdelijke signed URL (RLS laat signers
// alles in de map van hun eigen verzoek lezen: signed-<id>.pdf én, na
// tegentekening door de organisatie, countersigned.pdf).
function SignedDownloadButton({ signedPath, fileName, label = 'Download getekende versie', primary = false, iconOnly = false }) {
  const [busy, setBusy] = useState(false)
  async function onClick(e) {
    e.stopPropagation()
    if (!signedPath) return
    setBusy(true)
    try {
      const { data, error } = await supabase.storage
        .from('signatures')
        .createSignedUrl(signedPath, 120)
      if (error || !data?.signedUrl) throw new Error(error?.message || 'Geen URL')
      const res = await fetch(data.signedUrl)
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Getekend - ${fileName || 'document.pdf'}`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (err) {
      logger.error('Download getekende PDF mislukt', err)
    } finally {
      setBusy(false)
    }
  }
  if (iconOnly) {
    return (
      <button type="button" className="doc-row__btn" onClick={onClick} disabled={busy || !signedPath} title={label} aria-label={label}>
        <i className={`fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-download'}`} />
      </button>
    )
  }
  return (
    <button
      type="button"
      className={primary ? 'btn-primary' : 'btn-secondary'}
      onClick={onClick}
      disabled={busy || !signedPath}
      style={{ fontSize: 'var(--type-caption)' }}
    >
      <i className="fa-solid fa-download" />
      {busy ? 'Laden…' : label}
    </button>
  )
}

function DocumentsTab({ files, currentUserId, uploading, onUpload, onOpenDetail, onDelete }) {
  const uploadButton = (
    <button className="btn-primary" onClick={onUpload} disabled={uploading}>
      <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-upload'}`} />
      {uploading ? 'Uploaden...' : 'Document toevoegen'}
    </button>
  )

  // Sectie-header met titel + knop, zodat de knop niet los rechts hangt.
  const header = (
    <div className="my-docs__section-header">
      <div>
        <h2 className="my-docs__section-heading">Jouw documenten</h2>
        <p className="my-docs__section-sub">Bestanden die het team met je heeft gedeeld en documenten die je zelf hebt toegevoegd.</p>
      </div>
      {uploadButton}
    </div>
  )
  const notice = <UploadNotice section />

  if (files.length === 0) {
    return (
      <>
        {header}
        {notice}
        <div className="empty-inline">
          <i className="fa-solid fa-folder-open" />
          <h3 className="empty-inline__title">Geen documenten</h3>
          <p>Er staan nog geen documenten voor je klaar. Voeg zelf iets toe met de knop hierboven.</p>
        </div>
      </>
    )
  }

  return (
    <>
      {header}
      {notice}
      <div className="my-docs__cards">
        {files.map(file => (
          <DocumentFileCard
            key={file.id}
            file={file}
            isOwn={file.uploaded_by === currentUserId}
            onOpen={() => onOpenDetail(file)}
            onDelete={() => onDelete(file)}
          />
        ))}
      </div>
    </>
  )
}

function DocumentFileCard({ file, isOwn, onOpen, onDelete }) {
  const icon = fileIcon(file.file_type || file.file_name)
  const iconColor = fileIconColor(file.file_type || file.file_name)

  return (
    <div className="request-card" onClick={onOpen} role="button" tabIndex={0}>
      <div className="request-card__header">
        <span className="request-card__type" style={{ background: 'var(--accent-primary-light, rgba(var(--accent-blue-rgb), 0.12))', color: 'var(--accent-primary, #4A90D9)' }}>
          {CATEGORY_LABELS[file.category] || file.category || 'Document'}
        </span>
        <span className="request-card__type" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
          {isOwn ? (
            <><i className="fa-solid fa-user" /> Zelf toegevoegd</>
          ) : (
            <><i className="fa-solid fa-users" /> Door team toegevoegd</>
          )}
        </span>
        {file.file_size > 0 && (
          <span style={{ fontSize: 'var(--fs-12)', color: 'var(--text-tertiary)' }}>{formatFileSize(file.file_size)}</span>
        )}
      </div>

      <h3 className="request-card__title">{file.title}</h3>
      {file.description && <p className="request-card__desc">{file.description}</p>}

      <div className="request-card__attachment-preview">
        <i className={icon} style={{ color: iconColor }} />
        <span>{file.file_name}</span>
      </div>

      <div className="request-card__footer">
        <div className="request-card__meta" style={{ flex: 1 }}>
          <span>{timeAgo(file.created_at)}</span>
        </div>
        {isOwn && (
          <button
            type="button"
            className="my-docs__card-delete"
            onClick={(e) => { e.stopPropagation(); onDelete() }}
            aria-label="Verwijderen"
            title="Verwijderen"
          >
            <i className="fa-solid fa-trash" />
          </button>
        )}
      </div>
    </div>
  )
}

function RequestCard({ request, uploading, onUpload, onMarkReviewed, onDownload, onOpen }) {
  const sc = STATUS_CONFIG[request.status]
  const isOverdue = request.deadline && new Date(request.deadline) < new Date() && request.status === 'pending'

  return (
    <div className={`request-card ${isOverdue ? 'request-card--overdue' : ''}`} onClick={onOpen} role="button" tabIndex={0}>
      <div className="request-card__header">
        <span className="request-card__type" style={{ background: sc.bg, color: sc.color }}>
          {TYPE_LABELS[request.type] || request.type}
        </span>
        {request.deadline && (
          <span className={`request-card__deadline ${isOverdue ? 'request-card__deadline--overdue' : ''}`}>
            <i className="fa-solid fa-calendar" />
            {new Date(request.deadline).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}
          </span>
        )}
      </div>

      <h3 className="request-card__title">{request.title}</h3>
      {request.description && (
        <p className="request-card__desc">{request.description}</p>
      )}

      {request.attached_file && (
        <div className="request-card__attachment-preview">
          <i className={fileIcon(request.attached_file.file_type || request.attached_file.file_name)} style={{ color: fileIconColor(request.attached_file.file_type || request.attached_file.file_name) }} />
          <span>{request.attached_file.file_name}</span>
        </div>
      )}

      {request.response_file && (
        <div className="request-card__response">
          <i className="fa-solid fa-check" style={{ color: 'var(--accent-green, #3BD269)' }} />
          <span>Ingediend: {request.response_file.file_name}</span>
        </div>
      )}

      {isIdentityRequest(request) && <IdentityCheckInfo request={request} compact />}
      {request.status === 'pending' && request.type === 'upload_request' && !isIdentityRequest(request) && (
        <UploadNotice request={request} compact />
      )}

      <div className="request-card__footer">
        {request.status === 'pending' && !isIdentityRequest(request) && (request.type === 'upload_request' || request.type === 'sign_request') && (
          <button className="btn-primary btn-sm" onClick={e => { e.stopPropagation(); onUpload?.() }} disabled={uploading}>
            <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-upload'}`} />
            {uploading ? 'Uploaden...' : request.type === 'sign_request' ? 'Getekend uploaden' : 'Uploaden'}
          </button>
        )}
        {request.status === 'pending' && request.type === 'review_document' && (
          <button className="btn-primary btn-sm" onClick={e => { e.stopPropagation(); onMarkReviewed?.() }} disabled={uploading}>
            <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-check'}`} />
            {uploading ? 'Bezig...' : 'Gelezen'}
          </button>
        )}
        {request.status === 'submitted' && (
          <span className="request-card__status-badge" style={{ background: sc.bg, color: sc.color }}>
            <i className="fa-solid fa-clock" /> Wacht op beoordeling
          </span>
        )}
        <div className="request-card__meta">
          <span>{CATEGORY_LABELS[request.category] || request.category}</span>
          <span>{timeAgo(request.created_at)}</span>
        </div>
      </div>
    </div>
  )
}

// Uitleg bij het uploaden: wie het ziet, wanneer het weggaat, BSN afschermen.
function UploadNotice({ request, compact, section }) {
  const { project } = useProject()
  const variant = compact ? 'my-docs__privacy--compact' : section ? 'my-docs__privacy--section' : ''

  if (isSensitiveCategory(request?.category)) {
    const days = retentionDays(project)
    return (
      <div className={`my-docs__privacy ${variant}`} onClick={e => e.stopPropagation()}>
        <i className="fa-solid fa-shield-halved" />
        <ul>
          <li><strong>Wie ziet dit:</strong> <span>alleen de beoordelaars van je project. Andere teamleden en deelnemers zien het niet.</span></li>
          <li><strong>Bewaartermijn:</strong> <span>het bestand wordt automatisch verwijderd, uiterlijk {days} dagen na het uploaden en eerder zodra de beoordeling is vastgelegd. Alleen de uitkomst blijft bewaard.</span></li>
          <li><strong>BSN:</strong> <span>maak je burgerservicenummer onleesbaar voordat je uploadt.</span></li>
        </ul>
      </div>
    )
  }

  return (
    <div className={`my-docs__privacy ${variant}`} onClick={e => e.stopPropagation()}>
      <i className="fa-solid fa-shield-halved" />
      <ul>
        <li><strong>Wie ziet dit:</strong> <span>alleen de beoordelaars van je project. Andere teamleden en deelnemers zien het niet.</span></li>
        <li><strong>BSN:</strong> <span>staat je burgerservicenummer op het document, maak het dan onleesbaar voordat je uploadt.</span></li>
        <li><strong>Identiteitsbewijs:</strong> <span>upload geen paspoort, identiteitskaart of rijbewijs. Het team controleert die in een gesprek.</span></li>
      </ul>
    </div>
  )
}

// Identiteitscontrole: geen upload. De beoordelaar laat het bewijs tonen en
// legt alleen de uitkomst vast.
function IdentityCheckInfo({ request, compact }) {
  const done = request.type === 'identity_check' && request.status === 'approved'
  return (
    <div className={`my-docs__privacy ${compact ? 'my-docs__privacy--compact' : ''}`} onClick={e => e.stopPropagation()}>
      <i className="fa-solid fa-id-card" />
      {done ? (
        <ul>
          <li>
            <strong>Gecontroleerd{request.identity_checked_on ? ` op ${formatDateNl(request.identity_checked_on)}` : ''}:</strong>{' '}
            {identityDocumentLabel(request.identity_document_type).toLowerCase()}
            {request.identity_valid_until ? `, geldig tot ${formatDateNl(request.identity_valid_until)}` : ''}.
          </li>
          <li>Buuur bewaart alleen deze uitkomst. Er is geen kopie van je identiteitsbewijs opgeslagen.</li>
        </ul>
      ) : request.status === 'pending' ? (
        <ul>
          <li><strong>Je hoeft niets te uploaden.</strong> Een beoordelaar van je project maakt een afspraak met je, in een videogesprek of op locatie, en bekijkt daar je identiteitsbewijs.</li>
          <li>Buuur bewaart alleen de uitkomst: soort document, geldig tot, wie het heeft gecontroleerd en wanneer. Geen kopie, geen BSN, geen documentnummer.</li>
        </ul>
      ) : (
        <ul>
          <li>Een identiteitsbewijs wordt niet in Buuur opgeslagen. Neem contact op met het projectteam als je hier vragen over hebt.</li>
        </ul>
      )}
    </div>
  )
}

function RequestDetailModal({ request, uploading, onClose, onDownload, onUpload, onMarkReviewed }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <h2>{request.title}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="request-card__type" style={{ background: STATUS_CONFIG[request.status]?.bg, color: STATUS_CONFIG[request.status]?.color }}>
              {TYPE_LABELS[request.type] || request.type}
            </span>
            <span className="request-card__type" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
              {CATEGORY_LABELS[request.category] || request.category}
            </span>
            {request.status !== 'pending' && (
              <span className="request-card__type" style={{ background: STATUS_CONFIG[request.status]?.bg, color: STATUS_CONFIG[request.status]?.color }}>
                {STATUS_CONFIG[request.status]?.label}
              </span>
            )}
            {request.deadline && (
              <span style={{ fontSize: 'var(--type-caption)', color: new Date(request.deadline) < new Date() && request.status === 'pending' ? 'var(--accent-red)' : 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <i className="fa-solid fa-calendar" />
                {new Date(request.deadline).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}
              </span>
            )}
          </div>

          {request.description && (
            <p style={{ fontSize: 'var(--type-text)', lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap' }}>
              {request.description}
            </p>
          )}

          {request.attached_file && (
            <button
              className="request-card__attachment"
              onClick={() => onDownload(request.attached_file.id, request.attached_file.file_path, request.attached_file.file_name)}
            >
              <i className={fileIcon(request.attached_file.file_type || request.attached_file.file_name)} style={{ color: fileIconColor(request.attached_file.file_type || request.attached_file.file_name) }} />
              <span>{request.attached_file.file_name}</span>
              <span className="request-card__attachment-size">{formatFileSize(request.attached_file.file_size)}</span>
              <i className={`fa-solid ${isSensitiveCategory(request.attached_file.category) ? 'fa-eye' : 'fa-download'}`} />
            </button>
          )}

          {request.response_file && (
            <button
              className="request-card__attachment"
              style={{ background: 'rgba(59, 210, 105, 0.08)' }}
              onClick={() => onDownload(request.response_file.id, request.response_file.file_path, request.response_file.file_name)}
            >
              <i className="fa-solid fa-check" style={{ color: 'var(--accent-green, #3BD269)' }} />
              <span>Jouw inzending: {request.response_file.file_name}</span>
              <span className="request-card__attachment-size">{formatFileSize(request.response_file.file_size)}</span>
              <i className={`fa-solid ${isSensitiveCategory(request.response_file.category) ? 'fa-eye' : 'fa-download'}`} />
            </button>
          )}
          {request.response_file && isSensitiveCategory(request.response_file.category) && request.response_file.expires_at && (
            <p className="my-docs__privacy-note">
              Dit bestand wordt automatisch verwijderd op {formatDateNl(request.response_file.expires_at)}. De uitkomst van de beoordeling blijft bewaard.
            </p>
          )}
          {!request.response_file && request.type === 'upload_request' && isSensitiveCategory(request.category) && !isIdentityRequest(request)
            && (request.status === 'approved' || request.status === 'rejected') && (
            <p className="my-docs__privacy-note">
              Het bestand bij dit verzoek is verwijderd. Alleen de uitkomst van de beoordeling is bewaard.
            </p>
          )}

          {isIdentityRequest(request) && <IdentityCheckInfo request={request} />}
          {request.status === 'pending' && request.type === 'upload_request' && !isIdentityRequest(request) && (
            <UploadNotice request={request} />
          )}

          {request.status === 'submitted' && !request.response_file && request.type === 'review_document' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--type-text)', color: 'var(--accent-blue, #4A90D9)', padding: '10px 14px', background: 'rgba(var(--accent-blue-rgb), 0.08)', borderRadius: 8 }}>
              <i className="fa-solid fa-eye" />
              <span>Je hebt dit document als gelezen gemarkeerd</span>
            </div>
          )}

          {request.review_note && (
            <div style={{ fontSize: 'var(--type-text)', color: 'var(--text-secondary)', padding: '12px 16px', background: 'var(--bg-hover)', borderRadius: 8 }}>
              <strong>Opmerking:</strong> {request.review_note}
            </div>
          )}

          {request.status === 'pending' && !isIdentityRequest(request) && (request.type === 'upload_request' || request.type === 'sign_request') && (
            <button
              className="btn-primary"
              onClick={() => onUpload(request.id)}
              disabled={uploading}
            >
              <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-upload'}`} />
              {request.type === 'sign_request' ? 'Getekend uploaden' : 'Document uploaden'}
            </button>
          )}
          {request.status === 'pending' && request.type === 'review_document' && (
            <button
              className="btn-primary"
              onClick={() => onMarkReviewed(request.id)}
              disabled={uploading}
            >
              <i className={`fa-solid ${uploading ? 'fa-spinner fa-spin' : 'fa-check'}`} />
              {uploading ? 'Bezig...' : 'Markeer als gelezen'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function FileDetailModal({ file, isOwn, removalRequest, hasPendingRemoval, onClose, onDownload, onDelete, onRequestRemoval }) {
  const icon = fileIcon(file.file_type || file.file_name)
  const iconColor = fileIconColor(file.file_type || file.file_name)
  const isImage = file.file_type?.startsWith('image/')
  const isPdf = file.file_type === 'application/pdf' || file.file_name?.toLowerCase().endsWith('.pdf')
  const sensitive = isSensitiveCategory(file.category)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [previewError, setPreviewError] = useState(false)

  // Signed URL laden voor images/PDF's; anders geen preview. Bucket = private,
  // dus we hebben een tijdelijke URL nodig (5 min ruim genoeg voor kijken).
  useEffect(() => {
    if (!isImage && !isPdf) return
    let cancelled = false
    supabase.storage
      .from('member-files')
      .createSignedUrl(file.file_path, sensitive ? SENSITIVE_URL_SECONDS : 300)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data?.signedUrl) { setPreviewError(true); return }
        setPreviewUrl(data.signedUrl)
      })
    return () => { cancelled = true }
  }, [file.file_path, isImage, isPdf, sensitive])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="modal-header">
          <h2>{file.title}</h2>
          <div style={{ display: 'flex', gap: 2 }}>
            {isOwn && (
              <button className="modal-close my-docs__modal-delete" onClick={onDelete} aria-label="Verwijderen" title="Verwijderen">
                <i className="fa-solid fa-trash" />
              </button>
            )}
            <button className="modal-close" onClick={onClose} aria-label="Sluiten">
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        </div>
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="request-card__type" style={{ background: 'var(--accent-primary-light, rgba(var(--accent-blue-rgb), 0.12))', color: 'var(--accent-primary, #4A90D9)' }}>
              {CATEGORY_LABELS[file.category] || file.category || 'Document'}
            </span>
            {file.file_size > 0 && (
              <span style={{ fontSize: 'var(--type-caption)', color: 'var(--text-tertiary)' }}>{formatFileSize(file.file_size)}</span>
            )}
            <span style={{ fontSize: 'var(--type-caption)', color: 'var(--text-tertiary)' }}>{timeAgo(file.created_at)}</span>
          </div>

          {file.description && (
            <p style={{ fontSize: 'var(--type-text)', lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap' }}>
              {file.description}
            </p>
          )}

          {isImage && previewUrl && !previewError && (
            <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="my-docs__preview-image-link">
              <img src={previewUrl} alt={file.title} className="my-docs__preview-image" />
            </a>
          )}
          {isPdf && previewUrl && !previewError && !isNarrowScreen() && (
            <iframe
              src={previewUrl}
              title={file.title}
              className="my-docs__preview-pdf"
            />
          )}
          {isPdf && previewUrl && !previewError && isNarrowScreen() && (
            <button
              type="button"
              className="btn-secondary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => (sensitive ? viewSensitiveFile(file.file_path, 'member-files') : openProjectFile(file.file_path, 'member-files'))}
            >
              <i className="fa-solid fa-file-pdf" /> Bekijk PDF
            </button>
          )}
          {(isImage || isPdf) && !previewUrl && !previewError && (
            <div className="my-docs__preview-placeholder">
              <i className="fa-solid fa-spinner fa-spin" /> Voorbeeld laden...
            </div>
          )}

          <button
            className="request-card__attachment"
            onClick={() => onDownload(file.id, file.file_path, file.file_name)}
          >
            <i className={icon} style={{ color: iconColor }} />
            <span>{file.file_name}</span>
            {file.file_size > 0 && <span className="request-card__attachment-size">{formatFileSize(file.file_size)}</span>}
            <i className={`fa-solid ${sensitive ? 'fa-eye' : 'fa-download'}`} />
          </button>
          {sensitive && (
            <p className="my-docs__privacy-note">
              Alleen de beoordelaars van je project zien dit bestand.
              {file.expires_at ? ` Het wordt automatisch verwijderd op ${formatDateNl(file.expires_at)}.` : ''}
            </p>
          )}

          {/* Verwijderingsverzoek-flow voor team-uploaded files (AVG art. 17).
              Zelf-uploads krijgen de directe delete-knop bovenin. */}
          {!isOwn && removalRequest?.status === 'rejected' && (
            <div className="my-docs__removal-status my-docs__removal-status--rejected">
              <i className="fa-solid fa-circle-xmark" />
              <div>
                <strong>Verwijderingsverzoek afgewezen</strong>
                {removalRequest.decision_note && <div>{removalRequest.decision_note}</div>}
              </div>
            </div>
          )}
          {!isOwn && hasPendingRemoval && (
            <div className="my-docs__removal-status my-docs__removal-status--pending">
              <i className="fa-solid fa-hourglass-half" />
              <div>
                <strong>Verwijderingsverzoek loopt</strong>
                <div>Het projectteam beoordeelt je aanvraag.</div>
              </div>
            </div>
          )}
          {!isOwn && !hasPendingRemoval && (
            <button
              className="btn-secondary my-docs__removal-request-btn"
              onClick={onRequestRemoval}
              type="button"
            >
              <i className="fa-solid fa-trash-can" />
              Vraag verwijdering aan
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function RequestRemovalModal({ fileName, onClose, onSubmit }) {
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setSubmitting(true)
    try { await onSubmit(reason) } finally { setSubmitting(false) }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <h2>Verwijdering aanvragen</h2>
          <button className="modal-close" onClick={onClose} aria-label="Sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ margin: 0, fontSize: 'var(--type-text)', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Je vraagt het projectteam om <strong>{fileName}</strong> te verwijderen uit je dossier. Het team beoordeelt je verzoek en beslist. Je krijgt bericht zodra er een besluit is.
          </p>
          <div className="form-group">
            <label htmlFor="removal-reason">Reden <span style={{ color: 'var(--text-tertiary)', fontWeight: 'normal' }}>(optioneel)</span></label>
            <textarea
              id="removal-reason"
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Bijv. 'Dit document bevat verouderde persoonsgegevens'"
              rows={3}
              maxLength={500}
              autoFocus
            />
          </div>
          <div className="modal-actions" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>Annuleren</button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              <i className={`fa-solid ${submitting ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} />
              {submitting ? 'Versturen...' : 'Verzoek versturen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
