BEGIN;
ALTER TABLE encounters DROP CONSTRAINT IF EXISTS encounters_encounter_type_check;
ALTER TABLE encounters
  ADD CONSTRAINT encounters_encounter_type_check
  CHECK (encounter_type IN ('consultation','admission','investigation','procedure','emergency','follow_up','other','diagnostic'));
COMMIT;
