import { canDo } from './permissions'

/**
 * Eén bron voor de projectnavigatie: de sidebar (desktop) en de onderbalk +
 * "Meer"-sheet (mobiel) lezen allebei hieruit, zodat zichtbaarheid (rol,
 * module-toggles, professional-only) nooit uit de pas loopt.
 */
export const NAV_SECTIONS = [
  {
    items: [
      { to: '', icon: 'fa-solid fa-house', color: 'var(--clean-inbox, #4A90D9)', bubble: 'navy', label: 'Dashboard', shortLabel: 'Home', end: true },
    ]
  },
  {
    // Persoonlijke acties bovenaan — dit is voor het lid de belangrijkste hub
    // (tekenverzoeken, documentverzoeken, klaargezette bestanden) en verdient
    // 1-click bereikbaarheid, niet weggemoffeld als tab in Documenten.
    label: 'Voor jou',
    items: [
      { to: 'mijn-dossier', icon: 'fa-solid fa-file-shield', color: 'var(--nav-dossier, #2BAFA0)', bubble: 'navy', label: 'Mijn dossier', shortLabel: 'Dossier', membersOnly: true, feature: 'dossier' },
      // Chat: support + ledenchat (1-op-1 en thema-groepen) op één pagina.
      { to: 'chat', icon: 'fa-solid fa-comments', color: 'var(--clean-anytime, #3BD269)', bubble: 'green', label: 'Chat' },
    ]
  },
  {
    label: 'Actueel',
    items: [
      // One page for member posts (board) and messages from the project team
      // (updates). Shown when either module is on; someone who cannot read the
      // board (an advisor) gets team messages only, and the item says so.
      {
        to: 'community', icon: 'fa-solid fa-thumbtack', color: 'var(--nav-prikbord, #F09020)', bubble: 'green', label: 'Prikbord',
        visible: (ctx) => canReadBoard(ctx) || ctx.featureEnabled('updates'),
        labelFor: (ctx) => (canReadBoard(ctx) ? 'Prikbord' : 'Projectnieuws'),
      },
      { to: 'events', icon: 'fa-solid fa-calendar-check', color: 'var(--clean-upcoming, #F09020)', bubble: 'amber', label: 'Events', feature: 'events' },
    ]
  },
  {
    label: 'Project',
    items: [
      { to: 'roadmap', icon: 'fa-solid fa-road', color: 'var(--nav-roadmap, #5B6BD6)', bubble: 'periwinkle', label: 'Roadmap', action: 'view_roadmap', membersOnly: true, feature: 'roadmap' },
      // Besluitvorming: opt-in-module (features.decisions === true), leesbaar vanaf aspirant.
      { to: 'besluiten', icon: 'fa-solid fa-check-to-slot', color: 'var(--nav-besluiten, #2B8FD9)', bubble: 'navy', label: 'Besluiten', action: 'view_internal_updates', membersOnly: true, feature: 'decisions' },
      // Library only: projectdocumenten + adviseur-documenten. Eigen bestanden
      // staan onder "Mijn dossier".
      { to: 'documenten', icon: 'fa-solid fa-folder-open', color: 'var(--nav-documenten, #9B59B6)', bubble: 'pink', label: 'Projectdossier', membersOnly: true },
    ]
  },
  {
    label: 'Community',
    items: [
      // Leden bundelt de ledenlijst + ledenwerving (werving-tab alleen voor moderators+).
      { to: 'members', icon: 'fa-solid fa-users', color: 'var(--nav-leden, #F23578)', bubble: 'peach', label: 'Leden', action: 'view_members_list', feature: 'members' },
      // Organisatie bundelt Team (adviseurs) + Groepen/commissies.
      {
        to: 'organisatie', icon: 'fa-solid fa-people-group', color: 'var(--nav-organisatie, #C9A96E)', bubble: 'navy', label: 'Organisatie',
        // The menu says what the page says: with one tab it carries that tab's
        // title, only with both it is the umbrella name (see views/Organisatie.jsx).
        labelFor: (ctx) => {
          const team = canDo(ctx.role, 'view_team') && ctx.featureEnabled('team')
          const groepen = canDo(ctx.role, 'manage_workgroups')
          return team && groepen ? 'Organisatie' : team ? 'Adviseursteam' : 'Groepen'
        },
        visible: (ctx) => (canDo(ctx.role, 'view_team') && ctx.featureEnabled('team')) || canDo(ctx.role, 'manage_workgroups'),
      },
    ]
  },
  {
    label: 'Beheer',
    collapsible: true,
    items: [
      { to: 'aan-de-slag', icon: 'fa-solid fa-rocket', color: 'var(--accent-green, #3BD269)', bubble: 'green', label: 'Aan de slag', adminOnly: true, visible: (ctx) => ctx.role === 'admin' && ctx.onboardingActive },
      { to: 'page-builder', icon: 'fa-solid fa-wand-magic-sparkles', color: 'var(--accent-purple, #7B5EA7)', bubble: 'teal', label: 'Paginabouwer', adminOnly: true, feature: 'page_builder' },
      { to: 'settings', icon: 'fa-solid fa-gear', color: 'var(--text-tertiary)', bubble: 'neutral', label: 'Projectinstellingen', adminOnly: true },
    ]
  },
]

/** Account staat niet in de sidebar (daar zit het in het gebruikersmenu), wel in de mobiele "Meer"-sheet. */
export const ACCOUNT_ITEM = { to: 'profile', icon: 'fa-solid fa-circle-user', color: 'var(--text-tertiary)', bubble: 'neutral', label: 'Mijn profiel' }
export const MY_SETTINGS_ITEM = { to: 'instellingen', icon: 'fa-solid fa-sliders', color: 'var(--text-tertiary)', bubble: 'neutral', label: 'Instellingen' }

/**
 * Volgorde van voorkeur voor de vaste plekken in de onderbalk (mobiel). De
 * eerste vier zichtbare items komen in de balk, de rest onder "Meer". Chat
 * staat hoog: dat is waar leden het vaakst terugkomen.
 */
export const MOBILE_PRIMARY_ORDER = ['', 'chat', 'community', 'events', 'mijn-dossier', 'members']

/** Zelfde regels als de sidebar: rol, professional-only, admin-only, module-toggles, custom `visible`. */
const canReadBoard = (ctx) => ctx.featureEnabled('board') && canDo(ctx.role, 'read_board') && ctx.role !== 'professional'

/** The item with its label for this user (labelFor), otherwise unchanged. */
export function resolveNavItem(item, ctx) {
  return item.labelFor ? { ...item, label: item.labelFor(ctx) } : item
}

export function isNavItemVisible(item, ctx) {
  const { role, featureEnabled, onboardingActive } = ctx
  if (item.visible) return item.visible({ role, featureEnabled, onboardingActive })
  if (item.membersOnly && role === 'professional') return false
  if (item.adminOnly && role !== 'admin') return false
  if (item.action && !canDo(role, item.action)) return false
  // Uitgezette modules zijn voor iederéén verborgen, ook voor admins.
  if (item.feature && !featureEnabled(item.feature)) return false
  return true
}

/** Alle zichtbare items, plat, in sidebar-volgorde. */
export function visibleNavItems(ctx) {
  return NAV_SECTIONS.flatMap((s) => s.items.filter((i) => isNavItemVisible(i, ctx)))
}

/**
 * Kleur van een nav-item, voor onderdelen elders (dashboardtegels, kaartkoppen)
 * die hetzelfde concept tonen. Zo is "Leden" overal dezelfde tint, en volgt het
 * dashboard automatisch de structuurkleur zodra een project branding heeft:
 * --nav-icon-brand wint, anders de eigen tint van het item.
 */
export function navColor(to) {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (item.to === to) return `var(--nav-icon-brand, ${item.color})`
    }
  }
  return 'var(--nav-icon-brand, var(--text-tertiary))'
}
