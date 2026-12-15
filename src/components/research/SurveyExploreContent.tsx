'use client'

import { useState } from 'react'
import { useLang } from '@/lib/lang-context'

type QueryResult = { sql: string; rows: Record<string, unknown>[]; analysis: string }

function DataTable({ rows }: { rows: Record<string, unknown>[] }) {
  if (!rows.length) return <p className="text-sm text-gray-500">No results.</p>
  const keys = Object.keys(rows[0])
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200">
            {keys.map(k => (
              <th key={k} className="text-left py-2 pr-6 font-medium text-gray-500 whitespace-nowrap">{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-gray-100 last:border-0">
              {keys.map(k => (
                <td key={k} className="py-1.5 pr-6 text-gray-800">{String(row[k] ?? '')}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SurveyExploreContent({ slug }: { slug: string }) {
  const { lang } = useLang()
  const isEn = lang === 'en'
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<QueryResult | null>(null)
  const [error, setError] = useState('')

  async function ask(q: string) {
    if (!q.trim()) return
    setError('')
    setLoading(true)
    setResult(null)
    try {
      const res = await fetch(`/api/surveys/${slug}/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      })
      const data = await res.json()
      if (!res.ok) setError(data.error ?? 'Error')
      else setResult(data as QueryResult)
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-4xl">
      <p className="text-gray-500 mb-6 text-sm">
        {isEn
          ? 'Ask anything about this research\'s data. Claude writes the SQL, fetches the data and explains it.'
          : 'Pitaj što god te zanima o podacima ovog istraživanja. Claude piše SQL, dohvaća podatke i objašnjava ih.'}
      </p>

      <div className="flex gap-2 mb-8">
        <input
          type="text"
          value={question}
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && ask(question)}
          placeholder={isEn ? 'Ask a question…' : 'Postavi pitanje…'}
          className="flex-1 px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <button
          onClick={() => ask(question)}
          disabled={loading || !question.trim()}
          className="px-5 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors min-w-[80px]"
        >
          {loading ? '…' : isEn ? 'Ask' : 'Pitaj'}
        </button>
      </div>

      {loading && (
        <div className="flex items-center gap-3 text-sm text-gray-500 py-6">
          <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          {isEn ? 'Generating query and analysing results…' : 'Generiram upit i analiziram rezultate…'}
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      {result && !loading && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
              {isEn ? 'Analysis' : 'Analiza'}
            </p>
            <p className="text-sm text-gray-800 leading-relaxed">{result.analysis}</p>
          </div>

          {Array.isArray(result.rows) && result.rows.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
                {isEn ? `Data (${result.rows.length} rows)` : `Podaci (${result.rows.length} redaka)`}
              </p>
              <DataTable rows={result.rows} />
            </div>
          )}

          <details className="bg-gray-50 rounded-xl border border-gray-200">
            <summary className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wider cursor-pointer select-none">
              SQL
            </summary>
            <pre className="px-4 pb-4 text-xs text-gray-700 overflow-x-auto leading-relaxed">{result.sql}</pre>
          </details>
        </div>
      )}
    </div>
  )
}
