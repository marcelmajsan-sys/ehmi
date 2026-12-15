import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

export type SurveyStatus = 'draft' | 'collecting' | 'published' | 'archived'

export type Survey = {
  id: string
  slug: string
  title: string
  year: number
  edition: number
  status: SurveyStatus
  period_start: string | null
  period_end: string | null
  description: string | null
  topics: string[]
  response_count: number
}

export type QuestionType = 'single' | 'multi' | 'rating_group' | 'number' | 'text'

export type SurveyQuestion = {
  id: string
  survey_id: string
  key: string
  label: string
  type: QuestionType
  section: string | null
  position: number | null
  is_pii: boolean
  options: string[] | null
}

export type SurveyAnswerPublic = {
  id: number
  response_id: string
  question_id: string
  option: string | null
  sub_key: string | null
  value_num: number | null
  value_text: string | null
  survey_id: string
}

export type SurveyResponseRow = {
  id: string
  survey_id: string
  anon_code: string
  submitted_at: string | null
  is_member: boolean | null
}

export type RespondentPrivate = {
  response_id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  webshop_url: string | null
}

const PAGE_SIZE = 1000

// PostgREST caps a single response at 1000 rows — loop with .range() until a
// page comes back short. Runs through the RLS-respecting per-request client,
// so partner restrictions (survey_respondents_private, is_pii questions) are
// enforced by the database itself, not by application logic.
async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await page(offset, offset + PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < PAGE_SIZE) break
    offset += PAGE_SIZE
  }
  return out
}

// Wrapped in React's cache() so the layout and each tab page can call the same
// getter for a given request without re-fetching — not a cross-request cache.
export const listSurveys = cache(async (): Promise<Survey[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('surveys')
    .select('*')
    .order('year', { ascending: false })
    .order('edition', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as Survey[]
})

export const getSurveyBySlug = cache(async (slug: string): Promise<Survey | null> => {
  const supabase = await createClient()
  const { data, error } = await supabase.from('surveys').select('*').eq('slug', slug).maybeSingle()
  if (error) throw new Error(error.message)
  return data as Survey | null
})

// Questions visible to the caller's role, with PII questions always excluded —
// is_pii answers are surfaced separately via survey_respondents_private for
// admin, never through the generic question/answer rendering.
export const getSurveyQuestions = cache(async (surveyId: string): Promise<SurveyQuestion[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('survey_questions')
    .select('*')
    .eq('survey_id', surveyId)
    .eq('is_pii', false)
    .order('position')
  if (error) throw new Error(error.message)
  return (data ?? []) as SurveyQuestion[]
})

export const getSurveyResponses = cache(async (surveyId: string): Promise<SurveyResponseRow[]> => {
  const supabase = await createClient()
  return fetchAllRows<SurveyResponseRow>((from, to) =>
    supabase.from('survey_responses').select('*').eq('survey_id', surveyId).range(from, to)
  )
})

export const getSurveyAnswers = cache(async (surveyId: string): Promise<SurveyAnswerPublic[]> => {
  const supabase = await createClient()
  return fetchAllRows<SurveyAnswerPublic>((from, to) =>
    supabase.from('survey_answers_public').select('*').eq('survey_id', surveyId).range(from, to)
  )
})

// Admin-only (RLS enforces this — returns empty for partner, never throws).
export const getRespondentsPrivate = cache(async (surveyId: string): Promise<RespondentPrivate[]> => {
  const supabase = await createClient()
  type Row = RespondentPrivate & { survey_responses: { survey_id: string } }
  const rows = await fetchAllRows<Row>((from, to) =>
    supabase
      .from('survey_respondents_private')
      .select('response_id, first_name, last_name, email, webshop_url, survey_responses!inner(survey_id)')
      .eq('survey_responses.survey_id', surveyId)
      .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>
  )
  return rows.map(({ response_id, first_name, last_name, email, webshop_url }) => ({ response_id, first_name, last_name, email, webshop_url }))
})

// Renders the answer rows for one (response, question) pair as display text.
// Shared between the "Pojedinačni odgovori" tab and the export endpoint so
// both read the same rating_group/multi/text/number formatting rules.
export function formatAnswerCell(rows: SurveyAnswerPublic[]): string {
  if (!rows.length) return ''
  if (rows[0].sub_key) {
    return rows.map(r => `${r.sub_key}: ${r.value_num}`).join(' · ')
  }
  const withOption = rows.filter(r => r.option)
  if (withOption.length) {
    return withOption.map(r => (r.value_text ? `${r.option} (${r.value_text})` : r.option)).join(', ')
  }
  const r = rows[0]
  if (r.value_text) return r.value_text
  if (r.value_num != null) return String(r.value_num)
  return ''
}

export type ChartItem = { option_value: string; count: number; pct: number }
export type AggMap = Record<string, ChartItem[]>

// Groups answers by question into chart-ready buckets. Denominator per question
// is "distinct respondents who answered it" (correct for multi-select, equals
// the sum of option counts for single-select).
export function buildAggregates(answers: SurveyAnswerPublic[], questions: SurveyQuestion[]): AggMap {
  const byQuestion = new Map<string, SurveyAnswerPublic[]>()
  for (const a of answers) {
    if (!a.option) continue
    const arr = byQuestion.get(a.question_id) ?? []
    arr.push(a)
    byQuestion.set(a.question_id, arr)
  }

  const map: AggMap = {}
  for (const q of questions) {
    const rows = byQuestion.get(q.id)
    if (!rows || !rows.length) continue
    const base = new Set(rows.map(r => r.response_id)).size
    const counts = new Map<string, number>()
    for (const r of rows) counts.set(r.option!, (counts.get(r.option!) ?? 0) + 1)
    map[q.key] = [...counts.entries()]
      .map(([option_value, count]) => ({ option_value, count, pct: base > 0 ? Math.round((count / base) * 100) : 0 }))
      .sort((a, b) => b.count - a.count)
  }
  return map
}

export type OtherAnswer = { answer_value: string; count: number }
export type OtherAnswerMap = Record<string, OtherAnswer[]>

// Free-text "Ostalo" write-ins for generic-model surveys. Here a write-in is a
// row that carries BOTH an option (the marker the respondent picked, e.g.
// "Neku drugu (navedite koju)") AND value_text (what they typed) — which the
// import script writes as one row. That distinguishes it from a pure `text`
// question answer (value_text, no option → belongs in TextAnswersList). Keyed
// by question.key, counted per distinct respondent, sorted most-frequent first.
export function buildOtherAnswers(answers: SurveyAnswerPublic[], questions: SurveyQuestion[]): OtherAnswerMap {
  const idToKey = new Map(questions.map(q => [q.id, q.key]))
  const perQuestion = new Map<string, Map<string, Set<string>>>()
  for (const a of answers) {
    if (!a.value_text || !a.option) continue
    const key = idToKey.get(a.question_id)
    if (!key) continue
    if (!perQuestion.has(key)) perQuestion.set(key, new Map())
    const byText = perQuestion.get(key)!
    if (!byText.has(a.value_text)) byText.set(a.value_text, new Set())
    byText.get(a.value_text)!.add(a.response_id)
  }

  const out: OtherAnswerMap = {}
  for (const [key, byText] of perQuestion) {
    out[key] = [...byText.entries()]
      .map(([answer_value, ids]) => ({ answer_value, count: ids.size }))
      .sort((a, b) => b.count - a.count || a.answer_value.localeCompare(b.answer_value))
  }
  return out
}

export type CourierRating = {
  questionKey: string
  courier: string
  n: number
  avgBySubKey: Record<string, number>
  avgOverall: number
}

// Courier ratings table (Pregled / Ocjene dostavnih službi): one row per
// rating_group question. n = distinct respondents who rated that courier at
// all — doubles as the "uses this courier" signal, since the courier-rating
// question is only answered by respondents who use that courier.
export function buildCourierRatings(
  answers: SurveyAnswerPublic[],
  questions: SurveyQuestion[],
  totalRespondents: number,
  minSharePct = 20
): CourierRating[] {
  const ratingQuestions = questions.filter(q => q.type === 'rating_group')
  const byQuestion = new Map<string, SurveyAnswerPublic[]>()
  for (const a of answers) {
    if (a.value_num == null) continue
    const arr = byQuestion.get(a.question_id) ?? []
    arr.push(a)
    byQuestion.set(a.question_id, arr)
  }

  const out: CourierRating[] = []
  for (const q of ratingQuestions) {
    const rows = byQuestion.get(q.id)
    if (!rows || !rows.length) continue
    const n = new Set(rows.map(r => r.response_id)).size
    if (totalRespondents > 0 && (n / totalRespondents) * 100 < minSharePct) continue

    const bySubKey = new Map<string, number[]>()
    for (const r of rows) {
      const arr = bySubKey.get(r.sub_key!) ?? []
      arr.push(r.value_num!)
      bySubKey.set(r.sub_key!, arr)
    }
    const avgBySubKey: Record<string, number> = {}
    for (const [sub, vals] of bySubKey) {
      avgBySubKey[sub] = Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10
    }
    const allVals = rows.map(r => r.value_num!)
    const avgOverall = Math.round((allVals.reduce((s, v) => s + v, 0) / allVals.length) * 10) / 10

    out.push({
      questionKey: q.key,
      courier: courierNameFromLabel(q.label),
      n,
      avgBySubKey,
      avgOverall,
    })
  }
  return out.sort((a, b) => b.avgOverall - a.avgOverall)
}

// "Koliko ste zadovoljni s uslugama GLS-a?" → "GLS". Handles the inconsistent
// Croatian genitive suffixes seen across courier labels: hyphenated ("GLS-a",
// "X Express-a"), bare ("Overseasa" → "Overseas", "Wolt Drivea" → "Wolt Drive"),
// and the one compound-noun exception ("BoxNow paketomata" → "BoxNow").
function courierNameFromLabel(label: string): string {
  let s = label.replace(/^Koliko ste zadovoljni s uslug(?:ama|om)\s+/i, '').replace(/\?$/, '').trim()
  s = s.replace(/\s+paketomata$/i, '')
  s = s.replace(/-a$/, '')
  if (/[a-zšđčćž]a$/i.test(s)) s = s.replace(/a$/, '')
  return s.trim()
}

export type Role = 'admin' | 'partner'
