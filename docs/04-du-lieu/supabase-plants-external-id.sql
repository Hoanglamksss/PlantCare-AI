ALTER TABLE public.plants
  ADD COLUMN IF NOT EXISTS external_id uuid;

UPDATE public.plants
SET external_id = id
WHERE external_id IS NULL;

ALTER TABLE public.plants
  ALTER COLUMN external_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS plants_user_external_id_uidx
  ON public.plants (user_id, external_id);
