'use client'

import { useRef, useState, useTransition } from 'react'
import { useLang } from '@/lib/lang-context'
import type { AppUser, SurveyOption } from '@/app/admin/settings/page'

type Props = {
  users: AppUser[]
  surveys: SurveyOption[]
  assignments: Record<string, string[]>
  currentUserId: string
  addUser: (formData: FormData) => Promise<{ error: string } | undefined>
  setPartnerSurveys: (userId: string, surveyIds: string[]) => Promise<{ error: string } | undefined>
  changeUserEmail: (userId: string, email: string) => Promise<{ error: string } | undefined>
  changeUserPassword: (userId: string, password: string) => Promise<{ error: string } | undefined>
  deleteUser: (userId: string) => Promise<{ error: string } | undefined>
}

const ROLE_LABELS = {
  admin:   { en: 'Admin',   hr: 'Admin' },
  partner: { en: 'Partner', hr: 'Partner' },
}

const ROLE_DESCRIPTIONS = {
  admin:   { en: 'Full access — all tabs including Users & Settings', hr: 'Puni pristup — svi tabovi uključujući Korisnici i Postavke' },
  partner: { en: 'Data access — Overview & Questions only', hr: 'Pristup podacima — samo Overview i Pitanja' },
}

export function SettingsContent({ users, surveys, assignments, currentUserId, addUser, setPartnerSurveys, changeUserEmail, changeUserPassword, deleteUser }: Props) {
  const { lang } = useLang()
  const isEn = lang === 'en'
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [role, setRole] = useState<'admin' | 'partner'>('partner')
  const [isPending, startTransition] = useTransition()
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [listError, setListError] = useState('')
  // Per-user editor (email + survey access) and password change.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editSelection, setEditSelection] = useState<string[]>([])
  const [editEmail, setEditEmail] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [pwId, setPwId] = useState<string | null>(null)
  const [pwValue, setPwValue] = useState('')

  function openEditor(userId: string, email: string) {
    setListError('')
    setConfirmId(null)
    setPwId(null)
    setEditingId(userId)
    setEditSelection(assignments[userId] ?? [])
    setEditEmail(email)
  }

  function openPassword(userId: string) {
    setListError('')
    setConfirmId(null)
    setEditingId(null)
    setPwId(userId)
    setPwValue('')
  }

  function toggleEditSurvey(surveyId: string) {
    setEditSelection(prev =>
      prev.includes(surveyId) ? prev.filter(id => id !== surveyId) : [...prev, surveyId]
    )
  }

  function saveEmail(userId: string) {
    setListError('')
    setSavingId(userId)
    startTransition(async () => {
      const result = await changeUserEmail(userId, editEmail)
      if (result?.error) setListError(result.error)
      setSavingId(null)
    })
  }

  function saveEditor(userId: string) {
    setListError('')
    setSavingId(userId)
    startTransition(async () => {
      const result = await setPartnerSurveys(userId, editSelection)
      if (result?.error) setListError(result.error)
      else setEditingId(null)
      setSavingId(null)
    })
  }

  function savePassword(userId: string) {
    setListError('')
    if (pwValue.length < 8) {
      setListError(isEn ? 'Password must be at least 8 characters.' : 'Lozinka mora imati najmanje 8 znakova.')
      return
    }
    setSavingId(userId)
    startTransition(async () => {
      const result = await changeUserPassword(userId, pwValue)
      if (result?.error) setListError(result.error)
      else { setPwId(null); setPwValue('') }
      setSavingId(null)
    })
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setSuccess('')
    const fd = new FormData(e.currentTarget)
    startTransition(async () => {
      const result = await addUser(fd)
      if (result?.error) {
        setError(result.error)
      } else {
        setSuccess(isEn ? 'User created successfully.' : 'Korisnik uspješno kreiran.')
        formRef.current?.reset()
        setRole('partner')
      }
    })
  }

  function handleDelete(userId: string) {
    setListError('')
    setDeletingId(userId)
    startTransition(async () => {
      const result = await deleteUser(userId)
      if (result?.error) {
        const msg = result.error === 'self'
          ? (isEn ? "You can't delete your own account." : 'Ne možete obrisati vlastiti račun.')
          : result.error === 'forbidden'
            ? (isEn ? 'Not allowed.' : 'Nije dozvoljeno.')
            : result.error
        setListError(msg)
      }
      setDeletingId(null)
      setConfirmId(null)
    })
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">
        {isEn ? 'Settings' : 'Postavke'}
      </h1>
      <p className="text-gray-500 mb-8 text-sm">
        {isEn ? 'Manage user access and roles.' : 'Upravljaj korisnicima i ulogama.'}
      </p>

      {/* Add user form */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-8">
        <h2 className="text-base font-semibold text-gray-900 mb-5">
          {isEn ? 'Add New User' : 'Dodaj novog korisnika'}
        </h2>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input
                name="email"
                type="email"
                required
                autoComplete="off"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="user@example.com"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {isEn ? 'Temporary password' : 'Privremena lozinka'}
              </label>
              <input
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder={isEn ? 'min. 8 characters' : 'min. 8 znakova'}
              />
            </div>
          </div>

          {/* Role picker */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              {isEn ? 'Role' : 'Uloga'}
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              {(['admin', 'partner'] as const).map(r => (
                <label key={r} className="relative flex items-start gap-3 p-4 rounded-lg border border-gray-200 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 transition-colors">
                  <input
                    type="radio"
                    name="role"
                    value={r}
                    checked={role === r}
                    onChange={() => setRole(r)}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div>
                    <p className="text-sm font-semibold text-gray-900">{ROLE_LABELS[r][lang]}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{ROLE_DESCRIPTIONS[r][lang]}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Survey access — admins get everything; partners are scoped. */}
          {role === 'admin' ? (
            <p className="text-sm text-gray-500 bg-gray-50 rounded-lg px-3 py-2.5">
              {isEn
                ? 'Admins have access to all surveys automatically.'
                : 'Admin automatski ima pristup svim istraživanjima.'}
            </p>
          ) : (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                {isEn ? 'Survey access' : 'Pristup istraživanjima'}
              </label>
              {surveys.length === 0 ? (
                <p className="text-sm text-gray-400">
                  {isEn ? 'No surveys available.' : 'Nema dostupnih istraživanja.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {surveys.map(s => (
                    <label key={s.id} className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 transition-colors">
                      <input
                        type="checkbox"
                        name="surveyIds"
                        value={s.id}
                        className="accent-blue-600"
                      />
                      <span className="text-sm text-gray-900">
                        {s.title} <span className="text-gray-400">· {s.year}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              <p className="text-xs text-gray-400 mt-2">
                {isEn
                  ? 'Partners only see the surveys you tick here. You can change this later under Partners & access.'
                  : 'Partner vidi samo označena istraživanja. Kasnije možeš promijeniti pod Partneri i pristup.'}
              </p>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
          )}
          {success && (
            <p className="text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">{success}</p>
          )}

          <button
            type="submit"
            disabled={isPending}
            className="px-5 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {isPending
              ? (isEn ? 'Creating…' : 'Kreiram…')
              : (isEn ? 'Create user' : 'Kreiraj korisnika')}
          </button>
        </form>
      </div>

      {/* User list */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-5">
          {isEn ? `Users (${users.length})` : `Korisnici (${users.length})`}
        </h2>
        {listError && (
          <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{listError}</p>
        )}
        <div className="divide-y divide-gray-100">
          {users.map(u => {
            const isSelf = u.user_id === currentUserId
            const isConfirming = confirmId === u.user_id
            const isDeleting = deletingId === u.user_id
            const isEditing = editingId === u.user_id
            const isPwOpen = pwId === u.user_id
            const isSaving = savingId === u.user_id
            return (
              <div key={u.user_id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{u.email}</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(u.created_at).toLocaleDateString(isEn ? 'en-GB' : 'hr-HR')}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                      u.role === 'admin'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-gray-100 text-gray-600'
                    }`}>
                      {ROLE_LABELS[u.role][lang]}
                    </span>

                    <button
                      onClick={() => (isEditing ? setEditingId(null) : openEditor(u.user_id, u.email))}
                      className="text-xs font-medium text-gray-400 hover:text-blue-600 transition-colors"
                    >
                      {isEditing ? (isEn ? 'Close' : 'Zatvori') : (isEn ? 'Edit' : 'Uredi')}
                    </button>

                    <button
                      onClick={() => (isPwOpen ? setPwId(null) : openPassword(u.user_id))}
                      className="text-xs font-medium text-gray-400 hover:text-blue-600 transition-colors"
                    >
                      {isPwOpen ? (isEn ? 'Close' : 'Zatvori') : (isEn ? 'Change password' : 'Lozinka')}
                    </button>

                    {isSelf ? (
                      <span className="text-xs text-gray-300 select-none">
                        {isEn ? 'You' : 'Vi'}
                      </span>
                    ) : isConfirming ? (
                      <span className="flex items-center gap-2">
                        <button
                          onClick={() => handleDelete(u.user_id)}
                          disabled={isPending}
                          className="text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                        >
                          {isDeleting
                            ? (isEn ? 'Deleting…' : 'Brišem…')
                            : (isEn ? 'Confirm' : 'Potvrdi')}
                        </button>
                        <button
                          onClick={() => setConfirmId(null)}
                          disabled={isPending}
                          className="text-xs text-gray-400 hover:text-gray-600 disabled:opacity-50"
                        >
                          {isEn ? 'Cancel' : 'Odustani'}
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => { setListError(''); setConfirmId(u.user_id) }}
                        className="text-xs font-medium text-gray-400 hover:text-red-600 transition-colors"
                        title={isEn ? 'Delete user' : 'Obriši korisnika'}
                      >
                        {isEn ? 'Delete' : 'Obriši'}
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-4">
                    <div>
                      <p className="text-xs font-medium text-gray-500 mb-2">Email</p>
                      <div className="flex items-center gap-3">
                        <input
                          type="email"
                          value={editEmail}
                          onChange={e => setEditEmail(e.target.value)}
                          className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          onClick={() => saveEmail(u.user_id)}
                          disabled={isPending || !editEmail.includes('@')}
                          className="px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors shrink-0"
                        >
                          {isSaving ? (isEn ? 'Saving…' : 'Spremam…') : (isEn ? 'Save email' : 'Spremi email')}
                        </button>
                      </div>
                    </div>
                    {u.role === 'admin' ? (
                      <p className="text-sm text-gray-500">
                        {isEn
                          ? 'Admins have access to all surveys automatically.'
                          : 'Admin automatski ima pristup svim istraživanjima.'}
                      </p>
                    ) : surveys.length === 0 ? (
                      <p className="text-sm text-gray-400">
                        {isEn ? 'No surveys available.' : 'Nema dostupnih istraživanja.'}
                      </p>
                    ) : (
                      <>
                        <p className="text-xs font-medium text-gray-500 mb-2">
                          {isEn ? 'Survey access' : 'Pristup istraživanjima'}
                        </p>
                        <div className="space-y-2">
                          {surveys.map(s => (
                            <label key={s.id} className="flex items-center gap-3 p-2.5 rounded-lg border border-gray-200 bg-white cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 transition-colors">
                              <input
                                type="checkbox"
                                checked={editSelection.includes(s.id)}
                                onChange={() => toggleEditSurvey(s.id)}
                                className="accent-blue-600"
                              />
                              <span className="text-sm text-gray-900">
                                {s.title} <span className="text-gray-400">· {s.year}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                        <div className="flex items-center gap-3 mt-3">
                          <button
                            onClick={() => saveEditor(u.user_id)}
                            disabled={isPending}
                            className="px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
                          >
                            {isSaving ? (isEn ? 'Saving…' : 'Spremam…') : (isEn ? 'Save' : 'Spremi')}
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            disabled={isPending}
                            className="text-xs text-gray-400 hover:text-gray-600 disabled:opacity-50"
                          >
                            {isEn ? 'Cancel' : 'Odustani'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {isPwOpen && (
                  <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
                    <p className="text-xs font-medium text-gray-500 mb-2">
                      {isEn ? 'New password' : 'Nova lozinka'}
                    </p>
                    <div className="flex items-center gap-3">
                      <input
                        type="text"
                        value={pwValue}
                        onChange={e => setPwValue(e.target.value)}
                        autoComplete="new-password"
                        placeholder={isEn ? 'min. 8 characters' : 'min. 8 znakova'}
                        className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        onClick={() => savePassword(u.user_id)}
                        disabled={isPending || pwValue.length < 8}
                        className="px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors shrink-0"
                      >
                        {isSaving ? (isEn ? 'Saving…' : 'Spremam…') : (isEn ? 'Set password' : 'Postavi lozinku')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
