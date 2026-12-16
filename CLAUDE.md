# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start dev server on http://localhost:5190
npm run build        # Production build (outputs to dist/)
npm run preview      # Preview production build
```

No test runner or linter configured.

## Tech Stack

- React 19 + Vite 6 (port 5190, strict)
- Supabase (Frankfurt region) — Auth, Database, Storage, Realtime
- Font Awesome 6 icons
- CSS variables from Clean DS tokens (no CSS-in-JS, no Tailwind)
- All UI text is in Dutch

## Architecture

### Subdomain Routing (App.jsx)

The app uses a hybrid path + subdomain routing system. `SubdomainRouter` is the entry point:

1. **No subdomain** (`buuur.nl`) — Path-based routing:
   - Public: `/login`, `/intake/:projectId`, `/project/:slug`, `/auth/callback`
   - Org-level: `/org/:orgSlug`, `/org/:orgSlug/settings`
   - Project-level: `/p/:slug/updates`, `/p/:slug/community`, etc.

2. **Project subdomain** (`vlinderhaven.buuur.nl`) — `SubdomainLookup` does a DB query to check if slug matches a project. Routes directly to project views without `/p/:slug` prefix.

3. **Org subdomain** (`commoncity.buuur.nl`) — `SubdomainLookup` checks if slug matches an org. Redirects to `/admin` for the org dashboard.

`SubdomainLookup` queries both `projects` and `organizations` tables by slug to determine which type.

### Cross-Subdomain Auth

localStorage is domain-scoped, so Supabase sessions don't transfer between subdomains. Two mechanisms solve this:

**OAuth flow** (Google login from subdomain):
1. `signInWithGoogle()` in `src/lib/auth.js` saves return URL in a cookie on `.buuur.nl` (shared across all subdomains)
2. OAuth always redirects to main domain (`buuur.nl/auth/callback`)
3. `AuthCallback` reads cookie, gets session tokens, redirects to subdomain via: `olga.buuur.nl/auth/callback#access_token=...&refresh_token=...&returnPath=/`
4. Subdomain's `AuthCallback` calls `supabase.auth.setSession()` to restore session

**Direct navigation** (clicking project card in org dashboard):
- Use `navigateToSubdomain(targetUrl)` from `src/lib/subdomain.js`
- Gets current session tokens and passes them via URL hash to target subdomain's `/auth/callback`
- **Never use `window.location.href` or `navigate()` for cross-subdomain links** — always use `navigateToSubdomain()`

### Subdomain-Aware URL Helpers

Always use these helpers from `src/lib/subdomain.js` instead of hardcoding URLs:

- `getProjectBaseUrl(project)` — Returns `https://slug.buuur.nl` if custom_domain set, else `https://buuur.nl/p/slug`
- `getIntakeUrl(project)` — Returns `https://slug.buuur.nl/intake` or `https://buuur.nl/intake/:id`
- `getPublicSiteUrl(project)` — Returns `https://slug.buuur.nl/public` or `https://buuur.nl/project/:slug`
- `navigateToSubdomain(url)` — Cross-subdomain navigation with session transfer

### Contexts

- **AuthContext** — User session, profile, memberships, orgMemberships, `isPlatformAdmin`, `isOrgAdmin`, `primaryOrgSlug`. Provides `reload()` to refresh after changes.
- **ProjectContext** — Current project, membership, computed `role`. Auto-creates admin membership for org admins on first visit. Wraps all `/p/:slug/*` routes.
- **ThemeContext** — Light/dark mode with per-project branding colors.

### Role Hierarchy

```
interested(-1) → guest(0) → professional(1) → aspirant(2) → member(3) → moderator(4) → admin(5)
```

- `professional`: Team-only role for adviseurs — sees Dashboard, Updates (public only), Events, Documents (adviseur tag), Team
- `aspirant`: Prospective member — sees most content, no moderation
- `moderator`: Can publish updates, manage intake, invite members, moderate board
- `admin`: Full project control (settings, roles, branding, phases)
- **Org admins** get implicit admin access to all org projects. `ProjectContext` auto-creates a physical admin membership on first visit, and `has_membership()` SQL function has an OR clause for org admin access.

Permission checks: `canDo(role, action)` in `src/lib/permissions.js`. Actions map to minimum role levels.

### Data Hooks Pattern

All hooks in `src/hooks/` follow this structure:

```javascript
export function useX() {
  const { project } = useProject()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => { /* supabase query */ }, [project?.id])

  useEffect(() => { fetch() }, [fetch])               // initial fetch
  useEffect(() => { /* realtime subscription */ }, []) // live updates

  async function create(data) { /* insert + throw friendlyError on fail */ }
  async function update(id, data) { /* update */ }
  async function remove(id) { /* delete */ }

  return { items, loading, create, update, remove }
}
```

Key conventions:
- Fetch errors: `logger.error()` only (don't throw — let UI show empty state)
- CRUD errors: `logger.error()` + `throw new Error(friendlyError(error))` — callers show toast
- Realtime: subscribe to Supabase channel, call `fetch()` on changes, cleanup on unmount

### Error Handling

- `src/lib/logger.js` — Wraps console in dev, sends to Sentry in prod. `friendlyError(err)` maps Supabase errors to Dutch user messages.
- `src/components/ErrorBoundary.jsx` — Wraps entire app, catches React render errors.
- Toast system via `useToast()` context — call `toast.error(message)` or `toast.success(message)`.

### File Uploads

`src/lib/storage.js`:
- `uploadImage(file, bucket)` — Compresses to max 1200px JPEG, uploads to Supabase Storage
- `uploadFile(file, bucket)` — Validates extension whitelist + 10MB size limit
- Buckets: `post-images`, `project-files`, `avatars`

### Domain Automation

`supabase/functions/setup-project-domain/index.ts` — Edge function called when a project is created:
1. Adds CNAME record to TransIP DNS (`slug.buuur.nl → cname.vercel-dns.com.`)
2. Registers domain in Vercel project (auto SSL)
3. Updates `projects.custom_domain` in database

Triggered from `NewProjectCard.jsx` after project insert. Requires Supabase secrets: `TRANSIP_PRIVATE_KEY`, `TRANSIP_LOGIN`, `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `MAIN_DOMAIN`.

### App op het beginscherm (PWA)

De community-app is installeerbaar als app; er is geen versie in de App Store of Google Play.

- **Manifest**: `public/manifest.webmanifest` is de standaard ("buuur"). Op het eigen adres van een project (`<slug>.buuur.nl`) zet `applyAppIdentity(project)` (`src/lib/appIdentity.js`, aangeroepen in `SubdomainLookup`) de manifest-link op `/api/manifest?name=&color=` (Vercel-functie `api/manifest.js`, zonder database), zodat de app naar het project heet; `api/icon.js` geeft het icoon als svg in de projectkleur. iOS leest naam en icoon uit de meta-tags, die dezelfde functie bijwerkt. Op `buuur.nl/p/<slug>` delen alle projecten één adres en blijft het "buuur".
- **Service worker** (`public/sw.js`, alleen in productie geregistreerd): Web Push, klik op een melding en het offline-scherm (`public/offline.html`, het enige dat gecachet wordt; alleen bij paginanavigatie zonder netwerk). Bewust geen asset-caching.
- **Installeren**: `src/lib/install.js` vangt `beforeinstallprompt` op (`installState()`: installed, prompt, ios of none). `src/components/AppInstall.jsx` heeft de kaart op het dashboard (`InstallCard`: alleen op telefoon of tablet, wegklikken geldt dertig dagen; draait de app al, dan nodigt hij uit om meldingen aan te zetten) en het blok in het profiel (`AppSettings`: installeren en meldingen op dit apparaat aan of uit).
- **Push**: abonnementen in `push_subscriptions` (`src/lib/push.js`). Chatberichten gaan via de trigger op `chat_messages` naar de edge function `chat-push`. Alle andere meldingen: elke nieuwe rij in `notifications` gaat via de statement-trigger `notifications_notify_push` (migratie 134) naar de edge function `notification-push`, die de voorkeuren uit het profiel volgt zoals de e-mail (Alles: altijd, Vermeldingen: alleen persoonlijk gericht, Uit of vakantiemodus: niets) en per melding hooguit één push stuurt. Een nieuwe soort melding doet dus vanzelf mee; zet hem wel in `PREF_COLUMN` (en zo nodig `DIRECT` of `NO_PUSH`) in die functie. Supportberichten staan niet in `notifications`: een antwoord van het team gaat via de trigger `support_messages_notify_push` (migratie 135) naar de edge function `support-push`, alleen team → lid, niet bij vakantiemodus en niet voor light-groepen (die hebben geen supportchat; om dezelfde reden telt `useSidebarSignals` supportberichten daar niet mee). Alle drie de functies zijn gedeployed met `--no-verify-jwt` en gebruiken de secrets `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY`.

### Supabase / RLS

- All tables have RLS enabled with policies using helper functions: `is_platform_admin()`, `has_membership(project_id, min_role)`, `is_org_admin(org_id)`
- `has_membership()` grants org admins implicit access via OR clause (no physical membership row needed)
- Migrations are in `supabase/migrations/` — apply via the Supabase MCP (`apply_migration` on project `czgsqmbejsmcjusigwhp` = "Community", eu-central-1). Fallback: SQL Editor.

## Design System: Clean DS

All styling MUST follow the Clean Design System. Full token reference: `CLEAN-DS-TOKENS.md`.

**Read `docs/ontwerp.md` before building or changing any screen.** It lists the one building block to use for each job (label, icon button, tabs, filter, count, empty state, confirm, toast, back link) and the text rules. Never add a one-off variant of something in that table. `scripts/check-ui.mjs` enforces part of it on every build and pull request (`npm run check:ui`; `--update` lowers the baseline after a clean-up).

Core rules:
- **Shadows over borders** — cards defined by shadow depth, NEVER visible borders
- **Color is earned** — only for status, data, active nav, CTAs. Never decorative.
- **Max 3 accent colors per view**
- **Whitespace is intentional** — don't fill it
- Always use CSS variables (`var(--token-name)`), never hardcoded values
- Hover: `translateY(-1px)` + shadow lift, 150ms. No hover on mobile.
- Tags: 14% opacity background, darker text (see CLEAN-DS-TOKENS.md)
- Modal detail actions: top-right corner, round 40px filled icon buttons (`.modal-detail-actions`), close always rightmost
- All create/edit modals: `max-width: 720px`
- Danger buttons: `--accent-red`, never pink
- **Text system**: every piece of text is one of five kinds, set with tokens from `src/styles/clean-tokens.css`: page title (serif), title (`--type-title`, bold), text (`--type-text`, regular, `--text-primary`), caption (`--type-caption`, semibold, `--text-tertiary`; a hint that runs as a sentence is regular) and label (tags, badges, counters: `--fs-10` … `--fs-12`, unchanged). Controls use `--type-control`. Desktop 16/15/13/14 px, phones (`max-width: 768px`) 18/17/15/16 px. Three weights only (`--weight-regular`, `--weight-semibold`, `--weight-bold`; no 500 or 800), one grey (`--text-secondary`, `--text-tertiary` and `--text-faint` are the same colour), no `text-transform: uppercase` except the day labels in the week strip, no letter-spacing on text. Never hardcode a font size, weight or grey. Font Awesome icons inherit the weight of their parent: below 600 is the outline face, 600 and up the filled one; where an icon must stay outline inside semibold text, pin `font-weight: 400` on the icon (see the end of `src/styles/fris.css`; the sidebar switches to 900 on the active item). The legacy tokens `--text-body`, `--text-small`, `--text-heading` and friends are aliases of the type tokens.
- **Phone top of page**: on phones (`max-width: 768px`) the top bar with search, theme switch and notifications is hidden; the page title and its primary button start at the top. The three are items in the More sheet (`BottomNav.jsx`), which opens them with the window events `open-global-search` and `open-notifications`; `NotificationBell` stays mounted and reports its unread count with `notifications-unread`. An explanation under a page title gets `view-header__subtitle--uitleg` and is hidden on phones; counts and status lines keep the plain `view-header__subtitle`.
- **Page build-up**: every page starts with its title (`.view-header` with an `h1`, the main button next to it), then any tabs, then the content; the title is the name of the menu item. A page with top tabs (`Leden.jsx`, `Organisatie.jsx`) renders the title itself and passes `embedded` and `actionsEl` to its views, which then skip their own `h1` and put their main button in the wrapper's title row with `HeaderAction` (`components/HeaderAction.jsx`). The chat has its title only on phones (`.chat-list__title`).
- **One left edge (always)**: on every page all content lines up with the page title: list rows, date blocks, avatars, photos, headings and the dotted lines between rows (16px from the screen edge on a phone). Rows never get their own side padding. A row that needs room for a hover background is added to the list under "One left edge" at the end of `src/styles/fris.css`: it reaches out by `--row-inset` and pads back in by the same amount, and its divider is drawn inset by `::after`. A box with a visible background (a card, a tile, a white group) puts its box edge on that line and may indent its own content. Check a new screen by measuring: every row's content starts at the title's x.
- **Unsaved changes**: a page with a form that is saved with a button reports its fields with `useUnsavedChanges(values, loadTick, save)` (`src/lib/unsaved.jsx`); `loadTick` is a counter the page raises in the effect that fills the fields from the database and after a successful save, and `save` resolves to true when storing worked. The menus (`Sidebar`, `BottomNav`) navigate with `useGuardedNavigate()`, which asks first: Opslaan, Niet opslaan or Verder bewerken. Closing or reloading the tab gets the browser's own warning; the browser's back button is not intercepted. In use on Mijn profiel and Instellingen.
- **Support: groep of Buuur-support**: every support conversation has `support_conversations.channel`, `org` (default, the group or its advisor answers) or `platform` (Buuur-support, app problems). The member picks it in the widget when starting a new question; an org admin or moderator can forward from buuur-admin (RPC `support_forward_to_platform`), which adds a `kind = 'forwarded'` event (`sender_role = 'system'`, members never see it). New messages in `platform` conversations go to Slack via the queue `support_slack_queue` and the edge function `support-slack` (cron, secret `SLACK_SUPPORT_WEBHOOK_URL`), without message text or member name. The org's email digest skips `platform` conversations. Migration 143, details in `SUPPORT_CHAT_SPEC.md` §11.
- **Groepschat**: a chat group with `chat_threads.workgroup_id` belongs to a group (`workgroups`). An admin turns it on in buuur-admin (RPC `chat_enable_for_workgroup`); DB triggers keep its participants equal to the group's members (only those who pass `chat_member_ok`, so no guests), keep its title equal to the group name and archive it when the group is deleted. The database refuses leaving, adding or removing participants by hand; `GroupInfoModal` hides those actions and the name and visibility fields for such a chat (migration 138).
- **Prikbord (board) is one page for all messages**: `views/Community.jsx` lists member posts (`posts`, module `board`), messages from the project team (`updates`, module `updates`, reachable with the filter Update) and a card for each upcoming event, pinned first and then newest first. The two kinds keep their own tables, hooks (`usePosts`, `useUpdates`), cards and rights; nothing was migrated. One button Nieuw bericht; who may also publish as the team gets the switch Aan de groep / Als projectteam in the window (`topSlot` on `PostModal` and `UpdateModal`). The page is open when either module is on (`BoardRoute` in `App.jsx`); someone who cannot read the board (an advisor) sees public team messages only and the menu item and title say Projectnieuws. The old address `/updates` redirects to `/community?filter=team` and keeps `?item=<id>`. Phone bottom bar: Home, Chat, Prikbord, Events (`MOBILE_PRIMARY_ORDER`).
- **Tiles (fris-look)**: one style everywhere — white surface + 1px `--border-default` outline, no resting shadow; clickable tiles lift on hover (`translateY(-1px)` + `--shadow-md`). Shared rule lives in `src/styles/fris.css`; add new tile classes there.
- **Never a colored side stripe** (`border-left` / `inset 3px 0 0` in an accent color) on tiles, cards, toasts or list items. Show status with a tag or text color instead.

## Conventions

- Components in `src/components/`, views in `src/views/`, hooks in `src/hooks/`
- Shared constants (roles, tag colors, time formatting) in `src/lib/constants.js`
- All new views: add to max-width list in `index.css`
- `safeStorage.js` for localStorage (try/catch for private browsing)
- Confirm destructive actions with `ConfirmModal` before executing
- Cross-subdomain links: always use `navigateToSubdomain()`, never `window.location.href`
- Project URLs: always use `getProjectBaseUrl()` / `getIntakeUrl()` / `getPublicSiteUrl()`
- Org URLs: use `primaryOrgSlug` from AuthContext, never raw UUIDs
