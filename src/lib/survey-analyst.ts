import Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AnalystError, stripCodeFence, type Role, type AnalystResult } from '@/lib/analyst'
import { buildCourierRatings, PARTNER_HIDDEN_QUESTION_KEYS, type Survey, type SurveyQuestion, type SurveyAnswerPublic } from '@/lib/surveys'

// Same defense-in-depth pattern as lib/analyst.ts (the legacy single-survey
// analyst): execute_analyst_query is SECURITY DEFINER and bypasses RLS, so the
// schema described to the model and this blacklist are the actual boundary —
// not Postgres RLS. survey_respondents_private is blocked at the RPC level
// itself (migration 0011) for both roles; this blacklist additionally confines
// partner to the two anonymised, aggregate-safe relations.
const BLACKLIST_ALWAYS = /\b(insert|update|delete|drop|alter|create|grant|truncate|copy|respondent_pii|survey_respondents_private)\b/i
const BLACKLIST_PARTNER = /\b(survey_answers|survey_responses|survey_partners)\b/i

// Pull a SQL statement out of the model's reply even if it wrapped it in a code
// fence or prefixed a sentence of prose — avoids spurious "did not generate a
// SELECT" errors when the model doesn't return a bare statement.
function extractSql(text: string): string {
  const stripped = stripCodeFence(text)
  if (/^\s*(select|with)\b/i.test(stripped)) return stripped
  const fence = text.match(/```(?:sql)?\s*([\s\S]*?)```/i)
  if (fence && /^\s*(select|with)\b/i.test(fence[1])) return fence[1].trim().replace(/;+$/, '')
  const m = text.match(/\b(?:with|select)\b[\s\S]+/i)
  return (m ? m[0] : stripped).trim().replace(/;+$/, '')
}

function schemaFor(questions: SurveyQuestion[], optionsByKey: Map<string, string[]>): string {
  return questions
    .map(q => {
      const opts = optionsByKey.get(q.key)
      const optStr = opts && opts.length
        ? ` → options: ${opts.slice(0, 15).map(o => `"${o}"`).join(', ')}${opts.length > 15 ? ', …' : ''}`
        : ''
      return `- ${q.key} (${q.type}): "${q.label}"${optStr}`
    })
    .join('\n')
}

export function buildSurveySystemPrompt(
  role: Role,
  survey: Survey,
  questions: SurveyQuestion[],
  optionsByKey: Map<string, string[]>,
): string {
  const schemaLines = schemaFor(questions, optionsByKey)
  const hasRatings = questions.some(q => q.type === 'rating_group')
  const ratingNote = hasRatings
    ? '\n\nOnly the delivery couriers listed in the schema above have satisfaction ratings available here (the overall top 3). Ratings for any other courier are restricted — do not query, estimate, or report them.'
    : ''

  if (role === 'partner') {
    return `You are a PostgreSQL analyst for the Croatian survey "${survey.title}" (${survey.response_count} respondents).

You only have access to these anonymised, aggregate-safe views (already scoped to non-PII questions):
• survey_answers_public — columns: response_id (uuid), question_id (uuid), option (text), sub_key (text), value_num (numeric), value_text (text), survey_id (uuid)
• survey_question_aggregates — columns: survey_id, question_id, question_key, option_value, count

Question key → id mapping and allowed option values for this survey:
${schemaLines}

Guidance:
- Ordinal "bucket" questions (revenue, visits, basket size, volume) store TEXT ranges in \`option\`/\`option_value\`, not numbers. To answer a numeric threshold (e.g. "promet > 50.000 €") select the matching buckets by their exact option text — every bucket at or above the threshold.
- A keyword/brand the user names (platform, courier, tool) may be an exact option OR a free-text write-in in value_text. When it is not an exact listed option, match case-insensitively with ILIKE '%keyword%' and allow for spelling/spacing variants.
- For rating_group questions, aggregate by sub_key, e.g. AVG(value_num) ... WHERE sub_key = '...'.${ratingNote}

Rules:
1. Return ONLY a single valid SQL SELECT. No explanation, no markdown.
2. Every query MUST filter survey_id = '${survey.id}'.
3. Query ONLY survey_answers_public and/or survey_question_aggregates — no other tables.
4. Always end with LIMIT 500.`
  }

  return `You are a PostgreSQL analyst for the Croatian survey "${survey.title}" (${survey.response_count} respondents).

Tables (all must be filtered to this survey):
• survey_responses — id (uuid), survey_id, anon_code, submitted_at, is_member
• survey_answers — response_id, question_id, option (single/multi choice), sub_key + value_num (rating_group), value_text (free text, incl. "other" write-ins)
• survey_questions — id, key, label, type, is_pii

Question key → id mapping and allowed option values for this survey:
${schemaLines}

Guidance:
- A single/multi answer is a row in survey_answers with that question's question_id and the chosen value in \`option\`. Join survey_answers to survey_questions on question_id to filter/group by question key.
- Ordinal "bucket" questions (revenue, visits, basket size, volume) store TEXT ranges in \`option\`, not numbers. To answer a numeric threshold (e.g. "promet > 50.000 €") select the matching buckets by their exact option text — every bucket at or above the threshold.
- A keyword/brand the user names (platform, courier, tool) may be an exact \`option\` value OR a free-text write-in in \`value_text\`. When it is not an exact listed option, match case-insensitively with ILIKE '%keyword%' against option and value_text, allowing for spelling/spacing variants.
- For rating_group questions, aggregate by sub_key, e.g. AVG(value_num) ... WHERE sub_key = '...'.${ratingNote}

Rules:
1. Return ONLY a single valid SQL SELECT. No explanation, no markdown.
2. Never reference survey_respondents_private (contact details are out of scope for this tool).
3. Every query MUST filter to survey_id = '${survey.id}' (directly, or via question_id/response_id joins).
4. Always end with LIMIT 500.`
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

  // Allowed option values per question — lets the model map keywords and
  // numeric thresholds onto the actual stored values.
  const { data: optRows } = await admin
    .from('survey_question_aggregates')
    .select('question_key, option_value')
    .eq('survey_id', survey.id)
  const optionsByKey = new Map<string, string[]>()
  for (const r of (optRows ?? []) as { question_key: string; option_value: string }[]) {
    const arr = optionsByKey.get(r.question_key) ?? []
    arr.push(r.option_value)
    optionsByKey.set(r.question_key, arr)
  }

  // Courier satisfaction: expose only the top-3 couriers (same rule as the UI).
  const { data: ratingRows } = await admin
    .from('survey_answers_public')
    .select('response_id, question_id, sub_key, value_num')
    .eq('survey_id', survey.id)
    .not('value_num', 'is', null)
  const top3 = buildCourierRatings((ratingRows ?? []) as SurveyAnswerPublic[], questions, survey.response_count)
  const allowedRatingKeys = new Set(top3.map(r => r.questionKey))
  const hiddenRating = questions.filter(q => q.type === 'rating_group' && !allowedRatingKeys.has(q.key))
  const visibleQuestions = questions.filter(q => !(q.type === 'rating_group' && !allowedRatingKeys.has(q.key)))

  // Partner-hidden questions (contact/membership) are stripped from `questions`
  // upstream, so they never reach the partner's schema. But the same rows still
  // live in the aggregate views a partner may query, so — exactly like the
  // courier guard below — reject any SQL that reaches them by key or id. Their
  // ids aren't in `questions` here, so fetch them directly.
  let partnerHiddenTokens: string[] = []
  if (role === 'partner') {
    const { data: hiddenRows } = await admin
      .from('survey_questions')
      .select('id, key')
      .eq('survey_id', survey.id)
      .in('key', [...PARTNER_HIDDEN_QUESTION_KEYS])
    partnerHiddenTokens = ((hiddenRows ?? []) as { id: string; key: string }[]).flatMap(q => [q.id, q.key])
  }

  const sqlMsg = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: buildSurveySystemPrompt(role, survey, visibleQuestions, optionsByKey),
    messages: [{ role: 'user', content: question }],
  })
  const sql = extractSql((sqlMsg.content[0] as { text: string }).text)

  if (!/^\s*(select|with)\b/i.test(sql)) {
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
  // Block reads of courier ratings outside the top 3.
  const hiddenTokens = hiddenRating.flatMap(q => [q.id, q.key])
  if (hiddenTokens.some(tok => sql.includes(tok))) {
    throw new AnalystError('Ratings for couriers outside the top 3 are not available in this tool.', 422, sql)
  }
  if (partnerHiddenTokens.some(tok => sql.includes(tok))) {
    throw new AnalystError('This question is not available in this tool.', 422, sql)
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
