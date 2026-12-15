# Zadatak: više istraživanja na research.ecommerce.hr (odabir godine + istraživanja)

> Ovaj dokument je prompt za Claude Code. Spremi ga u repo (npr. `docs/multi-survey-plan.md`) i reci: *"Pročitaj docs/multi-survey-plan.md i kreni s Korakom 0."*
> XLSX novog istraživanja spremi u `data/raw/logistika-dostava-2026.xlsx` (NE commitati u git – sadrži osobne podatke; dodaj `data/raw/` u `.gitignore`).

## Kontekst

- Aplikacija: research.ecommerce.hr (Market Insights), Next.js + Supabase + Vercel.
- Trenutno: portal je izgrađen oko jednog dataseta ("Istraživanje web trgovina 2026", 173 odgovora × 48 stupaca). Nema podataka za 2024. — ta referenca je bila zastarjela/pogrešna i uklonjena je iz plana. Postoje tablice `responses` (široka), `response_options` (multi-select), `question_aggregates` (pre-agregirano za partnere), dodjela partnera s RLS-om i AI tab "Istraži podatke" (NL → SQL preko Claude API-ja).
- Novo: radimo **2 istraživanja godišnje**. Prvo novo je **"Logistika i dostava 2026"** (93 odgovora, prikupljanje 1.–14.12.2026., podloga za logističke ocjene eCommAwards 2027).
- Uloge:
  - **admin** – vidi sve, uključujući imena, e-mailove, URL webshopa, IP.
  - **partner** – vidi samo rezultate istraživanja koja su mu dodijeljena, **anonimno** (bez ikakvih identifikacijskih podataka sudionika).

## Pravila rada

1. **Prvo istraži, ne mijenjaj.** U Koraku 0 samo čitaš kod i shemu i vraćaš plan.
2. Sve promjene sheme idu kroz **migracije** (Supabase CLI ili MCP `apply_migration`), prvo na **Supabase branch / lokalni stack**, nikad direktno na produkciju bez moje potvrde.
3. Postojeći URL-ovi i podaci za 2026. moraju nastaviti raditi.
4. Partner nikad ne smije dobiti PII – osigurano na razini baze (RLS + view), ne samo u UI-ju.
5. Nakon svakog koraka: kratki sažetak + što trebam provjeriti.

---

## Korak 0 – Analiza (bez promjena)

- Pregledaj strukturu repoa, rute, auth/role logiku, Supabase shemu (`list_tables`, postojeće migracije, RLS politike).
- Pronađi gdje je hardkodirano jedno istraživanje (naslovi "2026", nazivi stupaca, upiti, AI system prompt sa shemom).
- Vrati mi: popis datoteka koje treba mijenjati, prijedlog migracije i rizike. **Čekaj potvrdu.**

## Korak 1 – Model podataka

Cilj: jedan generički model za sva istraživanja, s **PII odvojenim u zasebnu tablicu** kojoj partner nema pristup.

```sql
-- istraživanja
create table surveys (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,            -- 'logistika-dostava-2026'
  title text not null,                  -- 'Logistika i dostava 2026'
  year int not null,
  edition smallint not null check (edition in (1,2)),  -- 1. ili 2. istraživanje u godini
  status text not null default 'draft' check (status in ('draft','collecting','published','archived')),
  period_start date, period_end date,
  description text,
  topics text[] default '{}',
  response_count int default 0,
  created_at timestamptz default now(),
  unique (year, edition)
);

-- pitanja istraživanja
create table survey_questions (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid references surveys on delete cascade,
  key text not null,                    -- stabilan ključ, npr. 'daily_parcels'
  label text not null,                  -- izvorni tekst pitanja
  type text not null check (type in ('single','multi','rating_group','number','text')),
  section text,                         -- 'Dostava', 'Ocjene kurira', 'Pakiranje'...
  position int,
  is_pii boolean default false,         -- npr. URL webshopa, e-mail drugog kontakta
  options jsonb,                        -- poznate opcije / podkategorije ocjena
  unique (survey_id, key)
);

-- sudionici (bez PII)
create table survey_responses (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid references surveys on delete cascade,
  anon_code text not null,              -- '#001' – stabilan po istraživanju
  submitted_at timestamptz,
  is_member boolean,
  unique (survey_id, anon_code)
);

-- PII – SAMO admin
create table survey_respondents_private (
  response_id uuid primary key references survey_responses on delete cascade,
  external_id text,                     -- Submission ID iz obrasca
  first_name text, last_name text, email text,
  webshop_url text, second_contact_email text,
  ip_address text, raw jsonb            -- cijeli izvorni red za audit
);

-- odgovori u dugom formatu (radi za sva istraživanja i za AI SQL)
create table survey_answers (
  id bigint generated always as identity primary key,
  response_id uuid references survey_responses on delete cascade,
  question_id uuid references survey_questions on delete cascade,
  option text,          -- za single/multi (jedan red po odabranoj opciji)
  sub_key text,         -- za rating_group, npr. 'kvaliteta dostave'
  value_num numeric,    -- ocjene, brojevi
  value_text text       -- slobodan tekst / "ostalo (navedite)"
);
create index on survey_answers (question_id);
create index on survey_answers (response_id);

-- dodjela partnera po istraživanju
create table survey_partners (
  survey_id uuid references surveys on delete cascade,
  partner_id uuid not null,   -- uskladi s postojećom tablicom partnera/profila
  primary key (survey_id, partner_id)
);
```

- Postojeće tablice (`responses`, `response_options`, `question_aggregates`): **ne brisati**. Predloži jedno od dvoje i pitaj me:
  - (a) migrirati 2024. i 2026. web trgovine u novi model (preporučeno, jedan kod za sve), ili
  - (b) dodati `survey_id` u stare tablice i držati dva puta čitanja.
- Ako postoji `question_aggregates`, napravi ekvivalent za novi model (materialized view ili tablica koju puni import) s `survey_id`.

## Korak 2 – RLS i anonimizacija

- Helper funkcije: `is_admin()` i `partner_has_survey(survey_id)` (iskoristi postojeću logiku uloga).
- `surveys`: admin sve; partner samo `status in ('published','collecting')` i dodijeljena.
- `survey_questions`, `survey_responses`, `survey_answers`, agregati: admin sve; partner samo za dodijeljena istraživanja **i** `survey_questions.is_pii = false` (odgovori na PII pitanja nisu vidljivi partneru).
- `survey_respondents_private`: **samo admin**, bez ikakve partner politike.
- Napravi view `survey_answers_public` (security invoker) koji već isključuje PII pitanja – UI i AI za partnera čitaju samo njega.
- Testovi: SQL testovi (ili skripta) koji kao partner pokušaju čitati `survey_respondents_private`, PII pitanja i nedodijeljeno istraživanje → moraju vratiti 0 redova.

## Korak 3 – Import XLSX-a (skripta `scripts/import-survey.ts`)

Ulaz: putanja do XLSX-a + `--slug --title --year --edition --status`. Idempotentno (ponovno pokretanje ne duplicira – upsert po `external_id`).

Mapiranje za `logistika-dostava-2026.xlsx` (sheet "Worksheet", 62 stupca):

| Stupci | Gdje ide |
|---|---|
| Submission ID | `survey_respondents_private.external_id` |
| Submission Date and Time | `survey_responses.submitted_at` |
| First Name, Last Name, Email | `survey_respondents_private` |
| IP Address | `survey_respondents_private.ip_address` |
| "Adresa vašeg webshopa (URL)" | `survey_respondents_private.webshop_url` + pitanje `is_pii=true` |
| "Unesite email adresu druge kontakt osobe" | `survey_respondents_private.second_contact_email` + `is_pii=true` |
| "Jeste li član udruge eCommerce Hrvatska?" | `survey_responses.is_member` (+ kao pitanje) |
| User ID, Administrator Remarks, Score, Max Score, Referer, URL Track, Time, Link | samo u `raw`, ne kao pitanja |
| svi ostali stupci | `survey_questions` + `survey_answers` |

Pravila parsiranja:
- **Multi-select**: opcije su odvojene `\n`. Uzorak `"Neku drugu (navedite koju)\n\nGebrüder Weiss"` → opcija `Neku drugu` + `value_text = 'Gebrüder Weiss'`. Isto za "Nešto drugo (napišite što)" i "Ostalo (navedite što)".
- **Ocjene kurira** ("Koliko ste zadovoljni s uslugama GLS-a?" itd., 11 stupaca: GLS, DPD, DHL, InTime, X Express, MBE, euShipments, Overseas, BoxNow, Wolt Drive, Paket24 HP): vrijednost je oblika
  `kvaliteta dostave:9\n\nbrzina dostave:9\n\ncijena dostave:7\n\ndostupne opcije dostave:7` → tip `rating_group`, po jedan red za svaki `sub_key` s `value_num`.
- Trim razmaka u nazivima stupaca (prvi stupac pitanja počinje razmakom). Normaliziraj crtice (`50–200` vs `50-200`).
- Prazne ćelije → nema reda.
- `anon_code` dodijeli po redoslijedu `submitted_at` (`#001`…), nikad iz imena/e-maila.
- Na kraju ažuriraj `surveys.response_count` i agregate.
- **Provjera kvalitete podataka** – skripta ispisuje upozorenja. Poznati slučaj: X Express i euShipments imaju sve 4 podkategorije točno 3,2 (n=4) – vjerojatno zadana vrijednost obrasca. Ispiši takve redove (sve podocjene identične) da ih mogu provjeriti; ne briši automatski.
- Kontrolni brojevi nakon importa (moraju se poklapati): 93 odgovora; paketa dnevno 1–10: 40, 10–50: 32, 50–200: 13, više od 200: 8; BoxNow prosjek kvalitete ≈ 9,2 (n=32); GLS n=56.

Seed istraživanja:
- `logistika-dostava-2026` · year 2026 · edition 2 · status `collecting` · period 2026-12-01 – 2026-12-14 · topics: Dostavne službe, Ocjene kurira, Paketomati, Pakiranje, Black Friday
- `web-trgovine-2026` · year 2026 · edition 1 · `published`

## Korak 4 – Rute i UI (prema dizajn prototipu)

- `/` – **naslovnica**:
  - Odabir godine (tabovi; godine iz `surveys`, najnovija zadana, broj istraživanja uz godinu). Godina u URL-u: `/?godina=2026`.
  - Kartice istraživanja za godinu (najviše 2): oznaka "Istraživanje 1/2", status badge (Novo · u tijeku / Objavljeno / Arhiva), naslov, opis, broj odgovora, razdoblje, teme, oznaka pristupa ("Puni pristup · s kontakt podacima" za admina, "Anonimizirani rezultati" za partnera), gumb "Otvori rezultate".
  - Prazno stanje za godinu bez istraživanja (admin: poziv na uvoz).
  - Admin-only: gumb "Dodaj istraživanje (uvoz XLSX)" i kartica "Partneri i pristup".
  - Ispod: "Usporedi kroz godine" i "Istraži podatke (AI)".
  - Partner vidi samo istraživanja koja su mu dodijeljena.
- `/istrazivanja/[year]/[slug]` – **stranica istraživanja**:
  - Breadcrumb Istraživanja › godina › naziv; padajući izbornik za prelazak na drugo istraživanje (grupirano po godini).
  - Partner: info traka "Anonimizirani prikaz…".
  - Tabovi: Pregled · Ocjene dostavnih službi · Sva pitanja · Pojedinačni odgovori · Istraži podatke (AI).
  - Pregled: KPI kartice, raspodjele (bar), tablica ocjena kurira (n, kvaliteta, brzina, cijena, opcije, prosjek; n < 10 označiti narančasto; prosjek ≥ 8 → badge "≥ 8" za eCommAwards 2027).
  - Tablica ocjena kurira prikazuje SAMO dostavne službe koje je označilo (koristi) minimalno 20% sudionika ankete (n ≥ 0.2 × ukupno sudionika); iznad tablice obavijest da su prikazane samo dostavne službe s ≥20% udjela sudionika.
  - "Sva pitanja": generički prikaz po tipu pitanja (single/multi → bar, rating_group → tablica, text → lista; text pitanja partneru samo ako nisu PII).
  - Pojedinačni odgovori: admin – ime, e-mail, webshop + odgovori; partner – samo `anon_code` + odgovori.
  - Izvoz: admin "XLSX (puni podaci)", partner "CSV (anonimno)" – oba generirana na serveru iz odgovarajućih viewova.
- Postojeće stare rute (ako postoje) preusmjeri na nove (301).
- Admin: stranica za upload XLSX-a (pokreće istu logiku kao skripta, s pregledom mapiranja prije spremanja) i dodjelu partnera po istraživanju.
- Vizualni stil: zadrži postojeći branding aplikacije; prototip služi za strukturu i ponašanje.

## Korak 5 – AI "Istraži podatke"

- Pitanje uvijek ide uz odabrani `survey_id`; system prompt dobiva popis pitanja tog istraživanja (key, label, type, opcije) umjesto hardkodirane sheme.
- Generirani SQL izvršava se s ulogom korisnika (RLS vrijedi), za partnera samo nad `survey_answers_public`/agregatima. Zabrani pristup `survey_respondents_private` i u validaciji SQL-a.
- Odgovor nikad ne smije vraćati imena, e-mailove ni URL-ove partneru.

## Korak 6 – Provjera prije produkcije

- [ ] Admin vidi obje seedane kartice, partner samo dodijeljene.
- [ ] Kontrolni brojevi iz Koraka 3 se poklapaju u UI-ju.
- [ ] Kao partner: nema PII u HTML-u, API odgovorima, izvozu ni AI odgovorima (provjeri i Network tab).
- [ ] Stari podaci 2026 i stari linkovi rade.
- [ ] RLS testovi prolaze; `get_advisors` (security) bez novih upozorenja.
- [ ] Mobilni prikaz (tabovi godina i tablice se lome/scrollaju).
- Tek nakon moje potvrde: migracija na produkciju, import, deploy na Vercel.
