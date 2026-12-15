-- 0012_survey_answers_public_add_survey_id.sql — SIGURNO za git
-- Dodaje survey_id u survey_answers_public (CREATE OR REPLACE VIEW smije dodati
-- kolonu na kraj liste bez brisanja/rekreiranja, pa grant ostaje netaknut) kako bi
-- UI mogao filtrirati odgovore po istraživanju s jednim .eq('survey_id', ...)
-- umjesto IN-liste svih question_id-jeva tog istraživanja.

create or replace view survey_answers_public
with (security_invoker = true) as
select sa.id, sa.response_id, sa.question_id, sa.option, sa.sub_key, sa.value_num, sa.value_text,
       sq.survey_id
from survey_answers sa
join survey_questions sq on sq.id = sa.question_id
where sq.is_pii = false;
