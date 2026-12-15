import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { SettingsContent } from '@/components/settings/SettingsContent'

export type AppUser = {
  user_id: string
  email: string
  role: 'admin' | 'partner'
  created_at: string
}

export type SurveyOption = {
  id: string
  title: string
  year: number
}

async function addUser(formData: FormData) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'Forbidden' }

  const email    = (formData.get('email') as string).trim().toLowerCase()
  const password = (formData.get('password') as string)
  const role     = formData.get('role') as 'admin' | 'partner'

  if (!email || !password || !role) return { error: 'All fields required' }

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })

  if (error) return { error: error.message }

  await supabaseAdmin.from('app_users').upsert({
    user_id: data.user.id,
    email,
    role,
    created_by: current.user.id,
  })

  // Admins see every survey via RLS (is_admin()); nothing to grant. Partners
  // only see surveys explicitly assigned in survey_partners — write the ones
  // the admin ticked in the form.
  if (role === 'partner') {
    const surveyIds = (formData.getAll('surveyIds') as string[]).filter(Boolean)
    if (surveyIds.length) {
      await supabaseAdmin
        .from('survey_partners')
        .insert(surveyIds.map(sid => ({ survey_id: sid, partner_id: data.user.id })))
    }
  }

  revalidatePath('/admin/settings')
  revalidatePath('/admin/surveys/partners')
}

async function setPartnerSurveys(userId: string, surveyIds: string[]) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'forbidden' }

  // Replace the partner's survey_partners rows with the new selection.
  const { error: delErr } = await supabaseAdmin
    .from('survey_partners').delete().eq('partner_id', userId)
  if (delErr) return { error: delErr.message }

  if (surveyIds.length) {
    const { error: insErr } = await supabaseAdmin
      .from('survey_partners')
      .insert(surveyIds.map(sid => ({ survey_id: sid, partner_id: userId })))
    if (insErr) return { error: insErr.message }
  }

  revalidatePath('/admin/settings')
  revalidatePath('/admin/surveys/partners')
}

async function changeUserEmail(userId: string, email: string) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'forbidden' }
  const e = email.trim().toLowerCase()
  if (!e || !e.includes('@')) return { error: 'Invalid email' }
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { email: e, email_confirm: true })
  if (error) return { error: error.message }
  await supabaseAdmin.from('app_users').update({ email: e }).eq('user_id', userId)
  revalidatePath('/admin/settings')
}

async function changeUserPassword(userId: string, password: string) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'forbidden' }
  if (!password || password.length < 8) return { error: 'Password must be at least 8 characters' }
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password })
  if (error) return { error: error.message }
}

async function deleteUser(userId: string) {
  'use server'
  const current = await getCurrentUser()
  if (!current || current.role !== 'admin') return { error: 'forbidden' }
  // Guard against an admin locking themselves out.
  if (userId === current.user.id) return { error: 'self' }

  // Deleting the auth user cascades to app_users (FK on delete cascade).
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
  if (error) return { error: error.message }

  revalidatePath('/admin/settings')
}

export default async function SettingsPage() {
  const current = await getCurrentUser()

  const [{ data: users }, { data: surveys }, { data: partnerRows }] = await Promise.all([
    supabaseAdmin
      .from('app_users')
      .select('user_id, email, role, created_at')
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('surveys')
      .select('id, title, year')
      .order('year', { ascending: false })
      .order('edition', { ascending: true }),
    supabaseAdmin.from('survey_partners').select('survey_id, partner_id'),
  ])

  // partner_id -> [survey_id] for pre-checking the per-user editor.
  const assignments: Record<string, string[]> = {}
  for (const r of (partnerRows ?? []) as { survey_id: string; partner_id: string }[]) {
    (assignments[r.partner_id] ??= []).push(r.survey_id)
  }

  return (
    <SettingsContent
      users={(users ?? []) as AppUser[]}
      surveys={(surveys ?? []) as SurveyOption[]}
      assignments={assignments}
      currentUserId={current?.user.id ?? ''}
      addUser={addUser}
      setPartnerSurveys={setPartnerSurveys}
      changeUserEmail={changeUserEmail}
      changeUserPassword={changeUserPassword}
      deleteUser={deleteUser}
    />
  )
}
