-- rud. 2.0, milestone M10 (embeddings, 2.0 doc 5.3): the pgvector extension, and one stored
-- embedding per curated nag line: 768 numbers from Gemini Embedding 2 that stand for its meaning.
-- Only adds an extension and a new table, so the running release is unaffected. The table stays
-- empty until the refill job embeds the lines (2.0 doc 5.6).
--
-- Neon offers vector 0.8.7 (checked 2026-12-27); local and test databases use the
-- pgvector/pgvector image with the same version. Creating an extension needs the owner's login,
-- which Flyway has; the app's role rud_app only reads and writes the rows (V4's default rights).
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE line_embeddings (
  id          bigserial PRIMARY KEY,
  -- The curated line. Lines are never deleted (R__nag_messages.sql upserts, and retiring sets
  -- active = false), so the cascade only matters for a line removed by hand.
  -- M11 adds generated_id for AI lines, so a row will then have one of the two (2.0 doc 11.3).
  curated_id  int UNIQUE REFERENCES nag_messages(id) ON DELETE CASCADE,
  model       text NOT NULL,          -- which embedding model made it, e.g. gemini-embedding-2
  text_md5    text NOT NULL,          -- md5 of the text it was made from: a rewritten line no longer matches
  embedding   vector(768) NOT NULL    -- exactly 768 numbers; any other length is refused
);
