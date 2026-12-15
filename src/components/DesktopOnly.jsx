import { useToast } from './Toast'

/**
 * Shown on a phone in place of a tool that needs a large screen (the page
 * builder, editing the intake form). The menu item and the page stay where
 * they are, so an admin knows the tool exists; the button sends the link to
 * another device.
 */
export default function DesktopOnly() {
  const toast = useToast()

  async function shareLink() {
    const url = window.location.href
    try {
      if (navigator.share) { await navigator.share({ url }); return }
      await navigator.clipboard.writeText(url)
      toast.success('Link gekopieerd')
    } catch (err) {
      // Closing the share sheet is not an error.
      if (err?.name !== 'AbortError') toast.error('Link delen lukt niet')
    }
  }

  return (
    <div className="empty-inline">
      <i className="fa-solid fa-display" />
      <p>Dit doe je op een computer</p>
      <button type="button" className="btn-secondary" onClick={shareLink}>
        <i className="fa-solid fa-arrow-up-from-bracket" /> Link delen
      </button>
    </div>
  )
}
