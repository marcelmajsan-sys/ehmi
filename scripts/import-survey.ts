// Generic XLSX → survey_* model importer (Korak 3, docs/multi-survey-plan.md).
// Idempotent: a respondent whose "Submission ID" already exists for this survey
// is skipped, so re-running after a partial failure or an appended export is safe.
//
// Usage:
//   npm run import:survey -- data/raw/logistika-dostava-2026.xlsx \
//     --slug logistika-dostava-2026 \
//     --title "Logistika i dostava 2026" \
//     --year 2026 --edition 2 --status collecting \
//     --period-start 2026-12-01 --period-end 2026-12-14 \
//     --topics "Dostavne službe,Ocjene kurira,Paketomati,Pakiranje,Black Friday" \
//     [--dry-run]
//
// Requires .env.local with NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ExcelJS from 'exceljs'
import { createClient } from '@supabase/supabase-js'

// ---------- CLI args ----------
const argv = process.argv.slice(2)
const filePath = argv.find(a => !a.startsWith('--'))
const dryRun = argv.includes('--dry-run')
function flag(name: string): string | undefined {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}

const slug = flag('slug')
const title = flag('title')
const year = flag('year') ? Number(flag('year')) : undefined
const edition = flag('edition') ? Number(flag('edition')) : undefined
const status = flag('status') ?? 'draft'
const periodStart = flag('period-start') ?? null
const periodEnd = flag('period-end') ?? null
const description = flag('description') ?? null
const topics = flag('topics')?.split(',').map(t => t.trim()).filter(Boolean) ?? []

if (!filePath || !slug || !title || !year || !edition) {
  console.error('Usage: import-survey.ts <file.xlsx> --slug <slug> --title <title> --year <year> --edition <1|2> [--status s] [--period-start d] [--period-end d] [--topics a,b] [--description t] [--dry-run]')
  process.exit(1)
}
if (!['draft', 'collecting', 'published', 'archived'].includes(status)) {
  console.error(`Invalid --status "${status}"`)
  process.exit(1)
}

// ---------- env + client ----------
const root = fileURLToPath(new URL('..', import.meta.url))
let admin: ReturnType<typeof createClient> | null = null
if (!dryRun) {
  const env = Object.fromEntries(
    readFileSync(root + '.env.local', 'utf8')
      .split('\n').filter(l => l.includes('=') && !l.trim().startsWith('#'))
      .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
  )
  admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
}

// ---------- column classification ----------
// Columns the export always includes that are never themselves "questions".
const SPECIAL: Record<string, 'external_id' | 'submitted_at' | 'first_name' | 'last_name' | 'email' | 'ip' | 'raw_only'> = {
  'Submission ID': 'external_id',
  'User ID': 'raw_only',
  'Submission Date and Time': 'submitted_at',
  'First Name': 'first_name',
  'Last Name': 'last_name',
  'Email': 'email',
  'IP Address': 'ip',
  'Administrator Remarks': 'raw_only',
  'Score': 'raw_only',
  'Max Score': 'raw_only',
  'Referer': 'raw_only',
  'URL Track': 'raw_only',
  'Time': 'raw_only',
  'Link': 'raw_only',
}
// Columns that are PII AND should also surface as an is_pii=true question.
const PII_QUESTION_COLUMNS: Record<string, 'webshop_url' | 'second_contact_email'> = {
  'Adresa vašeg webshopa (URL)': 'webshop_url',
  'Unesite email adresu druge kontakt osobe': 'second_contact_email',
}
const MEMBER_COLUMN = 'Jeste li član udruge eCommerce Hrvatska?'
const OTHER_MARKER_RE = /^(neku drugu|nešto drugo|ostalo)\b/i
const RATING_SEGMENT_RE = /^(.+?):\s*(-?\d+(?:\.\d+)?)\s*$/

function normalizeDashes(s: string): string {
  return s.replace(/[‒-―]/g, '-')
}

function slugifyKey(header: string, index: number): string {
  const deAccented = header
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
  const slug = deAccented.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return `q${String(index).padStart(2, '0')}_${slug}`.slice(0, 63)
}

function splitSegments(raw: string): string[] {
  return raw.split('\n').map(s => s.trim()).filter(Boolean)
}

type ColType = 'rating_group' | 'multi' | 'number' | 'single' | 'text'

function inferColumnType(values: string[]): ColType {
  const nonEmpty = values.filter(v => v.trim().length > 0)
  if (nonEmpty.length === 0) return 'single'

  const allRating = nonEmpty.every(v => {
    const segs = splitSegments(v)
    return segs.length >= 2 && segs.every(s => RATING_SEGMENT_RE.test(s))
  })
  if (allRating) return 'rating_group'

  const anyMultiline = nonEmpty.some(v => v.includes('\n'))
  if (anyMultiline) return 'multi'

  const allNumeric = nonEmpty.every(v => /^-?\d+(\.\d+)?$/.test(v.trim()))
  if (allNumeric) return 'number'

  const distinct = new Set(nonEmpty.map(v => v.trim().toLowerCase()))
  const avgLen = nonEmpty.reduce((s, v) => s + v.length, 0) / nonEmpty.length
  const highCardinality = distinct.size > 20 && distinct.size / nonEmpty.length > 0.6
  if (highCardinality || avgLen > 60) return 'text'

  return 'single'
}

// ---------- read workbook ----------
const wb = new ExcelJS.Workbook()
await wb.xlsx.readFile(filePath)
const ws = wb.getWorksheet('Worksheet') ?? wb.worksheets[0]
const rows = ws.getSheetValues() as unknown[][] // 1-indexed, row 0 is empty
const headerRow = (rows[1] ?? []) as (string | undefined)[]
const headers = headerRow.map(h => (h ?? '').toString().trim())
const dataRows = rows.slice(2).filter(r => r && r.length > 0)

console.log(`Loaded ${dataRows.length} data rows, ${headers.length - 1} columns from "${filePath}"`)

function cell(row: unknown[], colIdx: number): string {
  const v = row[colIdx]
  if (v === undefined || v === null) return ''
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object' && 'text' in (v as Record<string, unknown>)) return String((v as { text: unknown }).text)
  return String(v).trim()
}

// Map header -> column index (1-indexed, matching ExcelJS row arrays).
const colIndex: Record<string, number> = {}
headers.forEach((h, i) => { if (h) colIndex[h] = i })

// These get their own dedicated handling below, so exclude them from the
// generic question loop — otherwise they'd be imported twice under two keys.
const HANDLED_SEPARATELY = new Set([...Object.keys(PII_QUESTION_COLUMNS), MEMBER_COLUMN])
const questionCols = headers
  .map((h, i) => ({ h, i }))
  .filter(({ h, i }) => h && i > 0 && !SPECIAL[h] && !HANDLED_SEPARATELY.has(h))

const colTypes: Record<string, ColType> = {}
for (const { h, i } of questionCols) {
  const values = dataRows.map(r => cell(r, i))
  colTypes[h] = inferColumnType(values)
}

console.log('\nInferred column types:')
for (const { h } of questionCols) console.log(`  [${colTypes[h]}]\t${h}`)

// ---------- rating_group data-quality check ----------
console.log('\nData quality — rating_group rows where all sub-scores are identical (verify, do not auto-fix):')
for (const { h, i } of questionCols) {
  if (colTypes[h] !== 'rating_group') continue
  dataRows.forEach((r, rowIdx) => {
    const raw = cell(r, i)
    if (!raw) return
    const segs = splitSegments(raw).map(s => {
      const m = s.match(RATING_SEGMENT_RE)!
      return { subKey: m[1].trim(), val: Number(m[2]) }
    })
    const vals = segs.map(s => s.val)
    if (vals.length > 1 && vals.every(v => v === vals[0])) {
      const subId = cell(r, colIndex['Submission ID'])
      console.log(`  row Submission ID=${subId} · "${h}" · all sub-scores = ${vals[0]}`)
    }
  })
}

if (dryRun) {
  console.log('\n--dry-run: no database writes performed.')
  process.exit(0)
}

// ---------- upsert survey ----------
const { data: existingSurvey } = await admin!.from('surveys').select('id').eq('slug', slug).maybeSingle()
let surveyId = existingSurvey?.id as string | undefined
if (!surveyId) {
  const { data, error } = await admin!.from('surveys').insert({
    slug, title, year, edition, status,
    period_start: periodStart, period_end: periodEnd,
    description, topics, response_count: 0,
  }).select('id').single()
  if (error) throw error
  surveyId = data.id
  console.log(`\nCreated survey "${slug}" (${surveyId})`)
} else {
  console.log(`\nSurvey "${slug}" already exists (${surveyId}), reusing`)
}

// ---------- upsert survey_questions ----------
const questionId: Record<string, string> = {}
async function ensureQuestion(header: string, type: ColType, isPii: boolean, position: number) {
  const key = slugifyKey(header, position)
  const { data: existing } = await admin!.from('survey_questions').select('id').eq('survey_id', surveyId!).eq('key', key).maybeSingle()
  if (existing) { questionId[header] = existing.id; return }
  const { data, error } = await admin!.from('survey_questions').insert({
    survey_id: surveyId, key, label: header, type,
    position, is_pii: isPii, options: [],
  }).select('id').single()
  if (error) throw error
  questionId[header] = data.id
}

let pos = 0
for (const { h } of questionCols) await ensureQuestion(h, colTypes[h], false, pos++)
for (const h of Object.keys(PII_QUESTION_COLUMNS)) await ensureQuestion(h, 'text', true, pos++)
if (colIndex[MEMBER_COLUMN] !== undefined) await ensureQuestion(MEMBER_COLUMN, 'single', false, pos++)

// ---------- skip-if-exists by external_id ----------
const { data: existingPrivate } = await admin!
  .from('survey_respondents_private')
  .select('external_id, response_id, survey_responses!inner(survey_id)')
  .eq('survey_responses.survey_id', surveyId)
const existingExternalIds = new Set((existingPrivate ?? []).map((p: { external_id: string | null }) => p.external_id).filter(Boolean))

const newRows = dataRows.filter(r => {
  const extId = cell(r, colIndex['Submission ID'])
  return extId && !existingExternalIds.has(extId)
})
console.log(`\n${dataRows.length - newRows.length} rows already imported (skipped), ${newRows.length} new`)

// Anon codes continue after the highest existing one for this survey.
const { data: existingResponses } = await admin!.from('survey_responses').select('anon_code').eq('survey_id', surveyId)
let nextAnonSeq = 1 + Math.max(0, ...(existingResponses ?? []).map(r => parseInt(r.anon_code.replace('#', ''), 10) || 0))

const sortedNewRows = [...newRows].sort((a, b) => {
  const da = cell(a, colIndex['Submission Date and Time'])
  const db = cell(b, colIndex['Submission Date and Time'])
  return da.localeCompare(db)
})

let inserted = 0
for (const row of sortedNewRows) {
  const extId = cell(row, colIndex['Submission ID'])
  const submittedAtRaw = cell(row, colIndex['Submission Date and Time'])
  const submittedAt = submittedAtRaw ? new Date(submittedAtRaw).toISOString() : null
  const anonCode = '#' + String(nextAnonSeq++).padStart(3, '0')

  const memberRaw = colIndex[MEMBER_COLUMN] !== undefined ? cell(row, colIndex[MEMBER_COLUMN]) : ''
  const isMember = memberRaw ? /^da$/i.test(memberRaw.trim()) : null

  const { data: resp, error: respErr } = await admin!.from('survey_responses').insert({
    survey_id: surveyId, anon_code: anonCode, submitted_at: submittedAt, is_member: isMember,
  }).select('id').single()
  if (respErr) throw respErr
  const responseId = resp.id

  const raw: Record<string, string> = {}
  for (const h of ['User ID', 'Administrator Remarks', 'Score', 'Max Score', 'Referer', 'URL Track', 'Time', 'Link']) {
    if (colIndex[h] !== undefined) raw[h] = cell(row, colIndex[h])
  }
  await admin!.from('survey_respondents_private').insert({
    response_id: responseId,
    external_id: extId || null,
    first_name: colIndex['First Name'] !== undefined ? cell(row, colIndex['First Name']) || null : null,
    last_name: colIndex['Last Name'] !== undefined ? cell(row, colIndex['Last Name']) || null : null,
    email: colIndex['Email'] !== undefined ? cell(row, colIndex['Email']) || null : null,
    ip_address: colIndex['IP Address'] !== undefined ? cell(row, colIndex['IP Address']) || null : null,
    webshop_url: colIndex['Adresa vašeg webshopa (URL)'] !== undefined ? cell(row, colIndex['Adresa vašeg webshopa (URL)']) || null : null,
    second_contact_email: colIndex['Unesite email adresu druge kontakt osobe'] !== undefined ? cell(row, colIndex['Unesite email adresu druge kontakt osobe']) || null : null,
    raw,
  })

  const answers: { response_id: string; question_id: string; option?: string; sub_key?: string; value_num?: number; value_text?: string }[] = []

  for (const { h, i } of questionCols) {
    const rawVal = cell(row, i)
    if (!rawVal) continue
    const qid = questionId[h]
    const type = colTypes[h]
    if (type === 'rating_group') {
      for (const seg of splitSegments(rawVal)) {
        const m = seg.match(RATING_SEGMENT_RE)
        if (!m) continue
        answers.push({ response_id: responseId, question_id: qid, sub_key: m[1].trim(), value_num: Number(m[2]) })
      }
    } else if (type === 'multi') {
      const segs = splitSegments(rawVal)
      for (let si = 0; si < segs.length; si++) {
        const seg = segs[si]
        if (OTHER_MARKER_RE.test(seg) && si + 1 < segs.length) {
          answers.push({ response_id: responseId, question_id: qid, option: normalizeDashes(seg), value_text: segs[si + 1] })
          si++
        } else {
          answers.push({ response_id: responseId, question_id: qid, option: normalizeDashes(seg) })
        }
      }
    } else if (type === 'number') {
      answers.push({ response_id: responseId, question_id: qid, value_num: Number(rawVal) })
    } else if (type === 'text') {
      answers.push({ response_id: responseId, question_id: qid, value_text: rawVal })
    } else {
      answers.push({ response_id: responseId, question_id: qid, option: normalizeDashes(rawVal) })
    }
  }

  for (const [header, field] of Object.entries(PII_QUESTION_COLUMNS)) {
    const val = colIndex[header] !== undefined ? cell(row, colIndex[header]) : ''
    if (val) answers.push({ response_id: responseId, question_id: questionId[header], value_text: val })
  }
  if (colIndex[MEMBER_COLUMN] !== undefined && memberRaw) {
    answers.push({ response_id: responseId, question_id: questionId[MEMBER_COLUMN], option: memberRaw })
  }

  if (answers.length) {
    const { error: ansErr } = await admin!.from('survey_answers').insert(answers)
    if (ansErr) throw ansErr
  }
  inserted++
}

const { count } = await admin!.from('survey_responses').select('*', { count: 'exact', head: true }).eq('survey_id', surveyId)
await admin!.from('surveys').update({ response_count: count ?? inserted }).eq('id', surveyId)

console.log(`\nDone. Inserted ${inserted} new respondents. Survey now has ${count} total.`)
