// Texts of the intro on a phone: a few cards to swipe through. A card with a
// `path` is only shown when that page is in the member's menu.
export const MEMBER_INTRO_CARDS = [
  {
    id: 'welkom', icon: 'fa-solid fa-house', nav: '',
    title: 'Alles van jullie groep op één plek',
    body: 'Praten, plannen, beslissen en bewaren. In een halve minuut zie je wat je hier kunt doen.',
  },
  {
    id: 'prikbord', icon: 'fa-solid fa-thumbtack', nav: 'community', path: 'community',
    title: 'Praat mee op het prikbord',
    body: 'Berichten, vragen en peilingen van de hele groep. Stel je voor en zie wat er leeft.',
  },
  {
    id: 'chat', icon: 'fa-solid fa-comments', nav: 'chat', path: 'chat',
    title: 'Leer je buren kennen',
    body: 'Bekijk wie er meedoet en stuur iemand een bericht, één op één of in een groep.',
  },
  {
    id: 'events', icon: 'fa-solid fa-calendar-check', nav: 'events', path: 'events',
    title: 'Mis geen bijeenkomst',
    body: 'Vergaderingen, kookavonden en klusdagen in één agenda. Met één tik laat je weten of je komt.',
  },
  {
    id: 'besluiten', icon: 'fa-solid fa-check-to-slot', nav: 'besluiten', path: 'besluiten',
    title: 'Beslis samen',
    body: 'Lees voorstellen, stel je vraag en stem mee. Wat is besloten, vind je altijd terug.',
  },
  {
    id: 'documenten', icon: 'fa-solid fa-folder-open', nav: 'documenten', path: 'documenten',
    title: 'Alles bij de hand',
    body: 'De documenten van het project in mappen, en een eigen dossier voor wat alleen jou aangaat.',
  },
  {
    id: 'klaar', icon: 'fa-solid fa-ellipsis', nav: '',
    title: 'Je vindt alles onderin',
    body: 'De balk onderin brengt je naar de onderdelen. De rest staat onder de drie puntjes.',
  },
]

export const MEMBER_INTRO_UI = { next: 'Volgende', done: 'Aan de slag', skip: 'Overslaan', label: 'Zo werkt buuur' }
