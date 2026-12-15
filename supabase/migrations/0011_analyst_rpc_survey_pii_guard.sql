-- 0011_analyst_rpc_survey_pii_guard.sql — SIGURNO za git
-- execute_analyst_query je SECURITY DEFINER i zaobilazi RLS (po dizajnu, radi
-- zaobilaženja PostgREST 1000-row capa). Njegova obrana u dubinu je dosad
-- blokirala samo "respondent_pii" (stari model). Generički model ima
-- survey_respondents_private kao ekvivalent — mora biti blokiran na isti način
-- prije nego AI "Istraži podatke" (Korak 5) dobije pristup ovoj RPC-ji.

create or replace function public.execute_analyst_query(query_text text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '10s'
as $function$
declare
  result jsonb;
begin
  if query_text !~* '^\s*(with|select)\s' then
    raise exception 'Only SELECT queries are allowed';
  end if;

  if query_text ~* '\m(respondent_pii|survey_respondents_private|app_users|visit_log|query_log|information_schema)\M'
     or query_text ~* '\mpg_'
     or query_text ~* '\mauth\.'
     or query_text ~* '\m(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|vacuum|reindex|comment|call)\M' then
    raise exception 'Query references disallowed objects';
  end if;

  execute format('select jsonb_agg(row_to_json(t)) from (%s) t', query_text) into result;
  return coalesce(result, '[]'::jsonb);
exception
  when others then
    raise exception 'Query error: %', sqlerrm;
end;
$function$;
