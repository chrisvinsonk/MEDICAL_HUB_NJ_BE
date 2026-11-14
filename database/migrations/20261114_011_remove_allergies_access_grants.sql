-- Remove in-app allergies, conditions background, and patient access grants (scope removed 2026-11-14)
-- Access to be handled by external auth service later.
DROP TABLE IF EXISTS patient_access_grants CASCADE;
DROP TABLE IF EXISTS patient_allergies CASCADE;
DROP TABLE IF EXISTS patient_conditions CASCADE;
