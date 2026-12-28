// Package embeddings keeps one embedding per curated nag line in line_embeddings (rud. 2.0 doc
// 5.3, 5.6): Gemini makes it once, Postgres stores it, and every comparison after that is plain
// maths in the database, with no model call.
package embeddings

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
)

// Line is a curated line that needs an embedding.
type Line struct {
	ID   int
	Text string
}

// Store reads and writes line_embeddings.
type Store struct {
	pool *pgxpool.Pool
}

// NewStore returns a Store on pool.
func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

// Missing returns the active curated lines whose embedding is missing or out of date for model,
// by id. Retired lines are never sent, so they need none.
func (s *Store) Missing(ctx context.Context, model string) ([]Line, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT m.id, m.text
		FROM nag_messages m
		LEFT JOIN line_embeddings e ON e.curated_id = m.id
		WHERE m.active
		AND (e.embedding IS NULL OR e.text_md5 <> md5(m.text) OR e.model <> $1)
		ORDER BY m.id`, model)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Line, error) {
		var l Line
		err := r.Scan(&l.ID, &l.Text)
		return l, err
	})
}

// Save stores one embedding per line, made by model from the line's text, in one transaction: a
// line that already has one gets the new one. The text's md5 is taken from the text that was
// embedded, not read again from the table, so a line rewritten in the meantime is still found
// out of date by the next Missing.
func (s *Store) Save(ctx context.Context, model string, lines []Line, vectors [][]float32) error {
	if len(lines) != len(vectors) {
		return fmt.Errorf("%d lines but %d embeddings", len(lines), len(vectors))
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		for i, l := range lines {
			_, err := tx.Exec(ctx, `
				INSERT INTO line_embeddings (curated_id, model, text_md5, embedding)
				VALUES ($1, $2, $3, $4::vector)
				ON CONFLICT (curated_id) DO UPDATE
				SET model = EXCLUDED.model, text_md5 = EXCLUDED.text_md5, embedding = EXCLUDED.embedding`,
				l.ID, model, MD5(l.Text), Literal(vectors[i]))
			if err != nil {
				return fmt.Errorf("save the embedding of line %d: %w", l.ID, err)
			}
		}
		return nil
	})
}

// Filled is what one Fill did.
type Filled struct {
	Lines int       // lines embedded
	Usage llm.Usage // tokens billed
}

// Fill embeds every line Missing returns, with one Embed call (Embed splits it into batches),
// and saves them. Nothing missing means no call and no cost: most nights (2.0 doc 5.6).
func Fill(ctx context.Context, store *Store, embedder llm.Embedder) (Filled, error) {
	lines, err := store.Missing(ctx, llm.EmbedModel)
	if err != nil || len(lines) == 0 {
		return Filled{}, err
	}
	texts := make([]string, len(lines))
	for i, l := range lines {
		texts[i] = l.Text
	}
	vectors, usage, err := embedder.Embed(ctx, texts)
	if err != nil {
		return Filled{Usage: usage}, err
	}
	if err := store.Save(ctx, llm.EmbedModel, lines, vectors); err != nil {
		return Filled{Usage: usage}, err
	}
	return Filled{Lines: len(lines), Usage: usage}, nil
}

// MD5 is the fingerprint stored as text_md5: the same as Postgres's md5(text). It only notices
// that one of rud.'s own lines was rewritten; nothing relies on it being hard to fake.
func MD5(text string) string {
	sum := md5.Sum([]byte(text)) // nosemgrep: go.lang.security.audit.crypto.use_of_weak_crypto.use-of-md5 -- change detection on our own nag lines, must equal Postgres md5(); not a security use
	return hex.EncodeToString(sum[:])
}

// Literal writes v as pgvector's text form, "[0.1,-0.2,...]", for a $n::vector parameter. It is
// a query parameter, not SQL, so it can't change the statement.
func Literal(v []float32) string {
	parts := make([]string, len(v))
	for i, x := range v {
		parts[i] = strconv.FormatFloat(float64(x), 'g', -1, 32)
	}
	return "[" + strings.Join(parts, ",") + "]"
}
