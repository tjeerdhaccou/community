import { useState } from 'react'
import { SECTION_TYPES, COLOR_THEMES, getThemeSwatches, swatchStyle } from './constants'

/* --- Section Editor --- */
export default function SectionEditor({ section, index, total, colorTheme, projectMembers, onUpdate, onDelete, onMove, onImageUpload, onCarouselAdd, onCarouselRemove, onCardImageUpload, onConceptSave }) {
  const collapseKey = `pb-collapsed-${section.id}`
  const savedCollapse = sessionStorage.getItem(collapseKey)
  const [collapsed, setCollapsed] = useState(savedCollapse !== null ? savedCollapse === 'true' : true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function handleSave(e) {
    e.stopPropagation()
    setSaving(true)
    await onConceptSave?.()
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  function toggleCollapsed() {
    setCollapsed(c => {
      sessionStorage.setItem(collapseKey, String(!c))
      return !c
    })
  }

  const swatches = getThemeSwatches(colorTheme)
  const activeTheme = COLOR_THEMES[colorTheme] || COLOR_THEMES.clean
  const typeInfo = SECTION_TYPES.find(t => t.value === section.section_type) || SECTION_TYPES[0]

  return (
    <div className={`pb-block ${collapsed ? 'pb-block--collapsed' : ''}`}>
      <div className="pb-block__header" onClick={toggleCollapsed}>
        <div className="pb-block__title">
          <i className={typeInfo.icon} />
          <span className="pb-block__title-text">
            <strong>{typeInfo.label}</strong>
            {section.title && <span className="pb-block__title-sub">: {section.title}</span>}
          </span>
        </div>
        <div className="pb-block__actions" onClick={e => e.stopPropagation()}>
          <button type="button" className="btn-icon" onClick={() => onMove(index, -1)} disabled={index === 0} title="Omhoog" aria-label="Omhoog">
            <i className="fa-solid fa-arrow-up" />
          </button>
          <button type="button" className="btn-icon" onClick={() => onMove(index, 1)} disabled={index === total - 1} title="Omlaag" aria-label="Omlaag">
            <i className="fa-solid fa-arrow-down" />
          </button>
          <button type="button" className={`btn-icon ${saved ? 'btn-icon--success' : ''}`} onClick={handleSave} title="Concept opslaan" aria-label="Concept opslaan" disabled={saving}>
            <i className={saved ? 'fa-solid fa-check' : saving ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-floppy-disk'} />
          </button>
          <button type="button" className="btn-icon btn-icon--danger" onClick={() => onDelete(section.id)} title="Verwijderen" aria-label="Verwijderen">
            <i className="fa-solid fa-trash" />
          </button>
          <button type="button" className="btn-icon" onClick={e => { e.stopPropagation(); toggleCollapsed() }} title={collapsed ? 'Uitklappen' : 'Inklappen'} aria-label={collapsed ? 'Uitklappen' : 'Inklappen'} aria-expanded={!collapsed}>
            <i className={`fa-solid fa-chevron-${collapsed ? 'down' : 'up'}`} />
          </button>
        </div>
      </div>

      {!collapsed && <div className="pb-block__body">
        <div className="form-group pb-block__type">
          <label htmlFor={`pb-type-${section.id}`}>Soort sectie</label>
          <select
            id={`pb-type-${section.id}`}
            value={section.section_type}
            onChange={e => {
              const newType = e.target.value
              onUpdate(section.id, 'section_type', newType)
              if (newType === 'cards' && (section.images || []).filter(c => c && typeof c === 'object').length === 0) {
                onUpdate(section.id, 'images', [{ title: '', body: '' }])
              }
            }}
          >
            {SECTION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>

        {['text-image-left', 'text-image-right', 'text-only', 'footer'].includes(section.section_type) && (
          <div className="pb-block__fields">
            <div className="form-group">
              <label>Titel</label>
              <input type="text" value={section.title || ''} onChange={e => onUpdate(section.id, 'title', e.target.value)} placeholder="Titel van de sectie" />
            </div>
            <div className="form-group">
              <label>Tekst</label>
              <textarea value={section.body || ''} onChange={e => onUpdate(section.id, 'body', e.target.value)} rows={4} placeholder="Beschrijving, uitleg, visie..." />
            </div>
            {section.section_type === 'text-only' && (
              <div className="form-group">
                <label>Uitlijning</label>
                <div className="pb-choice">
                  {[
                    { value: 'left', icon: 'fa-solid fa-align-left', label: 'Links' },
                    { value: 'center', icon: 'fa-solid fa-align-center', label: 'Midden' },
                    { value: 'right', icon: 'fa-solid fa-align-right', label: 'Rechts' },
                  ].map(opt => {
                    const active = (section.text_align || 'left') === opt.value
                    return (
                      <button key={opt.value} type="button" className={`pb-choice__btn ${active ? 'pb-choice__btn--active' : ''}`} aria-pressed={active} title={opt.label} aria-label={opt.label} onClick={() => onUpdate(section.id, 'text_align', opt.value)}>
                        <i className={opt.icon} />
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            {section.section_type === 'text-only' && (
              <div className="form-group">
                <label>Tekstgrootte</label>
                <div className="pb-choice">
                  <button
                    type="button"
                    className={`pb-choice__btn ${(section.text_size || 'normal') === 'normal' ? 'pb-choice__btn--active' : ''}`}
                    aria-pressed={(section.text_size || 'normal') === 'normal'}
                    onClick={() => onUpdate(section.id, 'text_size', 'normal')}
                  >
                    <span className="pb-choice__aa">Aa</span> Normaal
                  </button>
                  <button
                    type="button"
                    className={`pb-choice__btn ${section.text_size === 'large' ? 'pb-choice__btn--active' : ''}`}
                    aria-pressed={section.text_size === 'large'}
                    onClick={() => onUpdate(section.id, 'text_size', 'large')}
                  >
                    <span className="pb-choice__aa pb-choice__aa--large">Aa</span> Groot
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {['text-image-left', 'text-image-right', 'image-full'].includes(section.section_type) && (
          <div className="form-group pb-block__media">
            <label>Afbeelding</label>
            {section.image_url ? (
              <div className="pb-block__img-container">
                <img src={section.image_url} alt="" className="pb-block__img-preview" />
                <div className="pb-block__img-actions">
                  <label className="btn-secondary btn-sm">
                    <i className="fa-solid fa-refresh" /> Vervangen
                    <input type="file" accept="image/*" onChange={e => onImageUpload(section.id, e)} hidden />
                  </label>
                  <button type="button" className="btn-icon btn-icon--danger" onClick={() => onUpdate(section.id, 'image_url', null)} title="Afbeelding verwijderen" aria-label="Afbeelding verwijderen">
                    <i className="fa-solid fa-trash" />
                  </button>
                </div>
              </div>
            ) : (
              <label className="pb-block__img-upload">
                <i className="fa-solid fa-cloud-arrow-up" />
                <span>Afbeelding uploaden</span>
                <input type="file" accept="image/*" onChange={e => onImageUpload(section.id, e)} hidden />
              </label>
            )}
          </div>
        )}

        {section.section_type === 'image-carousel' && (
          <div className="form-group pb-block__carousel-editor">
            <label>Afbeeldingen ({(section.images || []).length})</label>
            <div className="pb-carousel-grid">
              {(section.images || []).map((url, imgIdx) => (
                <div key={imgIdx} className="pb-carousel-grid__item">
                  <img src={url} alt="" />
                  <button type="button" className="item-remove pb-img-remove" onClick={() => onCarouselRemove(section.id, imgIdx)} aria-label="Afbeelding verwijderen">
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
              <label className="pb-carousel-grid__add" title="Afbeelding toevoegen">
                <i className="fa-solid fa-plus" />
                <input type="file" accept="image/*" onChange={e => onCarouselAdd(section.id, e)} hidden />
              </label>
            </div>
          </div>
        )}

        {section.section_type === 'updates' && (
          <div className="pb-block__auto-info">
            <i className="fa-solid fa-magic" />
            <p>Dit blok toont automatisch het laatste openbare nieuws van je project.</p>
          </div>
        )}

        {section.section_type === 'agenda' && (
          <div className="pb-block__auto-info">
            <i className="fa-solid fa-calendar-check" />
            <p>Dit blok toont automatisch het eerstvolgende openbare event van je project.</p>
          </div>
        )}

        {section.section_type === 'footer' && (
          <div className="pb-block__auto-info">
            <i className="fa-solid fa-grip-lines" />
            <p>Slotsectie van de pagina, handig voor contactgegevens, adres of een afsluittekst.</p>
          </div>
        )}
        {section.section_type === 'footer' && (
          <div className="pb-block__fields">
            <div className="form-group">
              <label>Knoptekst (optioneel)</label>
              <input type="text" value={section.cta_label || ''} onChange={e => onUpdate(section.id, 'cta_label', e.target.value)} placeholder="Bijv. Neem contact op" />
            </div>
            {section.cta_label && (
              <>
                <div className="form-group">
                  <label>Link van de knop</label>
                  <input type="url" value={section.cta_url || ''} onChange={e => onUpdate(section.id, 'cta_url', e.target.value)} placeholder="https://..." />
                </div>
                <div className="form-group">
                  <label>Knopkleur</label>
                  <div className="pb-swatches">
                    {swatches.map(({ key, color, label }) => (
                      <button key={key} type="button"
                        className={`pb-swatch ${(section.cta_btn_color || null) === (key === 'white' ? null : color) ? 'pb-swatch--active' : ''}`}
                        style={swatchStyle(color)} title={label} aria-label={label}
                        onClick={() => onUpdate(section.id, 'cta_btn_color', key === 'white' ? null : color)}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {section.section_type === 'members' && (
          <div className="pb-block__fields">
            <div className="form-group">
              <label>Titel</label>
              <input type="text" value={section.title || ''} onChange={e => onUpdate(section.id, 'title', e.target.value)} placeholder="Bijv. Ons team" />
            </div>
            <div className="form-group">
              <label>Introtekst</label>
              <input type="text" value={section.body || ''} onChange={e => onUpdate(section.id, 'body', e.target.value)} placeholder="Bijv. 47 mensen bouwen samen aan dit project" />
            </div>
            <div className="form-group">
              <label>Uitgelichte leden</label>
              <div className="pb-members-picker">
                {(projectMembers || []).map(m => {
                  const featured = (section.images || []).filter(x => x && typeof x === 'object')
                  const isSelected = featured.some(f => f.profile_id === m.profile_id)
                  return (
                    <button
                      key={m.profile_id}
                      type="button"
                      className={`pb-member-chip ${isSelected ? 'pb-member-chip--selected' : ''}`}
                      onClick={() => {
                        const current = (section.images || []).filter(x => x && typeof x === 'object')
                        if (isSelected) {
                          onUpdate(section.id, 'images', current.filter(f => f.profile_id !== m.profile_id))
                        } else {
                          onUpdate(section.id, 'images', [...current, {
                            profile_id: m.profile_id,
                            name: m.profile?.full_name || '',
                            avatar_url: m.profile?.avatar_url || null,
                            label: '',
                          }])
                        }
                      }}
                    >
                      {m.profile?.avatar_url
                        ? <img src={m.profile.avatar_url} alt="" className="pb-member-chip__avatar" />
                        : <span className="pb-member-chip__initials">{(m.profile?.full_name || '?').charAt(0)}</span>
                      }
                      <span>{m.profile?.full_name || 'Onbekend'}</span>
                      {isSelected && <i className="fa-solid fa-check pb-member-chip__check" />}
                    </button>
                  )
                })}
                {(projectMembers || []).length === 0 && (
                  <p className="form-hint">Geen leden gevonden.</p>
                )}
              </div>
            </div>
            {/* Per-member label */}
            {((section.images || []).filter(x => x && typeof x === 'object')).length > 0 && (
              <div className="form-group">
                <label>Omschrijving per lid (optioneel)</label>
                <div className="pb-member-labels">
                  {(section.images || []).filter(x => x && typeof x === 'object').map((m, i) => (
                    <div key={m.profile_id} className="pb-member-label-row">
                      {m.avatar_url
                        ? <img src={m.avatar_url} alt="" className="pb-member-chip__avatar" />
                        : <span className="pb-member-chip__initials">{(m.name || '?').charAt(0)}</span>
                      }
                      <span className="pb-member-label-row__name">{m.name}</span>
                      <input
                        type="text"
                        value={m.label || ''}
                        placeholder="Rol of omschrijving"
                        aria-label={`Omschrijving van ${m.name}`}
                        onChange={e => {
                          const updated = [...(section.images || []).filter(x => x && typeof x === 'object')]
                          updated[i] = { ...updated[i], label: e.target.value }
                          onUpdate(section.id, 'images', updated)
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {section.section_type === 'cards' && (
          <div className="pb-block__fields">
            <div className="form-group">
              <label>Titel (optioneel)</label>
              <input
                type="text"
                value={section.title || ''}
                onChange={e => onUpdate(section.id, 'title', e.target.value)}
                placeholder="Bijv. Onze voordelen"
              />
            </div>
            <div className="form-group">
              <label>Aantal kolommen</label>
              <div className="pb-choice">
                {[2, 3, 4].map(n => (
                  <button
                    key={n}
                    type="button"
                    className={`pb-choice__btn ${(section.card_columns || 3) === n ? 'pb-choice__btn--active' : ''}`}
                    aria-pressed={(section.card_columns || 3) === n}
                    onClick={() => onUpdate(section.id, 'card_columns', n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="pb-cards-list">
              {((section.images || []).filter(c => c && typeof c === 'object')).map((card, i) => (
                <div key={i} className="pb-card-editor">
                  <div className="pb-card-editor__header">
                    <span>Kaart {i + 1}</span>
                    <button
                      type="button"
                      className="item-remove"
                      aria-label="Kaart verwijderen"
                      onClick={() => {
                        const updated = (section.images || []).filter((_, idx) => idx !== i)
                        onUpdate(section.id, 'images', updated)
                      }}
                    >
                      <i className="fa-solid fa-xmark" />
                    </button>
                  </div>
                  {/* Card image */}
                  <div className="pb-card-editor__image-row">
                    {card.image_url ? (
                      <div className="pb-card-editor__img-wrap">
                        <img src={card.image_url} alt="" />
                        <button type="button" className="item-remove pb-img-remove" aria-label="Afbeelding verwijderen" onClick={() => {
                          const updated = [...(section.images || [])]
                          updated[i] = { ...updated[i], image_url: null }
                          onUpdate(section.id, 'images', updated)
                        }}>
                          <i className="fa-solid fa-xmark" />
                        </button>
                      </div>
                    ) : (
                      <label className="pb-card-editor__img-upload">
                        <i className="fa-solid fa-image" /> Afbeelding toevoegen
                        <input type="file" accept="image/*" onChange={e => onCardImageUpload(section.id, i, e)} hidden />
                      </label>
                    )}
                  </div>
                  {/* Card color */}
                  <div className="form-group">
                    <label>Kaartkleur</label>
                    <div className="pb-swatches">
                      {swatches.map(({ key, color, label }) => (
                        <button
                          key={key}
                          type="button"
                          className={`pb-swatch ${(card.bg_color || null) === (key === 'white' ? null : color) ? 'pb-swatch--active' : ''}`}
                          style={swatchStyle(color)}
                          title={label}
                          aria-label={label}
                          onClick={() => {
                            const updated = [...(section.images || [])]
                            updated[i] = { ...updated[i], bg_color: key === 'white' ? null : color }
                            onUpdate(section.id, 'images', updated)
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="form-group">
                    <label>Titel</label>
                    <input
                      type="text"
                      value={card.title || ''}
                      onChange={e => {
                        const updated = [...(section.images || [])]
                        updated[i] = { ...updated[i], title: e.target.value }
                        onUpdate(section.id, 'images', updated)
                      }}
                    />
                  </div>
                  <div className="form-group">
                    <label>Tekst</label>
                    <textarea
                      value={card.body || ''}
                      rows={3}
                      onChange={e => {
                        const updated = [...(section.images || [])]
                        updated[i] = { ...updated[i], body: e.target.value }
                        onUpdate(section.id, 'images', updated)
                      }}
                    />
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => onUpdate(section.id, 'images', [...(section.images || []).filter(c => c && typeof c === 'object'), { title: '', body: '' }])}
              >
                <i className="fa-solid fa-plus" /> Kaart toevoegen
              </button>
            </div>
          </div>
        )}
      </div>}

      {!collapsed && <div className="pb-block__footer">
          <div className="pb-block__style-row">
            <div className="form-group">
              <label>Achtergrond</label>
              <div className="pb-swatches">
                {swatches.map(({ key, color, label }) => (
                  <button
                    key={key}
                    type="button"
                    className={`pb-swatch ${(section.bg_color || null) === (key === 'white' ? null : color) ? 'pb-swatch--active' : ''}`}
                    style={swatchStyle(color)}
                    title={label}
                    aria-label={label}
                    onClick={() => onUpdate(section.id, 'bg_color', key === 'white' ? null : color)}
                  />
                ))}
              </div>
            </div>
            <div className="form-group">
              <label>Tekstkleur</label>
              <div className="pb-choice">
                <button
                  type="button"
                  className={`pb-choice__btn ${(section.text_color || 'dark') === 'dark' ? 'pb-choice__btn--active' : ''}`}
                  aria-pressed={(section.text_color || 'dark') === 'dark'}
                  onClick={() => onUpdate(section.id, 'text_color', 'dark')}
                >
                  <span className="pb-choice__dot" style={swatchStyle(activeTheme.text)} /> Donker
                </button>
                <button
                  type="button"
                  className={`pb-choice__btn ${section.text_color === 'light' ? 'pb-choice__btn--active' : ''}`}
                  aria-pressed={section.text_color === 'light'}
                  onClick={() => onUpdate(section.id, 'text_color', 'light')}
                >
                  <span className="pb-choice__dot pb-choice__dot--light" /> Licht
                </button>
              </div>
            </div>
          </div>
        </div>}
    </div>
  )
}
