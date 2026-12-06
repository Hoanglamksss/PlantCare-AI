ALTER TABLE user_plants
  ADD COLUMN vi_tri text,
  ADD CONSTRAINT user_plants_location_length
    CHECK (vi_tri IS NULL OR char_length(btrim(vi_tri)) BETWEEN 1 AND 120);

ALTER TABLE diagnoses
  ADD COLUMN ket_qua_ai jsonb,
  ADD CONSTRAINT diagnoses_ai_analysis_object
    CHECK (ket_qua_ai IS NULL OR jsonb_typeof(ket_qua_ai) = 'object');
