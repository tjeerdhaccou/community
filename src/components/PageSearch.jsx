// Phone only: the search button in a page's title row. It opens the global
// search in this same tap, so iOS can open the keyboard right away.
export default function PageSearch() {
  return (
    <button type="button" className="page-search-btn" aria-label="Zoeken"
      onClick={() => window.dispatchEvent(new CustomEvent('open-global-search'))}>
      <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
    </button>
  )
}
