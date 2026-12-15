-- 0013_grant_respondents_private_select.sql — SIGURNO za git
--
-- Bugfix: tab "Pojedinačni odgovori" (/istrazivanja/.../odgovori) je adminu
-- vraćao 500 ("This page couldn't load"). Uzrok: PostgREST je na
-- survey_respondents_private vraćao 403 "permission denied for table".
--
-- 0007 je napravio `revoke all on survey_respondents_private from authenticated`
-- i dodao RLS politiku srp_admin (is_admin()), ali — za razliku od
-- survey_responses/survey_answers — nikad nije dodan `grant select to
-- authenticated`. RLS politika se provjerava TEK nakon table-level privilegija,
-- pa bez SELECT granta i admin (koji čita preko korisničke sesije u
-- getRespondentsPrivate) dobije "permission denied" prije nego RLS dođe do riječi.
--
-- Ispravak: dati SELECT grant roli authenticated. RLS ostaje jedini filter —
-- srp_admin (is_admin()) i dalje ograničava na admina; partner (authenticated
-- bez partner politike na ovoj tablici) dobije 0 redaka, anon i dalje 403.
-- PII ostaje zaštićen RLS-om, isti obrazac kao survey_responses/survey_answers.

grant select on public.survey_respondents_private to authenticated;
