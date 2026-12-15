-- rud. 2.0, milestone M8 (tracking): which nag line went out in each push, and whether a Done
-- followed. 2.0 design doc, section 3.3. Only adds things, so the running release is unaffected:
-- two new tables, and a column with a default.
-- line_reactions.generated_id (an AI line) comes in M11, with the generated_lines table it points to.

-- One row per line that went out in a push, and what happened to it.
-- Deleted after 90 days; the daily sweep adds it to line_totals first.
CREATE TABLE line_reactions (
  id               bigserial PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id      uuid REFERENCES reminders(id) ON DELETE SET NULL,    -- a deleted reminder keeps its finished rows
  schedule_version int NOT NULL,                                        -- which cycle of the reminder
  push_number      smallint NOT NULL CHECK (push_number BETWEEN 1 AND 12), -- 1 = the first push (the fire task's n + 1)
  level            smallint NOT NULL CHECK (level BETWEEN 1 AND 4),     -- done lines (level 5) are never tracked
  curated_id       int REFERENCES nag_messages(id) ON DELETE SET NULL,
  picked_by        text NOT NULL DEFAULT 'not_eligible'                 -- why this line was chosen (2.0 doc 8.4)
                   CHECK (picked_by IN ('pool', 'control', 'fallback', 'not_eligible')),
  outcome          text NOT NULL DEFAULT 'open'
                   CHECK (outcome IN ('open', 'done', 'ignored')),
  sent_at          timestamptz NOT NULL DEFAULT now(),
  outcome_at       timestamptz
);

CREATE INDEX line_reactions_user_idx ON line_reactions (user_id);
CREATE INDEX line_reactions_cycle_idx ON line_reactions (reminder_id, schedule_version, push_number);

-- Running totals per user, so the learning stays after the raw rows are deleted.
CREATE TABLE line_totals (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level     smallint NOT NULL,
  source    text NOT NULL,                  -- 'curated' or 'generated'
  picked_by text NOT NULL,                  -- as in line_reactions
  tone      text NOT NULL,                  -- the line's tags (2.0 doc section 4); 'unknown' until tagged
  form      text NOT NULL,
  shown     int NOT NULL DEFAULT 0,
  done      int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, level, source, picked_by, tone, form)
);

-- The user's own switch, "Nags that learn" in Settings (2.0 doc 10.3). On by default.
ALTER TABLE users ADD COLUMN personalised_lines boolean NOT NULL DEFAULT true;
