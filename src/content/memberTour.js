// Texts of the tour for members of a real project: "Zo werkt buuur".
// Same shape as content/demoTour.js. A step is only shown when its page is in
// the member's menu (module on, role allows it); `adminOnly` steps come last
// and only for admins.

const HEADER = '.view-header'

export const MEMBER_TOUR_STEPS = [
  {
    id: 'dashboard', icon: 'fa-solid fa-house', path: '',
    target: `.fris-week || .dash-card || ${HEADER}`,
    title: 'Je startscherm',
    brief: 'Hier zie je in één oogopslag wat er speelt: je week, nieuwe berichten en wat er van je wordt gevraagd.',
    go: 'Laat zien',
    tip: 'Dit is je startscherm. Wat nieuw is of op jou wacht, staat hier.',
  },
  {
    id: 'prikbord', icon: 'fa-solid fa-thumbtack', path: 'community',
    target: `.feed-list > * || ${HEADER}`,
    title: 'Prikbord',
    brief: 'Het prikbord is van de hele groep: berichten, vragen, peilingen en nieuws van het projectteam.',
    go: 'Naar het prikbord',
    tip: 'Tik op een bericht om te reageren. Met de plusknop plaats je er zelf een.',
  },
  {
    id: 'chat', icon: 'fa-solid fa-comments', path: 'chat',
    target: `.chat-conv || .chat-convs || .chat-list__title || ${HEADER}`,
    title: 'Chat',
    brief: 'Stuur een lid een bericht of praat mee in een groep.',
    go: 'Naar de chat',
    tip: 'Je gesprekken staan hier. Met de plusknop begin je een nieuw gesprek of een groep.',
  },
  {
    id: 'events', icon: 'fa-solid fa-calendar-check', path: 'events',
    target: `[data-tour="event-card"] || ${HEADER}`,
    title: 'Events',
    brief: 'Bijeenkomsten en vergaderingen staan in de agenda. Je laat met één tik weten of je komt.',
    go: 'Naar de events',
    tip: 'Open een event om je aan te melden en te zien wie er komt.',
  },
  {
    id: 'besluiten', icon: 'fa-solid fa-check-to-slot', path: 'besluiten',
    target: `.proposal-card || .seg-tabs || ${HEADER}`,
    title: 'Besluiten',
    brief: 'Voorstellen waar de groep over beslist. Je leest de toelichting, stelt een vraag en reageert.',
    go: 'Naar de besluiten',
    tip: 'Open een voorstel om te reageren. Wat is besloten, vind je terug in de besluitenlijst.',
  },
  {
    id: 'documenten', icon: 'fa-solid fa-folder-open', path: 'documenten',
    target: `[data-tour="docs-maps"] || ${HEADER}`,
    title: 'Projectdossier',
    brief: 'De documenten van het project, geordend in mappen.',
    go: 'Naar het projectdossier',
    tip: 'Open een map om de documenten te bekijken.',
  },
  {
    id: 'mijn-dossier', icon: 'fa-solid fa-file-shield', path: 'mijn-dossier',
    target: `.seg-tabs || ${HEADER}`,
    title: 'Mijn dossier',
    brief: 'Alleen voor jou: wat het projectteam van je vraagt, zoals een document aanleveren of tekenen.',
    go: 'Naar mijn dossier',
    tip: 'Verzoeken van het projectteam en je eigen documenten staan hier.',
  },
  {
    id: 'leden', icon: 'fa-solid fa-users', path: 'members',
    target: `.member-row || ${HEADER}`,
    title: 'Leden',
    brief: 'Wie er in de groep zit. Tik op iemand om het profiel te bekijken of een bericht te sturen.',
    go: 'Naar de leden',
    tip: 'Dit zijn je medeleden. Tik op een naam voor het profiel.',
  },
  {
    id: 'profiel', icon: 'fa-solid fa-circle-user', path: 'profile',
    target: `.profile-progress || ${HEADER}`,
    title: 'Je profiel',
    brief: 'Met een foto en een paar regels over jezelf weten de anderen wie je bent.',
    go: 'Naar mijn profiel',
    tip: 'Voeg een foto toe en vertel kort iets over jezelf.',
  },
  // ---- admins ----
  {
    id: 'uitnodigen', icon: 'fa-solid fa-user-plus', path: 'members', adminOnly: true,
    target: `.view-header .btn-primary || ${HEADER}`,
    title: 'Leden uitnodigen',
    brief: 'Als beheerder nodig je leden uit met een persoonlijke uitnodiging of een open link.',
    go: 'Laat zien',
    tip: 'Met deze knop nodig je iemand uit.',
  },
  {
    id: 'groepen', icon: 'fa-solid fa-people-group', path: 'organisatie', adminOnly: true,
    target: `.group-card || ${HEADER}`,
    title: 'Groepen',
    brief: 'Deel leden in groepen in, zoals een commissie. Een groep kan een eigen chat en eigen documenten hebben.',
    go: 'Naar de groepen',
    tip: 'Tik op een groep om leden toe te voegen. Met de plusknop maak je een nieuwe.',
  },
  {
    id: 'instellingen', icon: 'fa-solid fa-gear', path: 'settings', adminOnly: true,
    target: `.settings-section || ${HEADER}`,
    title: 'Projectinstellingen',
    brief: 'Naam, logo en kleur van jullie groep, en welke onderdelen aan staan.',
    go: 'Naar de instellingen',
    tip: 'Hier pas je aan hoe jullie groep heet en eruitziet.',
  },
]

export const MEMBER_TOUR_FINISH = {
  kicker: 'Rondleiding afgerond',
  title: 'Je weet de weg',
  body: 'Je kunt de rondleiding altijd opnieuw starten bij Instellingen.',
  tertiary: 'Sluiten',
}

export const MEMBER_TOUR_UI = {
  label: 'Rondleiding',
  lastDone: 'Laatste stap afgerond',
  next: 'Volgende stap',
  finish: 'Afronden',
  skip: 'Overslaan',
  close: 'Sluiten',
  resume: 'Verder met de rondleiding',
  restart: 'Opnieuw beginnen',
  stop: 'Stoppen',
  fallback: 'Kijk rustig rond op deze pagina.',
}
