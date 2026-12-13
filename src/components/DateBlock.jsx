const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

/**
 * The date of an event: month above, day large, in a soft red tile. One block
 * for every place an event is shown (Events, the board, the event window), so
 * they look the same everywhere.
 */
export default function DateBlock({ date, size = 'md' }) {
  const d = new Date(date)
  return (
    <span className={`date-block date-block--${size}`} aria-label={d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}>
      <small>{MONTHS[d.getMonth()]}</small>
      <b>{d.getDate()}</b>
    </span>
  )
}
