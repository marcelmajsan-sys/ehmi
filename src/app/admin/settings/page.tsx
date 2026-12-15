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

  const [{ data: users }, { data: surveys }] = await Promise.all([
    supabaseAdmin
      .from('app_users')
      .select('user_id, email, role, created_at')
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('surveys')
      .select('id, title, year')
      .order('year', { ascending: false })
      .order('edition', { ascending: true }),
  ])

  return (
    <SettingsContent
      users={(users ?? []) as AppUser[]}
      surveys={(surveys ?? []) as SurveyOption[]}
      currentUserId={current?.user.id ?? ''}
      addUser={addUser}
      deleteUser={deleteUser}
    />
  )
}
