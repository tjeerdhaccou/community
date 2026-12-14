import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'

const short = d => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })

/** Dashboard block: open actions from meetings that are yours. */
export default function MyActions({ projectId, onOpenMeeting, onHead }) {
  const { user } = useAuth()
  const [items, setItems] = useState([])

  useEffect(() => {
    if (!projectId || !user?.id) return
    supabase
      .from('action_items')
      .select('id, text, due_date, is_done, meeting:meetings!inner(id, title, project_id)')
      .eq('assignee_id', user.id)
      .eq('is_done', false)
      .eq('meeting.project_id', projectId)
      .order('due_date', { ascending: true, nullsFirst: false })
      .then(({ data }) => setItems(data || []))
  }, [projectId, user?.id])

  async function done(id) {
    const { error } = await supabase.from('action_items').update({ is_done: true }).eq('id', id)
    if (!error) setItems(prev => prev.filter(a => a.id !== id))
  }

  if (!items.length) return null
  const today = new Date(new Date().toDateString())

  return (
    <section className="dash-list__sec">
      <button type="button" className="dash-list__head" onClick={onHead}>
        Mijn acties <i className="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
      <div className="mtg-list my-actions">
        {items.map(a => (
          <div key={a.id} className="mtg-action">
            <button type="button" className="mtg-check" onClick={() => done(a.id)} aria-label="Afvinken" />
            <button type="button" className="mtg-row__main my-actions__open" onClick={() => onOpenMeeting(a.meeting.id)}>
              <span>{a.text}</span>
              <span className="mtg-action__meta">
                {a.due_date && <span className={new Date(a.due_date) < today ? 'mtg-late' : ''}>{short(a.due_date)}</span>}
                <span className="mtg-from">{a.meeting.title}</span>
              </span>
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
