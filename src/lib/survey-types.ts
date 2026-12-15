// Pure types + computation helpers for the survey model. NO server-only imports
// (next/headers, supabase/server) live here, so this module is safe to import
// from Client Components. Server data-access getters live in lib/surveys.ts.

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

export type Role = 'admin' | 'partner'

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
//
// We surface only the TOP N best-rated couriers (by overall average), with no
// minimum-sample cutoff — a low-n courier still qualifies and is flagged with
// the "low sample" badge in the table. totalRespondents is accepted for a
// stable call signature but no longer gates which couriers appear.
export function buildCourierRatings(
  answers: SurveyAnswerPublic[],
  questions: SurveyQuestion[],
  totalRespondents: number,
  topN = 3
): CourierRating[] {
  void totalRespondents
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
  return out.sort((a, b) => b.avgOverall - a.avgOverall).slice(0, topN)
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
