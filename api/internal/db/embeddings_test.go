package db_test

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
)

// vec writes a pgvector literal like "[1,0,0,...]" with dims numbers: the given ones first, then
// zeros. Small hand-made vectors stay easy to read (2.0 doc 5.7), and the zeros don't change
// which vector is closest.
func vec(dims int, first ...float64) string {
	parts := make([]string, dims)
	for i := range parts {
		parts[i] = "0"
		if i < len(first) {
			parts[i] = strconv.FormatFloat(first[i], 'f', -1, 64)
		}
	}
	return "[" + strings.Join(parts, ",") + "]"
}

// insertEmbedding stores an embedding for one curated line, as the app's role (rud_app).
const insertEmbedding = `INSERT INTO line_embeddings (curated_id, model, text_md5, embedding)
	VALUES ($1, 'gemini-embedding-2', md5((SELECT text FROM nag_messages WHERE id = $1)), $2::vector)`

func TestTheAppRoleStoresAndComparesEmbeddings(t *testing.T) {
	pool := dbtest.Start(t)
	ctx := context.Background()

	// Three real curated lines (R__nag_messages.sql is applied by dbtest), with tiny vectors:
	// 998 and 1065 point almost the same way, 1022 points somewhere else.
	for _, row := range []struct {
		id  int
		vec string
	}{
		{998, vec(768, 1, 0, 0)},
		{1065, vec(768, 0.9, 0.1, 0)},
		{1022, vec(768, 0, 1, 0)},
	} {
		if _, err := pool.Exec(ctx, insertEmbedding, row.id, row.vec); err != nil {
			t.Fatalf("store the embedding of line %d: %v", row.id, err)
		}
	}

	// The closest line to 998 by meaning is 1065: <=> is pgvector's cosine distance, smallest first.
	var closest int
	err := pool.QueryRow(ctx,
		`SELECT curated_id FROM line_embeddings
		 WHERE curated_id <> 998
		 ORDER BY embedding <=> (SELECT embedding FROM line_embeddings WHERE curated_id = 998)
		 LIMIT 1`).Scan(&closest)
	if err != nil {
		t.Fatal(err)
	}
	if closest != 1065 {
		t.Errorf("closest line to 998 = %d, want 1065", closest)
	}

	// One embedding per curated line: the second one for 998 is refused.
	if _, err := pool.Exec(ctx, insertEmbedding, 998, vec(768, 0, 0, 1)); err == nil {
		t.Error("a second embedding for line 998 was stored, want the UNIQUE constraint to refuse it")
	}

	// A vector with Gemini's default length is refused: the column takes exactly 768.
	if _, err := pool.Exec(ctx, insertEmbedding, 999, vec(3072, 0, 0, 1)); err == nil {
		t.Error("an embedding with 3,072 numbers was stored, want vector(768) to refuse it")
	}
}
