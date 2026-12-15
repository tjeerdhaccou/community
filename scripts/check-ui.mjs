#!/usr/bin/env node
/**
 * Keeps the interface consistent: one building block per job, see
 * docs/ontwerp.md. Runs before every build and on every pull request.
 *
 * Two kinds of rules:
 *
 *   strict    nothing in the code breaks the rule today, so any hit fails.
 *   baseline  old code still breaks the rule. The number of hits per file is
 *             stored in scripts/ui-baseline.json; a file may not get more
 *             hits than it has there. Clean a file up and lower its number
 *             with `node scripts/check-ui.mjs --update`.
 *
 * Escape hatch: put `ui-ok` in a comment on the same line, with the reason.
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')
const BASELINE_FILE = join(ROOT, 'scripts', 'ui-baseline.json')
const UPDATE = process.argv.includes('--update')

/** Files whose text is not interface text: legal documents, demo content, marketing copy. */
const TEXT_EXEMPT = [
  /^src\/views\/PrivacyPolicy\.jsx$/,
  /^src\/views\/legal\//,
  /^src\/content\//,
  /^src\/lib\/demo/,
  /^src\/data\//,
]

/** One-off classes that were replaced by a shared building block. */
const RETIRED_CLASSES = [
  ['btn-primary--danger', '.btn-danger'],
  ['btn-secondary--danger', '.btn-danger'],
  ['btn-sm--danger', '.btn-danger.btn-sm'],
  ['besluiten-tag', '.feed-card__tag'],
  ['update-tag', '.feed-card__tag'],
  ['update-detail__tag', '.feed-card__tag'],
  ['update-card__pinned-badge', '.feed-card__pinned'],
  ['update-card__quick-btn', 'the card menu (.feed-card__menu-btn)'],
  ['invite-role-badge', '.feed-card__tag'],
  ['mp-tag', '.feed-card__tag'],
  ['pro-badge', '.feed-card__tag'],
  ['request-card__type', '.feed-card__tag'],
  ['request-card__status-badge', '.feed-card__tag'],
  ['doc-row__badge', '.feed-card__tag'],
  ['my-docs__filter-btn', '.tag-filter__pill'],
  ['my-docs__card-delete', '.modal-detail-actions in the opened card'],
  ['my-docs__modal-delete', '.modal-detail-actions'],
  ['grp-tabs', '.seg-tabs'],
  ['chat-tabs__count', '.seg-tab__count'],
  ['confirm-dialog', 'ConfirmModal'],
  ['tag-filter__count', '.seg-tab__count on a tab, .my-docs__count for an action'],
  ['wg-card', '.group-card'],
  ['pb-text-color-btn', '.pb-choice__btn'],
  ['pb-text-size-btn', '.pb-choice__btn'],
  ['pb-columns-btn', '.pb-choice__btn'],
  ['page-builder__empty', '.empty-inline'],
  ['member-dossier__file', '.doc-row'],
  ['org-admin-row__role', '.feed-card__tag'],
]

const RULES = [
  {
    id: 'browsermelding',
    strict: true,
    files: /\.(jsx|js)$/,
    why: 'Gebruik useToast voor een melding en ConfirmModal of useConfirm voor een bevestiging.',
    // A bare confirm( is the one from useConfirm, which is fine.
    test: (line) => /(^|[^.\w])alert\(/.test(line) || /window\.(alert|confirm)\(/.test(line),
  },
  {
    id: 'vervallen-klasse',
    strict: true,
    files: /\.(jsx|js|css)$/,
    why: 'Deze eigen variant is vervangen door een gedeelde bouwsteen.',
    test: (line, file) => {
      const css = file.endsWith('.css')
      // In code only where classes are set, so an id or a variable with the same name is fine.
      if (!css && !/className|classList/.test(line)) return false
      for (const [cls, use] of RETIRED_CLASSES) {
        const re = css ? new RegExp(`\\.${cls}(?![\\w-])`) : new RegExp(`(^|[^\\w-])${cls}(?![\\w-])`)
        if (re.test(line)) return `${cls} → ${use}`
      }
      return false
    },
  },
  {
    id: 'gedachtestreepje',
    strict: true,
    files: /\.(jsx|js)$/,
    text: true,
    why: 'Geen gedachtestreepje in een tekst: gebruik een punt, komma of dubbele punt.',
    test: (line) => /—/.test(line),
  },
  {
    id: 'uitroepteken',
    files: /\.(jsx|js)$/,
    text: true,
    why: 'Geen uitroepteken in een systeemtekst.',
    // A letter, then "!", then the end of a word: not `!==`, `!x` or `!important`.
    test: (line) => /[a-zà-ÿ]!(?=[\s'"`<)]|$)/i.test(line),
  },
  {
    id: 'knop-met-losse-opmaak',
    files: /\.jsx$/,
    why: 'Een knop krijgt zijn uiterlijk van .btn-primary, .btn-secondary, .btn-danger (met .btn-sm) of een icoonknop, niet van een style-attribuut.',
    test: (line) => /<button\b[^>]*\bstyle=\{\{[^}]*\b(color|background|backgroundColor|border|fontSize|borderRadius)\b/.test(line),
  },
  {
    id: 'kleur-in-opmaak',
    files: /\.jsx$/,
    why: 'Gebruik een kleurtoken (var(--tag-…), var(--accent-…)) in plaats van rgba() in de code.',
    // A colour as the fallback inside var(--token, …) is the wanted pattern.
    test: (line) => /rgba?\(\s*\d/.test(line.replace(/var\(\s*--[^()]*(\([^()]*\))?[^()]*\)/g, 'var(--x)')),
  },
]

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

/** Blank out comments, keeping line numbers, so a rule only sees code and text. */
function withoutComments(text, isCss) {
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  let out = text.replace(/\/\*[\s\S]*?\*\//g, blank)
  if (!isCss) out = out.replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, pre) => pre + ' '.repeat(m.length - pre.length))
  return out
}

const hits = {} // rule id -> file -> [{ line, text, note }]
for (const full of walk(SRC)) {
  const file = relative(ROOT, full)
  if (!/\.(jsx|js|css)$/.test(file)) continue
  const raw = readFileSync(full, 'utf8')
  const rawLines = raw.split('\n')
  const lines = withoutComments(raw, file.endsWith('.css')).split('\n')
  for (const rule of RULES) {
    if (!rule.files.test(file)) continue
    if (rule.text && TEXT_EXEMPT.some((re) => re.test(file))) continue
    lines.forEach((line, i) => {
      if (/ui-ok/.test(rawLines[i])) return
      const res = rule.test(line, file)
      if (!res) return
      ((hits[rule.id] ??= {})[file] ??= []).push({ line: i + 1, text: rawLines[i].trim().slice(0, 140), note: res === true ? '' : res })
    })
  }
}

const counts = Object.fromEntries(
  RULES.filter((r) => !r.strict).map((r) => [
    r.id,
    Object.fromEntries(Object.entries(hits[r.id] || {}).map(([f, list]) => [f, list.length]).sort()),
  ]),
)

if (UPDATE) {
  writeFileSync(BASELINE_FILE, JSON.stringify(counts, null, 2) + '\n')
  console.log('ui-baseline.json bijgewerkt.')
}

const baseline = existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) : {}
let failed = false
let lower = 0

for (const rule of RULES) {
  const perFile = hits[rule.id] || {}
  for (const [file, list] of Object.entries(perFile)) {
    const allowed = rule.strict ? 0 : (baseline[rule.id]?.[file] ?? 0)
    if (list.length <= allowed) { if (list.length < allowed) lower++; continue }
    failed = true
    console.error(`\n✗ ${rule.id}: ${file} (${list.length}${allowed ? `, was ${allowed}` : ''})`)
    console.error(`  ${rule.why}`)
    // With a baseline we cannot tell which hit is the new one: show them all.
    for (const h of list) console.error(`  ${file}:${h.line}  ${h.note || h.text}`)
  }
  if (!rule.strict) {
    for (const [file, allowed] of Object.entries(baseline[rule.id] || {})) {
      if (!perFile[file] && allowed > 0) lower++
    }
  }
}

if (failed) {
  console.error('\nDe interface wijkt af van docs/ontwerp.md. Pas de code aan, of zet `ui-ok` met de reden in een commentaar op de regel als het echt niet anders kan.')
  process.exit(1)
}
if (lower > 0 && !UPDATE) {
  console.log(`check-ui: in orde. ${lower} bestand(en) zijn schoner dan de basislijn: draai \`node scripts/check-ui.mjs --update\` om die aan te scherpen.`)
} else if (!UPDATE) {
  console.log('check-ui: in orde.')
}
