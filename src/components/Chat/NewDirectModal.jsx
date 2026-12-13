import MemberPicker from './MemberPicker'
import { useBodyScrollLock } from '../../lib/scrollLock'

/**
 * New conversation: search, start a group (when allowed), or pick a member to
 * start (or reopen) a one-to-one conversation. One window instead of a small
 * menu first, so the members are in view straight away.
 */
export default function NewDirectModal({ excludeIds = [], onPick, onClose, onNewGroup }) {
  useBodyScrollLock(true)
  return (
    <div className="modal-overlay modal-overlay--sheet" onClick={onClose}>
      <div className="modal-card modal-card--chat" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="newdirect-title">
        <div className="modal-header">
          <h2 id="newdirect-title">Nieuw gesprek</h2>
          <button className="modal-close" onClick={onClose} aria-label="Sluiten"><i className="fa-solid fa-xmark" aria-hidden="true" /></button>
        </div>
        <div className="modal-form">
          <MemberPicker
            mode="single"
            excludeIds={excludeIds}
            onPick={onPick}
            actions={onNewGroup && (
              <>
                <button type="button" className="mpick__row mpick__row--action" onClick={onNewGroup}>
                  <span className="mpick__action-ic"><i className="fa-solid fa-user-group" aria-hidden="true" /></span>
                  <span className="mpick__name">Nieuwe groep</span>
                  <i className="fa-solid fa-chevron-right mpick__action-chev" aria-hidden="true" />
                </button>
                <div className="mpick__heading">Leden</div>
              </>
            )}
          />
          <p className="chat-modal__hint">Bestaat er al een gesprek met iemand, dan open je dat. Beheerders kunnen jullie berichten niet lezen.</p>
        </div>
      </div>
    </div>
  )
}
