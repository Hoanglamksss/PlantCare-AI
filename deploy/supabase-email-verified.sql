-- Run in the Supabase Auth project before enabling the Custom Access Token Hook.
BEGIN;

CREATE OR REPLACE FUNCTION public.plantcare_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_set(event, '{claims,email_verified}', to_jsonb(EXISTS (
    SELECT 1 FROM auth.users AS u
    WHERE u.id = (event->>'user_id')::uuid
      AND u.email_confirmed_at IS NOT NULL
      AND u.email = event->'claims'->>'email'
      AND u.email <> ''
  )));
$$;

REVOKE ALL ON FUNCTION public.plantcare_access_token_hook(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.plantcare_access_token_hook(jsonb) TO supabase_auth_admin;

COMMIT;
