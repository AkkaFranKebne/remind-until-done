-- V5__nag_interval_5_min.sql: nag intervals may be 5 minutes now, not only 15 or more (design
-- doc 2.1, decision 93). Only loosens the two checks from V1, so it's safe while the old release
-- still runs: that code sends 15 or more, which both versions accept.
-- Same names as V1's checks, so the schema reads the same as before. One statement per table:
-- the old check goes and the new one comes in the same step.

ALTER TABLE users
  DROP CONSTRAINT users_default_nag_interval_min_check,
  ADD CONSTRAINT users_default_nag_interval_min_check
    CHECK (default_nag_interval_min BETWEEN 5 AND 1440);

ALTER TABLE reminders
  DROP CONSTRAINT reminders_nag_interval_min_check,
  ADD CONSTRAINT reminders_nag_interval_min_check
    CHECK (nag_interval_min BETWEEN 5 AND 1440);
