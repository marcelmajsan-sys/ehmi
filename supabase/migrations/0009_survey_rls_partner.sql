-- 0009_survey_rls_partner.sql — SIGURNO za git
-- Korak 2: stvarne partner RLS politike za generički model + anonimizirani view.
--
-- Dizajn: 0007 je svakoj tablici dao JEDNU permisivnu "admin vidi sve" politiku.
-- Ovdje DODAJEMO dodatne permisivne politike za partnera (za SELECT, Postgres ih
-- kombinira s OR), umjesto da ih zamjenjujemo — admin pristup ostaje netaknut.

-- partner_has_survey(): partner vidi istraživanje samo ako je (a) njemu dodijeljeno
-- preko survey_partners I (b) istraživanje je u statusu vidljivom izvan admina.
-- SECURITY DEFINER po uzoru na is_admin()/is_member() — izbjegava RLS rekurziju.
create or replace function partner_has_survey(p_survey_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from survey_partners sp
    join surveys s on s.id = sp.survey_id
    where sp.survey_id = p_survey_id
      and sp.partner_id = auth.uid()
      and s.status in ('published', 'collecting')
  );
$$;
revoke all on function partner_has_survey(uuid) from public;
revoke all on function partner_has_survey(uuid) from anon;
grant execute on function partner_has_survey(uuid) to authenticated;

-- surveys: partner vidi samo dodijeljena i published/collecting istraživanja.
drop policy if exists surveys_partner on surveys;
create policy surveys_partner on surveys for select using (
  status in ('published', 'collecting') and partner_has_survey(id)
);

-- survey_questions: partner vidi pitanja dodijeljenog istraživanja, OSIM is_pii.
drop policy if exists sq_partner on survey_questions;
create policy sq_partner on survey_questions for select using (
  is_pii = false and partner_has_survey(survey_id)
);

-- survey_responses: partner vidi sudionike (anon_code, bez PII) dodijeljenog istraživanja.
drop policy if exists sr_partner on survey_responses;
create policy sr_partner on survey_responses for select using (
  partner_has_survey(survey_id)
);

-- survey_answers: partner vidi odgovore SAMO na ne-PII pitanja dodijeljenog istraživanja.
drop policy if exists sa_partner on survey_answers;
create policy sa_partner on survey_answers for select using (
  exists (
    select 1 from survey_questions sq
    where sq.id = survey_answers.question_id
      and sq.is_pii = false
      and partner_has_survey(sq.survey_id)
  )
);

-- survey_respondents_private i survey_partners NAMJERNO nemaju partner politiku —
-- ostaju dostupni samo adminu (politika iz 0007), bez ikakve iznimke.

-- Anonimizirani, read-only view nad odgovorima (bez PII pitanja). security_invoker
-- znači da view koristi RLS pozivatelja (ne vlasnika), pa partner kroz view svejedno
-- vidi samo ono što mu sa_partner/sq_partner već dopuštaju — ovo je dodatni sloj,
-- ne zamjena za RLS.
create or replace view survey_answers_public
with (security_invoker = true) as
select sa.id, sa.response_id, sa.question_id, sa.option, sa.sub_key, sa.value_num, sa.value_text
from survey_answers sa
join survey_questions sq on sq.id = sa.question_id
where sq.is_pii = false;

grant select on survey_answers_public to authenticated;

-- Generički ekvivalent question_aggregates (Korak 1): računa se "on the fly" iz
-- survey_answers/survey_questions umjesto da se održava posebna tablica — nasljeđuje
-- RLS pozivatelja (security_invoker), pa je automatski partner-safe bez dodatnog
-- koda u import skripti.
create or replace view survey_question_aggregates
with (security_invoker = true) as
select sq.survey_id, sq.id as question_id, sq.key as question_key,
       sa.option as option_value, count(distinct sa.response_id)::int as count
from survey_answers sa
join survey_questions sq on sq.id = sa.question_id
where sa.option is not null
group by sq.survey_id, sq.id, sq.key, sa.option;

grant select on survey_question_aggregates to authenticated;
