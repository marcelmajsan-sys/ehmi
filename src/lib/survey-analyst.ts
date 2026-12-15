import Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AnalystError, stripCodeFence, type Role, type AnalystResult } from '@/lib/analyst'
import type { Survey, SurveyQuestion } from '@/lib/surveys'

// Same defense-in-depth pattern as lib/analyst.ts (the legacy single-survey
// analyst): execute_analyst_query is SECURITY DEFINER and bypasses RLS, so the
// schema described to the model and this blacklist are the actual boundary —
// not Postgres RLS. survey_respondents_private is blocked at the RPC level
// itself (migration 0011) for both roles; this blacklist additionally confines
// partner to the two anonymised, aggregate-safe relations.
const BLACKLIST_ALWAYS = /\b(insert|update|delete|drop|alter|create|grant|truncate|copy|respondent_pii|survey_respondents_private)\b/i
const BLACKLIST_PARTNER = /\b(survey_answers|survey_responses|survey_partners)\b/i

export function buildSurveySystemPrompt(role: Role, survey: Survey, questions: SurveyQuestion[]): string {
  const schemaLines = questions
    .map(q => `- ${q.key} (${q.type}): "${q.label}"`)
    .join('\n')

  if (role === 'partner') {
    return `You are a PostgreSQL analyst for the Croatian survey "${survey.title}" (${survey.response_count} respondents).

You only have access to these anonymised, aggregate-safe views (already scoped to non-PII questions):
• survey_answers_public — columns: response_id (uuid), question_id (uuid), option (text), sub_key (text), value_num (numeric), value_text (text), survey_id (uuid)
• survey_question_aggregates — columns: survey_id, question_id, question_key, option_value, count

Question key → id mapping for this survey:
${schemaLines}

Rules:
1. Return ONLY a single valid SQL SELECT. No explanation, no markdown.
2. Every query MUST filter survey_id = '${survey.id}'.
3. Query ONLY survey_answers_public and/or survey_question_aggregates — no other tables.
4. For rating_group questions, aggregate by sub_key, e.g. AVG(value_num) ... WHERE sub_key = '...'.
5. Always end with LIMIT 500.`
  }

  return `You are a PostgreSQL analyst for the Croatian survey "${survey.title}" (${survey.response_count} respondents).

Tables (all must be filtered to this survey):
• survey_responses — id (uuid), survey_id, anon_code, submitted_at, is_member
• survey_answers — response_id, question_id, option (single/multi choice), sub_key + value_num (rating_group), value_text (free text)
• survey_questions — id, key, label, type, is_pii

Question key → id mapping for this survey:
${schemaLines}

Rules:
1. Return ONLY a single valid SQL SELECT. No explanation, no markdown.
2. Never reference survey_respondents_private (contact details are out of scope for this tool).
3. Every query MUST filter to survey_id = '${survey.id}' (directly, or via question_id/response_id joins).
4. Join survey_answers to survey_questions on question_id to filter/group by question_key.
5. For rating_group questions, aggregate by sub_key, e.g. AVG(value_num) ... WHERE sub_key = '...'.
6. Always end with LIMIT 500.`
}

export async function runSurveyAnalystQuery(opts: {
  question: string
  role: Role
  survey: Survey
  questions: SurveyQuestion[]
  admin: SupabaseClient
  anthropic: Anthropic
}): Promise<AnalystResult> {
  const { question, role, survey, questions, admin, anthropic } = opts

  const sqlMsg = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: buildSurveySystemPrompt(role, survey, questions),
    messages: [{ role: 'user', content: question }],
  })
  const sql = stripCodeFence((sqlMsg.content[0] as { text: string }).text)

  if (!sql.toLowerCase().trimStart().startsWith('select')) {
    throw new AnalystError('AI did not generate a SELECT query', 422, sql)
  }
  if (BLACKLIST_ALWAYS.test(sql)) {
    throw new AnalystError('Query contains disallowed operations', 422, sql)
  }
  if (role === 'partner' && BLACKLIST_PARTNER.test(sql)) {
    throw new AnalystError('Partners can only query aggregated, anonymised data', 422, sql)
  }
  if (!sql.includes(survey.id)) {
    throw new AnalystError('Query must be scoped to this survey', 422, sql)
  }

  const { data: rows, error: dbError } = await admin.rpc('execute_analyst_query', { query_text: sql })
  if (dbError) throw new AnalystError(dbError.message, 500, sql)

  const formatMsg = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 512,
    messages: [{
      role: 'user',
      content: `Question: "${question}"\n\nResults:\n${JSON.stringify(rows, null, 2)}\n\nWrite a concise 2-4 sentence analysis with the key numbers. Reply in the same language as the question.`,
    }],
  })
  const analysis = (formatMsg.content[0] as { text: string }).text
  return { sql, rows: (rows ?? []) as Record<string, unknown>[], analysis }
}
