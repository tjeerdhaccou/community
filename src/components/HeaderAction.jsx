import { createPortal } from 'react-dom'

/**
 * The main button of a page. On its own page it sits next to the title. Inside a
 * page with top tabs (Leden, Organisatie) the title belongs to the wrapper, so
 * the button is rendered into the wrapper's title row (actionsEl) instead.
 */
export default function HeaderAction({ embedded, actionsEl, children }) {
  if (!embedded) return children || null
  return actionsEl ? createPortal(children, actionsEl) : null
}
