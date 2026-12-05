ALTER TABLE accounts
  ADD COLUMN supabase_user_id uuid,
  ALTER COLUMN mat_khau_bam DROP NOT NULL;

ALTER TABLE accounts
  ADD CONSTRAINT accounts_supabase_user_id_key UNIQUE (supabase_user_id);
