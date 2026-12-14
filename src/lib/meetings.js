// Meetings ("vergaderingen"): an event with an agenda, documents, minutes,
// decisions and actions. Mirrors can_manage_meeting() in migration 136.
import { canDo } from './permissions'

export const MEETING_TYPES = ['alv', 'bouwvergadering', 'overleg']

export function isMeeting(event) {
  return MEETING_TYPES.includes(event?.event_type)
}

/** Short name for who holds the meeting: "ALV", the group, or the type. */
export function meetingLabel(event) {
  if (event?.event_type === 'alv') return 'ALV'
  if (event?.workgroup?.name) return event.workgroup.name
  if (event?.event_type === 'bouwvergadering') return 'Bouwvergadering'
  return 'Overleg'
}

/**
 * Can this user create or edit this meeting? Moderators always; board members
 * for an ALV; group members for their group's meeting.
 */
export function canManageMeeting(role, event, myWorkgroups = []) {
  if (canDo(role, 'create_meeting')) return true
  if (!canDo(role, 'use_member_chat')) return false // member level
  if (event?.event_type === 'alv') return myWorkgroups.some(w => w.is_board)
  return !!event?.workgroup_id && myWorkgroups.some(w => w.id === event.workgroup_id)
}

/**
 * The organiser choices in the form: ALV (moderators and board members) and
 * the groups you may hold a meeting for (moderators: every group).
 */
export function organiserChoices(role, myWorkgroups = [], allWorkgroups = []) {
  const mod = canDo(role, 'create_meeting')
  const choices = []
  if (mod || myWorkgroups.some(w => w.is_board)) choices.push({ key: 'alv', label: 'ALV', event_type: 'alv', workgroup_id: null })
  if (mod) choices.push({ key: 'bouwvergadering', label: 'Bouwvergadering', event_type: 'bouwvergadering', workgroup_id: null })
  const groups = mod ? allWorkgroups : (canDo(role, 'use_member_chat') ? myWorkgroups : [])
  for (const g of groups) {
    choices.push({ key: g.id, label: g.name, event_type: 'overleg', workgroup_id: g.id })
  }
  return choices
}

/** Same kind of meeting: the same group, or both an ALV. */
export function sameSeries(a, b) {
  if (a.workgroup_id || b.workgroup_id) return a.workgroup_id === b.workgroup_id
  return a.event_type === b.event_type
}

/** The organiser choice that matches an existing meeting. */
export function organiserKey(event) {
  if (!event) return null
  if (event.workgroup_id) return event.workgroup_id
  return event.event_type
}
