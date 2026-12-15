import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fetchRespondentBase } from '@/lib/respondent-base'
import { QuestionsContent } from '@/components/QuestionsContent'

type Agg         = { question_key: string; option_value: string; count: number }
type OtherAnswer = { question_key: string; answer_value: string; count: number }

// Reconstructs free-text "Ostalo / Nešto drugo" answers from response_options.
// The marker regex must catch every phrasing the survey uses for the write-in
// option: "Ostalo", "Nešto drugo (...)", "nesto drugo", "Neki drugi (napišite
// koji)" — hence matching on ostalo|drugo|drugi (every such marker contains one,
// and no real predefined option does).
// A free-text value = held only by respondents who picked the "other" marker for
// that question, and never by a respondent without the marker (so real predefined
// options like "Magento" are excluded). Run via service role to bypass RLS + the
// PostgREST 1000-row cap; result is safe to show to partners.
//
// This legacy path exists only for web-trgovine-2026, whose write-ins were
// migrated from the old model as literal option rows (no value_text) — the
// generic survey tab can't break those out cleanly. Surveys imported into the
// generic model store write-ins in survey_answers.value_text and use the
// generic "Sva pitanja" tab instead.
const OTHER_ANSWERS_SQL = `
with markers as (
  select q.key as question_key, m.value as marker
  from questions q,
       lateral jsonb_array_elements_text(q.options) as m(value)
  where m.value ~* 'ostalo|drugo|drugi'
),
marked_resp as (
  select distinct ro.respondent_id, ro.question_key
  from response_options ro
  join markers mk on mk.question_key = ro.question_key and ro.option_value = mk.marker
),
candidates as (
  select ro.question_key, ro.option_value, ro.respondent_id
  from response_options ro
  join marked_resp mr
    on mr.respondent_id = ro.respondent_id and mr.question_key = ro.question_key
  where not exists (
    select 1 from markers mk2
    where mk2.question_key = ro.question_key and mk2.marker = ro.option_value
  )
),
clean as (
  select c.question_key, c.option_value, c.respondent_id
  from candidates c
  where not exists (
    select 1 from response_options r2
    where r2.question_key = c.question_key
      and r2.option_value = c.option_value
      and not exists (
        select 1 from marked_resp mr2
        where mr2.respondent_id = r2.respondent_id
          and mr2.question_key = r2.question_key
      )
  )
)
select question_key,
       option_value as answer_value,
       count(distinct respondent_id)::int as count
from clean
group by question_key, option_value
order by question_key, count desc, answer_value
`.trim()

export async function LegacyWebTrgovineQuestions() {
  const supabase = await createClient()

  const [{ data: questions }, { data: aggs }, { data: otherRaw }, base] = await Promise.all([
    supabase.from('questions').select('key,ordinal,label,type').order('ordinal'),
    supabase.from('question_aggregates').select('question_key,option_value,count'),
    supabaseAdmin.rpc('execute_analyst_query', { query_text: OTHER_ANSWERS_SQL }),
    fetchRespondentBase(),
  ])

  const otherAnswers = Array.isArray(otherRaw) ? (otherRaw as OtherAnswer[]) : []
  const aggsWithBase = (aggs ?? []).map((a: Agg) => ({
    ...a,
    respondent_count: base[a.question_key] ?? null,
  }))

  return (
    <QuestionsContent
      questions={questions ?? []}
      aggs={aggsWithBase}
      otherAnswers={otherAnswers}
    />
  )
}
