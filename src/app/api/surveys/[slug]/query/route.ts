import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getSurveyBySlug, getSurveyQuestions } from '@/lib/surveys'
import { runSurveyAnalystQuery } from '@/lib/survey-analyst'
import { AnalystError, type Role } from '@/lib/analyst'

type QueryLogRow = {
  user_id: string
  email: string | null
  role: string
  question: string
  sql?: string | null
  row_count?: number | null
  success: boolean
  error?: string | null
}

async function logQuery(row: QueryLogRow) {
  try {
    await supabaseAdmin.from('query_log').insert(row)
  } catch {
    /* logging must not break the query flow */
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: appUser } = await supabase
    .from('app_users').select('role').eq('user_id', user.id).single()
  const role = appUser?.role as Role | undefined
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // RLS-gated — resolves to null for a partner not assigned to this survey.
  const survey = await getSurveyBySlug(slug)
  if (!survey) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { question } = await req.json() as { question: string }
  if (!question?.trim()) return NextResponse.json({ error: 'Question required' }, { status: 400 })

  const questions = await getSurveyQuestions(survey.id)
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const logBase = { user_id: user.id, email: user.email ?? null, role, question: `[${slug}] ${question}` }

  try {
    const result = await runSurveyAnalystQuery({ question, role, survey, questions, admin: supabaseAdmin, anthropic })
    await logQuery({ ...logBase, sql: result.sql, row_count: result.rows.length, success: true })
    return NextResponse.json(result)
  } catch (e) {
    if (e instanceof AnalystError) {
      await logQuery({ ...logBase, sql: e.sql ?? null, success: false, error: e.message })
      return NextResponse.json({ error: e.message, sql: e.sql }, { status: e.status })
    }
    // Raw errors (most often the Anthropic API call itself — bad/expired
    // ANTHROPIC_API_KEY, exhausted credits, rate limit) were previously
    // re-thrown, surfacing to the client as an opaque "Network error" with the
    // real cause lost. Log the message and return it as JSON so the UI shows
    // what actually went wrong.
    const message = e instanceof Error ? e.message : 'Unexpected error'
    await logQuery({ ...logBase, success: false, error: message })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
