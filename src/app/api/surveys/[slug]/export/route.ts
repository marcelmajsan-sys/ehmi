import { NextRequest, NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { createClient } from '@/lib/supabase/server'
import {
  getSurveyBySlug,
  getSurveyQuestions,
  getSurveyAnswers,
  getSurveyResponses,
  getRespondentsPrivate,
  formatAnswerCell,
  type Role,
  type SurveyAnswerPublic,
} from '@/lib/surveys'

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: appUser } = await supabase.from('app_users').select('role').eq('user_id', user.id).single()
  const role = appUser?.role as Role | undefined
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  // Export is admin-only — partners may not download data (not even anonymised).
  if (role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const survey = await getSurveyBySlug(slug)
  if (!survey) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [questions, answers, responses, respondentsPrivate] = await Promise.all([
    getSurveyQuestions(survey.id),
    getSurveyAnswers(survey.id),
    getSurveyResponses(survey.id),
    role === 'admin' ? getRespondentsPrivate(survey.id) : Promise.resolve([]),
  ])

  const byResponse = new Map<string, Map<string, SurveyAnswerPublic[]>>()
  for (const a of answers) {
    if (!byResponse.has(a.response_id)) byResponse.set(a.response_id, new Map())
    const byQ = byResponse.get(a.response_id)!
    if (!byQ.has(a.question_id)) byQ.set(a.question_id, [])
    byQ.get(a.question_id)!.push(a)
  }
  const privateByResponse = new Map(respondentsPrivate.map(p => [p.response_id, p]))

  const sorted = [...responses].sort((a, b) => (a.submitted_at ?? '').localeCompare(b.submitted_at ?? ''))
  const baseHeaders = role === 'admin'
    ? ['Ime', 'Prezime', 'Email', 'Webshop', 'Poslano', 'Clan_udruge']
    : ['Ispitanik', 'Poslano', 'Clan_udruge']

  const rowsOut = sorted.map(r => {
    const priv = role === 'admin' ? privateByResponse.get(r.id) : undefined
    const base = role === 'admin'
      ? [priv?.first_name ?? '', priv?.last_name ?? '', priv?.email ?? '', priv?.webshop_url ?? '', r.submitted_at ?? '', r.is_member ? 'Da' : 'Ne']
      : [r.anon_code, r.submitted_at ?? '', r.is_member ? 'Da' : 'Ne']
    const answerCells = questions.map(q => formatAnswerCell(byResponse.get(r.id)?.get(q.id) ?? []))
    return [...base, ...answerCells]
  })

  const headers = [...baseHeaders, ...questions.map(q => q.label)]

  if (role !== 'admin') {
    const csv = [headers, ...rowsOut].map(row => row.map(c => csvCell(String(c))).join(',')).join('\n')
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug}-anonimno.csv"`,
      },
    })
  }

  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(slug.slice(0, 31))
  sheet.addRow(headers)
  for (const row of rowsOut) sheet.addRow(row)
  sheet.getRow(1).font = { bold: true }

  const buffer = await workbook.xlsx.writeBuffer()
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${slug}-puno.xlsx"`,
    },
  })
}
