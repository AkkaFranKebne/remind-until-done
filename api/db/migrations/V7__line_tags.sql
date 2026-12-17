-- rud. 2.0, milestone M9 (tags): each nag line's tone and form (2.0 doc 4.1). Only adds
-- columns that may be empty, so the running release is unaffected. They stay empty until a
-- tagged messages.csv is loaded by R__nag_messages.sql; an untagged line counts as 'unknown'.
-- The lists must match internal/tags (a test checks).
ALTER TABLE nag_messages
  ADD COLUMN tone text CHECK (tone IN ('dry', 'playful', 'absurd', 'warm', 'dramatic', 'direct')),
  ADD COLUMN form text CHECK (form IN ('statement', 'question', 'command', 'mini-story')),
  -- a line has both tags or neither
  ADD CONSTRAINT nag_messages_tags_together CHECK ((tone IS NULL) = (form IS NULL));
