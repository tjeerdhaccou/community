import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { fileIcon, fileIconColor, formatFileSize } from '../lib/constants'

function Thumb({ file }) {
  const isImage = file.type?.startsWith('image/')
  const isVideo = file.type?.startsWith('video/')
  const [url, setUrl] = useState(null)
  const [broken, setBroken] = useState(false)
  // Created and revoked in one effect, so a remount (StrictMode) never keeps a
  // revoked URL.
  useEffect(() => {
    if (!isImage && !isVideo) return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file, isImage, isVideo])

  if (url && !broken && isImage) {
    return <img className="file-pick__thumb" src={url} alt="" onError={() => setBroken(true)} />
  }
  if (url && !broken && isVideo) {
    return (
      <span className="file-pick__thumb file-pick__thumb--video">
        <video src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setBroken(true)} />
        <i className="fa-solid fa-play" />
      </span>
    )
  }
  return (
    <span className="file-pick__thumb file-pick__thumb--icon">
      <i className={isVideo ? 'fa-solid fa-file-video' : fileIcon(file.type)} style={{ color: fileIconColor(file.type) }} />
    </span>
  )
}

/**
 * Review step between picking files and uploading them. The native picker
 * (on iOS especially) cannot be cancelled once something is tapped, so nothing
 * is uploaded until the user confirms here. Controlled: the caller keeps the
 * picked files and opens its own file input for onPickMore.
 */
export default function FilePickSheet({
  files,
  onChange,
  onCancel,
  onConfirm,
  onPickMore,
  multiple = true,
  busy = false,
  title,
  confirmLabel = 'Toevoegen',
  children,
}) {
  useEffect(() => {
    // Capture phase on window, so Escape closes only this sheet and not the
    // modal it was opened from.
    function onKey(e) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (!busy) onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onCancel])

  const count = files.length
  const heading = title || (multiple ? 'Bestanden toevoegen' : 'Bestand toevoegen')

  return createPortal(
    <div className="modal-overlay file-pick-overlay" onClick={e => { e.stopPropagation(); if (!busy) onCancel() }}>
      <div className="modal-card modal-card--pick" role="dialog" aria-label={heading} onClick={e => e.stopPropagation()}>
        <div className="file-pick__head">
          <h3>{heading}</h3>
          <button type="button" className="file-pick__close" onClick={onCancel} disabled={busy} aria-label="Sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <div className="file-pick__body">
          {count === 0 ? (
            <p className="file-pick__empty">Geen bestand gekozen</p>
          ) : (
            <ul className="file-pick__list">
              {files.map((f, i) => (
                <li key={`${f.name}-${f.size}-${f.lastModified}-${i}`} className="file-pick__item">
                  <Thumb file={f} />
                  <div className="file-pick__info">
                    <span className="file-pick__name">{f.name}</span>
                    <span className="file-pick__size">{formatFileSize(f.size)}</span>
                  </div>
                  <button
                    type="button"
                    className="file-pick__remove"
                    onClick={() => onChange(files.filter((_, j) => j !== i))}
                    disabled={busy}
                    aria-label={`${f.name} weghalen`}
                  >
                    <i className="fa-solid fa-xmark" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {children}

          {onPickMore && (
            <button type="button" className="file-pick__more" onClick={onPickMore} disabled={busy}>
              <i className={`fa-solid ${multiple ? 'fa-plus' : 'fa-arrow-right-arrow-left'}`} />
              {multiple ? (count ? 'Nog een kiezen' : 'Bestand kiezen') : (count ? 'Ander bestand kiezen' : 'Bestand kiezen')}
            </button>
          )}
        </div>

        <div className="file-pick__actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Annuleren</button>
          <button type="button" className="btn-primary" onClick={() => onConfirm(files)} disabled={busy || count === 0}>
            {busy ? 'Bezig met uploaden...' : (multiple && count > 1 ? `${confirmLabel} (${count})` : confirmLabel)}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
