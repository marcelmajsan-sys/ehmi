-- 0007_survey_model.sql — SIGURNO za git
-- Generički model za više istraživanja (survey-per-row umjesto jednog hardkodiranog
-- dataseta). Stare tablice (responses, response_options, questions, respondent_pii,
-- question_aggregates) OSTAJU netaknute kao backup dok se app kod ne prebaci.
--
-- RLS: uključen odmah s privremenim "samo admin" politikama (defense in depth —
-- nova tablica bez eksplicitnih grant-ova anon/authenticated ionako ne bi bila
-- čitljiva, ali ne oslanjamo se na to). Korak 2 dodaje stvarne partner politike
-- (partner_has_survey() + is_pii filter) i zamjenjuje ove privremene.

create table if not exists surveys (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  year int not null,
  edition smallint not null check (edition in (1,2)),
  status text not null default 'draft' check (status in ('draft','collecting','published','archived')),
  period_start date,
  period_end date,
  description text,
  topics text[] not null default '{}',
  response_count int not null default 0,
  created_at timestamptz not null default now(),
  unique (year, edition)
);

create table if not exists survey_questions (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references surveys(id) on delete cascade,
  key text not null,
  label text not null,
  type text not null check (type in ('single','multi','rating_group','number','text')),
  section text,
  position int,
  is_pii boolean not null default false,
  options jsonb not null default '[]'::jsonb,
  unique (survey_id, key)
);

create table if not exists survey_responses (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references surveys(id) on delete cascade,
  anon_code text not null,
  submitted_at timestamptz,
  is_member boolean,
  unique (survey_id, anon_code)
);

create table if not exists survey_respondents_private (
  response_id uuid primary key references survey_responses(id) on delete cascade,
  external_id text,
  first_name text,
  last_name text,
  email text,
  webshop_url text,
  second_contact_email text,
  ip_address text,
  raw jsonb
);

create table if not exists survey_answers (
  id bigint generated always as identity primary key,
  response_id uuid not null references survey_responses(id) on delete cascade,
  question_id uuid not null references survey_questions(id) on delete cascade,
  option text,
  sub_key text,
  value_num numeric,
  value_text text
);
create index if not exists idx_survey_answers_question on survey_answers(question_id);
create index if not exists idx_survey_answers_response on survey_answers(response_id);

-- Dodjela partnera po istraživanju — partner_id ide na postojeću app_users tablicu
-- (app_users.user_id = auth.users.id), ne na novu/odvojenu "partner" tablicu.
create table if not exists survey_partners (
  survey_id uuid not null references surveys(id) on delete cascade,
  partner_id uuid not null references app_users(user_id) on delete cascade,
  primary key (survey_id, partner_id)
);

-- ============ RLS — privremeno samo admin (Korak 2 dodaje partner pristup) ============
alter table surveys                       enable row level security;
alter table survey_questions              enable row level security;
alter table survey_responses              enable row level security;
alter table survey_respondents_private    enable row level security;
alter table survey_answers                enable row level security;
alter table survey_partners               enable row level security;

drop policy if exists surveys_admin on surveys;
create policy surveys_admin on surveys for select using (is_admin());

drop policy if exists sq_admin on survey_questions;
create policy sq_admin on survey_questions for select using (is_admin());

drop policy if exists sr_admin on survey_responses;
create policy sr_admin on survey_responses for select using (is_admin());

drop policy if exists srp_admin on survey_respondents_private;
create policy srp_admin on survey_respondents_private for select using (is_admin());

drop policy if exists sa_admin on survey_answers;
create policy sa_admin on survey_answers for select using (is_admin());

drop policy if exists sp_admin on survey_partners;
create policy sp_admin on survey_partners for select using (is_admin());

-- Eksplicitni SELECT grant (ne oslanjamo se na to da Supabase default-privileges
-- automatski pokriju nove tablice) — RLS politike gore i dalje filtriraju retke.
grant select on surveys, survey_questions, survey_responses, survey_answers to anon, authenticated;

-- Hardening u skladu s 0004: klijent nikad ne piše izravno, write ide preko service_role.
revoke insert, update, delete, truncate on
  surveys, survey_questions, survey_responses, survey_respondents_private,
  survey_answers, survey_partners
from anon, authenticated;
revoke all on survey_respondents_private from anon, authenticated;
revoke all on survey_partners from anon, authenticated;
