# eCommerce Hrvatska Market Insights — CLAUDE.md

Portal za prikaz rezultata istraživanja udruge eCommerce Hrvatska. Više istraživanja po
godinama; trenutno dva: **Istraživanje web trgovina 2026** (`web-trgovine-2026`, legacy
model) i **Logistika i pakiranje 2026** (`logistika-dostava-2026`, generički model;
slug je ostao `logistika-dostava-2026` radi ruta/importa).
Javna naslovnica, login za rezultate, dvije uloge (admin / partner), HR/EN sučelje.

**Live:** https://research.ecommerce.hr  
**Backup:** https://ehmi.vercel.app  
**Repo:** https://github.com/marcelmajsan-sys/ehmi

> Izvor istine za Claude Code. Radi feature-po-feature i commitaj nakon svakog koraka.
> Deploy je automatski iz `main` grane.

---

## 0. Operativne napomene (važno za Claude Code)

- **Deploy:** push na `main` → Vercel auto-deploy. Ručno: `vercel --prod`.
- **DB operacije → Supabase MCP** (`execute_sql`, `apply_migration`, `query_logs`, …).
  U ovom okruženju su tajne iz `.env.local` (uključujući `SUPABASE_SERVICE_ROLE_KEY`)
  **redaktirane** kad ih čita bilo koji proces → lokalne node-skripte koje trebaju
  servisni ključ NE rade (`npm run import:survey`, a i `next dev` padne u middlewareu uz
  "Invalid supabaseUrl"). Sve DB čitanje/pisanje radi preko MCP-a.
- **Seedanje `auth.users` preko SQL-a:** token/change string stupce postavi na `''`
  (NE NULL), inače GoTrue login vraća `500 "Database error querying schema"`. pgcrypto je
  u `extensions` schemi → `extensions.crypt(pw, extensions.gen_salt('bf'))`. Login se može
  provjeriti preko GoTrue REST-a s publishable ključem (MCP `get_publishable_keys`).
- **LLM model:** `claude-sonnet-4-6` (text-to-SQL). Anthropic "usage limit" može blokirati
  /istrazi (poruka "reached your specified API usage limits") — podiže se u Anthropic Console.

## 1. Uloge i pristup

- **Javno (bez logina):** naslovnica `/` prikazuje kartice objavljenih istraživanja
  (naslov, broj odgovora, teme, status, razdoblje — bez rezultata). „Otvori rezultate" i
  „Istraži podatke" vode na `/login`. Gornja traka nudi **Prijavi se** | **Učlani se**
  (→ ecommerce.hr/o-udruzi/clanstvo/).
- **admin:** svi per-survey tabovi + Partneri i pristup · Aktivnost · Postavke; puni
  podaci; izvoz; Pojedinačni odgovori; Istraži podatke bez ograničenja.
- **partner:** vidi samo **dodijeljena** istraživanja (RLS preko `survey_partners`, status
  published/collecting); anonimizirano; **bez izvoza**; **bez Pojedinačnih odgovora**.
- Zaštita: **RLS u bazi (primarno)** + middleware route-gating (UX). Prvi admin
  `marcel.majsan@gmail.com`; trigger `handle_new_user` dodjeljuje admin njemu, ostalima
  partner. Admini kreiraju/uređuju korisnike u `/admin/settings`.

## 2. Stack

- **Next.js 16** (App Router, TypeScript, Tailwind, `src/`, `vercel.json` `"framework":"nextjs"`)
- **Supabase** (Postgres + Auth + RLS) — projekt `titurqsqvgkwkbmzzujq`
- **Vercel** — auto-deploy iz GitHub `main`
- **Anthropic API** — `claude-sonnet-4-6`, text-to-SQL
- **recharts** — grafovi

## 3. Env varijable

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=          # legacy JWT key
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=   # novi sb_publishable_... key
SUPABASE_SERVICE_ROLE_KEY=
ANTHROPIC_API_KEY=
```

Na Vercelu (Production + Preview) i lokalno u `.env.local`.

## 4. Shema baze

Dva modela žive paralelno.

**Generički multi-survey model** (nova istraživanja, npr. logistika):

| Tablica | Opis | RLS |
|---------|------|-----|
| `surveys` | slug, title, year, edition, status (draft/collecting/published/archived), period_*, topics, response_count | admin sve; partner dodijeljena + published/collecting |
| `survey_questions` | key, label, type (single/multi/rating_group/number/text), position, is_pii, options | admin sve; partner ne-PII |
| `survey_responses` | anon_code, submitted_at, is_member | admin; partner dodijeljena |
| `survey_answers` | response_id, question_id, option, sub_key, value_num, value_text | admin; partner ne-PII (preko viewa) |
| `survey_respondents_private` | email, ime/prezime, webshop_url, external_id, raw | **samo admin** (grant select to authenticated + RLS `is_admin()`, migracija 0013) |
| `survey_partners` | survey_id, partner_id | admin čita; upis preko service-role |

Viewi (`security_invoker`): `survey_answers_public` (ne-PII odgovori + survey_id),
`survey_question_aggregates` (count po opciji).

**Legacy model** (samo `web-trgovine-2026`): `questions`, `responses`, `response_options`,
`question_aggregates`, `respondent_pii`.

Helperi (SECURITY DEFINER): `is_admin()`, `is_member()`, `partner_has_survey(uuid)`.  
RPC `execute_analyst_query(query_text text) returns jsonb` — read-only SQL, blokira
PII/DDL (migracija 0011).

## 5. Rute i stranice

- **`/`** — javna naslovnica (`ResearchHomeContent`). Prijavljeni: RLS popis; anonimni:
  `listPublicSurveys` (service-role, published/collecting). Podnaslov: „Odaberi
  istraživanje i prijavi se za pregled rezultata."
- **`/istrazivanja/[year]/[slug]`** (layout = `SurveyShell`, `loading.tsx` skeleton), tabovi:
  - **Pregled** (`/`) — `SurveyOverviewGeneric` (sekcija „Izdvojene informacije" = kurirani
    grafovi po slugu) / `LegacyWebTrgovineOverview` za web-trgovine.
  - **Ocjene dostavnih službi** (`/ocjene`, samo ako ima `rating_group`) — **TOP 3** po
    prosjeku, **bez praga**; ostale skrivene (napomena: premium na zahtjev).
  - **Sva pitanja** (`/pitanja`) — `QuestionDistributionGrid` / legacy.
  - **Pojedinačni odgovori** (`/odgovori`) — **samo admin** (ruta `notFound()` za partnera;
    tab skriven). Kolone: identifier, **Email**, Poslano, Član udruge (✓ / `ŽELI` badge za
    „planiram postati" ili web-trgovine „Da"); **filter** Svi/Da/Ne/ŽELI; klik red → svi
    odgovori.
  - **Istraži podatke (AI)** (`/istrazi`) → `POST /api/surveys/[slug]/query`.
- **`/admin/surveys/partners`** — matrica partner ↔ istraživanje.
- **`/admin/activity`** — aktivnost (page_view/login).
- **`/admin/settings`** — kreiranje korisnika (email + privremena lozinka + uloga; za
  partnera checkbox izbor istraživanja). Po korisniku: **Uredi** (email + pristup
  istraživanjima), **Lozinka** (nova lozinka), **Obriši**. Sve admin-only server actions
  (service-role `auth.admin.*`).
- **`/admin/users`** — legacy ispitanici (maknut iz navigacije).
- Legacy `/pitanja`, `/explore` → redirect na nove survey tabove.

## 6. i18n (HR/EN)

- `src/translations/index.ts` — UI stringovi
- `src/translations/survey-data.ts` — HR→EN mapa opcija (legacy web-trgovine)
- `src/lib/lang-context.tsx` — cookie `ehmi_lang`, default **HR**; toggle EN|HR u nav-u

## 7. API rute

- **`POST /api/surveys/[slug]/query`** (`lib/survey-analyst.ts`) — generički analizator.
  System prompt uključuje **vrijednosti opcija** po pitanju (iz `survey_question_aggregates`)
  + upute (text-bucket pragovi, free-text ILIKE). **TOP-3 kuriri:** ostale `rating_group`
  izbačene iz scheme + guard odbija SQL koji referencira skrivene. `extractSql` robustan
  (code-fence/preamble, prihvaća WITH i SELECT). Partner: samo `survey_answers_public` +
  `survey_question_aggregates`. Sirove greške se logiraju i vraćaju kao JSON (ne opaki
  „Network error").
- **`GET /api/surveys/[slug]/export`** — **samo admin** (403 za partnera): XLSX puni podaci.
- **`POST /api/query`** (`lib/analyst.ts`) — legacy analizator za web-trgovine (bogati
  prompt s bucket-mapama).
- **`POST /api/track-visit`** — analitika posjeta.

## 8. Navigacija

Logo → `/`. Gornji nav (`Nav.tsx`): **Istraživanja** (svi) | **Partneri i pristup ·
Aktivnost · Postavke** (admin). Anonimno: Istraživanja + Prijavi se | Učlani se. Per-survey
tabovi u `SurveyShell`. Mobile hamburger (≥768px desktop).

## 9. Sigurnost

- RLS na svim tablicama; `survey_respondents_private` / `respondent_pii` **samo admin** i
  nikad u Claude system promptu.
- `service_role` ključ samo na serveru (server actions, API rute).
- Izvoz i Pojedinačni odgovori: admin-only (UI + server-ruta).
- Istraži: SQL blacklist (DDL + PII), partner dodatni blacklist, **TOP-3 kuriri guard**,
  obavezni `survey_id` scoping.
- `supabase/seed_private.sql` nikad u gitu (`.gitignore`).

## 10. Migracije

`supabase/migrations/` (→ git): `0001_schema` … `0007_survey_model`,
`0008_migrate_legacy_survey`, `0009_survey_rls_partner`, `0010_backfill_existing_partners`,
`0011_analyst_rpc_survey_pii_guard`, `0012_survey_answers_public_add_survey_id`,
`0013_grant_respondents_private_select`. PII seed (`seed_private.sql`) nikad u git.  
Primjena: Supabase MCP `apply_migration` ili `npx supabase db push --linked`
(token u `SUPABASE_ACCESS_TOKEN`).

Uvoz novog istraživanja: `scripts/import-survey.ts` (generic XLSX → survey_* model) —
napomena: importer preskače ispitanika po postojećem `Submission ID`, pa preskače i njihove
odgovore; djelomičan uvoz može ostaviti `survey_responses` bez `survey_answers`.

## 11. Sljedeći milestoni / napomene

- `/istrazi` — rate limiting i povijest upita (conversation memory)
- Polish: error boundaries
- Anthropic usage-limit nadzor (blokira /istrazi dok se ne podigne u Console)
