import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getCurrentUser } from '@/lib/auth'
import type {
  Survey,
  SurveyQuestion,
  SurveyAnswerPublic,
  SurveyResponseRow,
  RespondentPrivate,
} from '@/lib/survey-types'

// Re-export pure types + helpers so server-side callers can keep importing
// everything from '@/lib/surveys'. Client Components must import those from
// '@/lib/survey-types' directly — this module pulls in next/headers (via
// supabase/server) and cannot be bundled into client code.
export * from '@/lib/survey-types'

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

// Public landing page: anonymous visitors have no RLS policy on `surveys`
// (admin/partner only), so the RLS client returns nothing. Fetch the
// publicly-listable surveys (published/collecting) via the service-role client.
// Only non-sensitive metadata is rendered; actual results stay auth-gated.
export const listPublicSurveys = cache(async (): Promise<Survey[]> => {
  const { data, error } = await supabaseAdmin
    .from('surveys')
    .select('*')
    .in('status', ['published', 'collecting'])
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

// Contact/membership and sales-lead questions hidden from partners entirely.
// They aren't is_pii (so the DB filter below keeps them), but partners
// shouldn't see who runs the shop, the extra-contact ask, association
// membership, or the packaging-optimization / free-analysis lead questions —
// not in the "Sva pitanja" grid, the overview question count, or the AI
// analyst scheme. Keyed by the full descriptive question key (unique across
// surveys in practice).
export const PARTNER_HIDDEN_QUESTION_KEYS = new Set([
  // logistika-dostava-2026
  'q39_planirate_li_optimizaciju_procesa_pakiranja_u_sljedecih_12_',
  'q40_biste_li_bili_zainteresirani_za_besplatnu_strucnu_analizu_p',
  'q41_jeste_li_vi_zaduzeni_za_vodenje_webshopa',
  'q42_zelite_li_upisati_jos_jedan_kontakt_kome_mozemo_slati_obavi',
  'q47_jeste_li_clan_udruge_ecommerce_hrvatska',
])

// Questions visible to the caller's role, with PII questions always excluded —
// is_pii answers are surfaced separately via survey_respondents_private for
// admin, never through the generic question/answer rendering. Partners also get
// PARTNER_HIDDEN_QUESTION_KEYS stripped; admins see the full set.
export const getSurveyQuestions = cache(async (surveyId: string): Promise<SurveyQuestion[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('survey_questions')
    .select('*')
    .eq('survey_id', surveyId)
    .eq('is_pii', false)
    .order('position')
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as SurveyQuestion[]

  const current = await getCurrentUser()
  if (current?.role === 'admin') return rows
  return rows.filter(q => !PARTNER_HIDDEN_QUESTION_KEYS.has(q.key))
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
