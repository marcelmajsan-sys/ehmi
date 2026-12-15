-- 0008_migrate_legacy_survey.sql — SIGURNO za git (ne sadrži PII vrijednosti, samo logiku)
-- Prebacuje postojećih 173 odgovora iz starog "širokog" modela (responses,
-- response_options, questions, respondent_pii) u novi generički model
-- (surveys/survey_questions/survey_responses/survey_respondents_private/survey_answers)
-- kao istraživanje 'web-trgovine-2026'. Stare tablice se NE brišu.
--
-- Single/text pitanja imaju stupac u `responses` čiji je naziv == questions.key,
-- pa se dinamički "unpivotaju" preko to_jsonb(r) ->> key (bez 16 ručnih INSERT-a).
-- Multi pitanja dolaze iz response_options (long format) i mapiraju se 1:1.

do $$
declare
  v_survey_id uuid;
begin
  if exists (select 1 from surveys where slug = 'web-trgovine-2026') then
    raise notice 'web-trgovine-2026 already migrated, skipping';
    return;
  end if;

  insert into surveys (slug, title, year, edition, status, period_start, period_end, response_count)
  select 'web-trgovine-2026',
         'Istraživanje web trgovina 2026',
         2026, 1, 'published',
         (select min(submitted_at)::date from responses),
         (select max(submitted_at)::date from responses),
         (select count(*) from responses)
  returning id into v_survey_id;

  insert into survey_questions (survey_id, key, label, type, position, is_pii, options)
  select v_survey_id, key, label, type, ordinal, false, options
  from questions;

  insert into survey_responses (id, survey_id, anon_code, submitted_at, is_member)
  select respondent_id,
         v_survey_id,
         '#' || lpad(row_number() over (order by submitted_at, respondent_id)::text, 3, '0'),
         submitted_at,
         q30_jeste_li_clan_udruge_ecommerce_hrvatska = 'Da'
  from responses;

  insert into survey_respondents_private (response_id, external_id, email, first_name, last_name, webshop_url, ip_address)
  select p.respondent_id, p.respondent_id::text, p.email, p.first_name, p.last_name, p.webshop_url, p.ip_address
  from respondent_pii p;

  -- Single-select + text answers: unpivot the wide `responses` row via jsonb.
  insert into survey_answers (response_id, question_id, option, value_text)
  select r.respondent_id,
         sq.id,
         case when qq.type = 'single' then x.val end,
         case when qq.type = 'text' then x.val end
  from responses r
  cross join questions qq
  cross join lateral (select to_jsonb(r) ->> qq.key as val) x
  join survey_questions sq on sq.key = qq.key and sq.survey_id = v_survey_id
  where qq.type in ('single', 'text')
    and x.val is not null;

  -- Multi-select answers: already long-format in response_options.
  insert into survey_answers (response_id, question_id, option)
  select ro.respondent_id, sq.id, ro.option_value
  from response_options ro
  join survey_questions sq on sq.key = ro.question_key and sq.survey_id = v_survey_id;
end $$;
