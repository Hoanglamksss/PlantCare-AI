-- Keep the existing text type; values are PlantCare UUIDs stored as strings.
ALTER TABLE public.plants
  ADD COLUMN IF NOT EXISTS external_id text;

UPDATE public.plants
SET external_id = id::text
WHERE external_id IS NULL;

ALTER TABLE public.plants
  ALTER COLUMN external_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS plants_user_external_key
  ON public.plants (user_id, external_id);
