import { createContext, useContext, useState, useCallback } from 'react'
import ConfirmModal from './ConfirmModal'

const ConfirmContext = createContext(null)

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null)

  // confirm(message, { danger, confirmLabel }) resolves to true or false.
  // Renders the same window as ConfirmModal, so there is one confirm look.
  const confirm = useCallback((message, { danger = false, confirmLabel } = {}) => {
    return new Promise(resolve => {
      setState({ message, danger, confirmLabel: confirmLabel || (danger ? 'Verwijderen' : 'Bevestigen'), resolve })
    })
  }, [])

  function handleConfirm() {
    state?.resolve(true)
    setState(null)
  }

  function handleCancel() {
    state?.resolve(false)
    setState(null)
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <ConfirmModal
          message={state.message}
          confirmLabel={state.confirmLabel}
          danger={state.danger}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
        />
      )}
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext)
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider')
  return confirm
}
