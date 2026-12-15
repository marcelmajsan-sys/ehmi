-- 0010_backfill_existing_partners.sql — SIGURNO za git
-- Svi postojeći partneri već vide web-trgovine-2026 (jedino istraživanje do sad)
-- preko starog modela. Backfill u survey_partners da ne izgube pristup kad app
-- kod (Korak 4) prijeđe na čitanje iz novog generičkog modela.

insert into survey_partners (survey_id, partner_id)
select (select id from surveys where slug = 'web-trgovine-2026'), user_id
from app_users
where role = 'partner'
on conflict do nothing;
