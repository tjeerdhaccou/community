# Ontwerpgids buuur

Eén regel: **voor elke taak bestaat één bouwsteen, en die gebruik je.** Een label is overal hetzelfde label, een prullenbak overal dezelfde prullenbak. Bouw geen eigen variant; ontbreekt er iets, breid dan de bouwsteen uit en gebruik hem overal.

Deze gids zegt welke bouwsteen bij welke taak hoort. De tokens (kleuren, maten, tekstsoorten) staan in `CLEAN-DS-TOKENS.md`, de regels voor opbouw van een pagina in `CLAUDE.md`. `scripts/check-ui.mjs` bewaakt een deel van deze gids bij elke build en elke pull request.

## Uitgangspunten

1. **Rustig.** Geen uitleg waar het scherm voor zichzelf spreekt. Geen zin onder een paginatitel, geen lege tegels, geen kopje boven één ding.
2. **Kleur betekent iets.** Kleur is voor status, voor wat om actie vraagt en voor de hoofdknop. Rood is voor wat jij moet doen of wat weg gaat.
3. **Wat hetzelfde doet, ziet er hetzelfde uit.** Ook in de volgorde: bewerken, vastpinnen, verwijderen, sluiten.
4. **De telefoon eerst.** Alles moet met een duim kunnen; niets hangt af van aanwijzen met een muis.

## Bouwstenen

| Taak | Bouwsteen | Voorbeeld |
|---|---|---|
| Label of status (soort bericht, status van een besluit, rol van een lid) | `.feed-card__tag` met `style={{ background, color }}` uit de kleurtokens `var(--tag-<kleur>-bg)` en `var(--tag-<kleur>-text)` (blue, green, orange, pink, purple, red, yellow), of `tagStyle()` voor een projectkleur. Neutraal: `var(--bg-hover)` en `var(--text-secondary)`. In Fris is dit een gekleurd stipje met tekst. Geen icoon in het label. | `PostCard.jsx`, `StatusTag` in `Besluiten.jsx` |
| Knoppen op een geopende kaart of detailpagina (bewerken, vastpinnen, verwijderen, sluiten) | `.modal-detail-actions` met gewone `<button>`s: rond, 40 px, gevuld. Wat weg gaat krijgt `modal-detail-actions__danger`. Iconen: `fa-solid fa-pen`, `fa-thumbtack`, `fa-trash`, `fa-xmark`. Op een pagina in plaats van een venster: `.besluit-actions`. | `PostDetail.jsx`, `BesluitDetail.jsx` |
| Een kaart in een lijst | De hele kaart is aan te tikken en opent het ding (venster of pagina). Wat je erin kunt doen, doe je daar; de kaart klapt niet zelf uit. | `PostCard.jsx`, `Groepen.jsx` |
| Acties op een kaart in een lijst | Het menu met drie puntjes: `.feed-card__menu-btn`. Geen losse knopjes op de kaart. | `PostCard.jsx`, `UpdateCard.jsx` |
| Losse icoonknop in een formulier of werkbalk | `.btn-icon` | `Documents.jsx` |
| Eén item uit een lijstje halen | `.item-remove` (kruisje) | `EventDetail.jsx` |
| Terug naar de lijst, op een detailpagina | `.besluit-top` met `.besluit-back`: pijl en de naam van de lijst | `BesluitDetail.jsx`, `Tekenen.jsx` |
| Hoofdactie, tweede actie, iets weghalen | `.btn-primary`, `.btn-secondary`, `.btn-danger`; klein met `.btn-sm`, dat alleen de maat verandert. Nooit een `style` op een knop. | overal |
| Stille tekstknop | `.link-btn` (binnen Besluiten) of `.tekenen-link` | `BesluitDetail.jsx` |
| Wisselen tussen weergaven van één pagina | `.seg-tabs` met `.seg-tab` en `.seg-tab--active`; een aantal in `.seg-tab__count` (neutraal). Alleen tonen als er iets te kiezen valt. | `MyDocuments.jsx`, `Chat.jsx` |
| Filteren van een lijst | `CollapsibleTagFilter` of `.tag-filter` met `.tag-filter__pill`. Toon alleen filters waar iets achter zit, en alleen als er minstens twee zijn; het actieve filter blijft altijd staan. De knop voor alles heet "Alles". | `Community.jsx`, `Besluiten.jsx` |
| Aantal dat om actie vraagt | Rood, met `var(--notif-bg)` en `var(--notif-text)`: `.my-docs__count`, `.chat-conv__badge`, de tellers in het menu. | `MyDocuments.jsx` |
| Iets nieuws sinds de vorige keer | Een blauw bolletje zonder getal: `.sidebar-dot`, `.bottom-nav-dot`. Zie `useSidebarSignals.js`. | menu |
| Kopje boven een groep in een lijst | De rustige bijschriftstijl: `.besluiten-feed__label`, `.my-docs__section-title`, `.events-feed__group-label`. Geen icoon, geen kleur. | `Besluiten.jsx` |
| Een onderdeel dat een groot scherm nodig heeft (paginabouwer, aanmeldformulier bewerken) | Op de telefoon blijft het menu-item staan en toont de pagina `DesktopOnly`: één regel en de knop Link delen. Bepaal de schermmaat met `useIsNarrow()`. | `PageBuilder/index.jsx`, `Ledenwerving.jsx` |
| Lege staat | `.empty-inline` met een icoon en één korte regel: "Nog geen documenten". Geen uitleg wat je moet doen, geen punt. | `Besluiten.jsx` |
| Laden | "Laden..." (drie punten) in `.loading-inline`, of `Skeleton` | `Besluiten.jsx` |
| Verwijderen op een geopende kaart | De prullenbak staat er voor iedereen, zodat de kaart overal hetzelfde is. Mag je het niet zelf (niet de eigenaar en geen beheerder), dan opent `AskOwner`: wie je het kunt vragen, met foto en naam. | `EventDetail.jsx`, `PostDetail.jsx` |
| Bevestigen | `ConfirmModal`, of `useConfirm()` waar dat handiger is. Nooit `window.confirm`. Elke actie die meteen iets weghaalt of afsluit vraagt eerst om bevestiging. In een formulier dat je met een knop opslaat hoeft dat niet voor een veld dat je leegmaakt (logo, omslagfoto): opslaan is daar de bevestiging. | `Members.jsx` |
| Melding na een actie | `useToast()`: `toast.success`, `toast.error`. Nooit `alert()`. | `BesluitDetail.jsx` |
| Formulierveld | `.form-group` met `label` en het veld. Elk veld heeft een label; een los `<input>` zonder `.form-group` krijgt niet de opmaak van de rest. | `ProposalModal.jsx`, `DossierRequests` in `MemberProfile.jsx` |
| Venster om iets te maken of te bewerken | `.modal-card` met `.modal-header` en `.modal-close` | `PostModal.jsx` |
| Geopende kaart (bericht, event, verzoek) | Een venster met bovenin `.modal-detail-actions` en de titel als kop in de inhoud | `PostDetail.jsx`, `MyDocuments.jsx` |
| Rij voor een document of een verzoek | `.doc-row` met `__icon`, `__info`, `__title`, `__meta` en `__actions`; icoonacties op de rij met `.doc-row__btn` | `DocRow.jsx`, `MemberProfile.jsx` |
| Een kleur die uit de gegevens komt (kleurkeuze, projectkleur) | Geef de kleur door als eigen eigenschap (`--swatch`) en laat de klasse hem gebruiken; zie `swatchStyle()` in `PageBuilder/constants.js`. Voor een label: `tagStyle()`. | `PageBuilder/index.jsx` |
| Kaart of rij in een lijst | Een bestaande kaartklasse; een nieuwe voeg je toe aan de gedeelde regels voor rijen en tegels in `src/styles/fris.css`. Geen vaste hoogte, geen gekleurde zijrand. | `fris.css` |

## Lijsten en hover

- Eén scheiding per item: de stippellijn. Binnen een item staat geen tweede lijn; de balk met reacties onder een bericht hoort bij het bericht en heeft geen lijn erboven.
- Alleen compacte rijen hebben een hover-achtergrond: events, leden, documenten, de rijen op het dashboard. Een bericht of update is een groot blok met eigen knoppen en krijgt geen hover-achtergrond; de cursor laat zien dat je het kunt openen.
- De hover blijft tussen de lijnen. Een rij steekt `--row-inset` (12 px) buiten de tekstlijn, zodat de tekst niet tegen de rand van het grijs plakt. Met een muis (`@media (hover: hover)`) loopt de stippellijn even ver door, ook de lijn boven een lijst en de lijnen van de weekstrook. Op een aanraakscherm blijft de lijn op de paginarand.
- Hetzelfde ding ziet er overal hetzelfde uit: een event is op het prikbord, op Events en op het dashboard dezelfde rij met het datumblokje. Geen eigen vlak of kleur per pagina om iets te laten opvallen.
- Een nieuwe rij voeg je toe aan de lijsten onder "One left edge" en de hover-lijst in `src/styles/fris.css`, niet met eigen zijmarges of een eigen lijn.

## Tekst

- Nederlands, "je", zinnen beginnen met een hoofdletter en verder kleine letters.
- Geen gedachtestreepjes en geen uitroeptekens in systeemteksten. Geen emoji.
- Kort: een knop is een werkwoord ("Opslaan"), een lege staat een vaststelling ("Nog geen vragen").
- Geen uitlegzin onder een paginatitel. Een aantal of een status mag daar wel staan.
- Privacy- en toestemmingsteksten blijven staan, zo kort als kan.

## Werkwijze bij een nieuw scherm of onderdeel

1. Zoek in de tabel welke bouwstenen je nodig hebt en kijk in het voorbeeldbestand hoe ze worden gebruikt.
2. Kijk naar het scherm dat er het meest op lijkt en neem de opbouw over.
3. Schrijf geen nieuwe klasse voor iets wat in de tabel staat. Heb je echt iets nieuws nodig, voeg het dan toe aan deze gids en gebruik het overal waar dezelfde taak voorkomt.
4. Bekijk het resultaat op een telefoon, in Fris.
5. `node scripts/check-ui.mjs` moet slagen.

## De automatische controle

`scripts/check-ui.mjs` draait voor elke build (`prebuild`) en als controle "ontwerp" op elke pull request.

Streng, mag nergens voorkomen:
- `alert()` en `window.confirm()`;
- een klasse die door een bouwsteen is vervangen (de lijst `RETIRED_CLASSES` in het script);
- een gedachtestreepje in een tekst.

Met een basislijn (`scripts/ui-baseline.json`): een bestand mag niet meer afwijkingen krijgen dan het nu heeft.
- een uitroepteken in een tekst;
- een knop met kleur, rand of lettergrootte in een `style`;
- `rgba()` in de code in plaats van een kleurtoken.

Ruim je een bestand op, draai dan `node scripts/check-ui.mjs --update` zodat de basislijn mee omlaag gaat. Kan het echt niet anders, zet dan `ui-ok` met de reden in een commentaar op die regel.

Vervang je een eigen variant door een bouwsteen, zet de oude klasse dan in `RETIRED_CLASSES`, zodat hij niet terugkomt.

## Wat nog niet gelijk is

Bekend en nog te doen; maak het niet erger en ruim het op als je er toch bent.
- `NewProjectCard.jsx` heeft nog losse opmaak; het kan de klassen van de projectkaart (`.org-edit__*`) gebruiken.
- Het kruisje in een formuliervenster (`.modal-close`) is kleiner dan de ronde knoppen op een geopende kaart.
- Lege staten gebruiken naast `.empty-inline` nog een paar eigen klassen (`.feed-empty`, `.chat-convs__empty`, `.event-tab-empty`).
- De kopjes boven een groep hebben per scherm een eigen klassenaam met dezelfde stijl.
- De tabs in een geopend event (`.event-tabs`) zijn geen `.seg-tabs`.
