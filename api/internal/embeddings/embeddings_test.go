package embeddings_test

import (
	"context"
	"slices"
	"testing"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/embeddings"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/llm"
)

// fake gives every text a vector whose first number is the text's length, padded to 768.
func fake() *llm.FakeEmbedder {
	return &llm.FakeEmbedder{Vector: func(text string) []float32 {
		v := make([]float32, llm.EmbedDims)
		v[0] = float32(len(text))
		return v
	}}
}

func ids(lines []embeddings.Line) []int {
	out := make([]int, len(lines))
	for i, l := range lines {
		out[i] = l.ID
	}
	return out
}

func TestFillEmbedsEveryActiveLineOnceThenNothing(t *testing.T) {
	pool := dbtest.Start(t)
	ctx := context.Background()
	store := embeddings.NewStore(pool)

	active := dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM nag_messages WHERE active`)
	missing, err := store.Missing(ctx, llm.EmbedModel)
	if err != nil {
		t.Fatal(err)
	}
	if len(missing) != active {
		t.Fatalf("Missing before any embedding = %d lines, want all %d active ones", len(missing), active)
	}
	if retired := 2; slices.Contains(ids(missing), retired) {
		t.Errorf("retired line %d is missing an embedding, want only active lines", retired)
	}

	embedder := fake()
	filled, err := embeddings.Fill(ctx, store, embedder)
	if err != nil {
		t.Fatal(err)
	}
	if filled.Lines != active || len(embedder.Calls) != 1 {
		t.Errorf("first Fill embedded %d lines in %d calls, want %d in 1", filled.Lines, len(embedder.Calls), active)
	}
	if n := dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM line_embeddings`); n != active {
		t.Errorf("line_embeddings has %d rows, want %d", n, active)
	}

	// The next night: nothing new, so no call and no cost.
	filled, err = embeddings.Fill(ctx, store, embedder)
	if err != nil {
		t.Fatal(err)
	}
	if filled.Lines != 0 || len(embedder.Calls) != 1 {
		t.Errorf("second Fill embedded %d lines and made %d calls in all, want 0 and still 1", filled.Lines, len(embedder.Calls))
	}
}

func TestARewrittenLineIsEmbeddedAgain(t *testing.T) {
	pool := dbtest.Start(t)
	ctx := context.Background()
	store := embeddings.NewStore(pool)
	if _, err := embeddings.Fill(ctx, store, fake()); err != nil {
		t.Fatal(err)
	}

	// Someone rewrites line 998 in messages.csv; R__nag_messages.sql updates its text, same id.
	dbtest.AsOwner(t, pool, `UPDATE nag_messages SET text = 'Oh look. This again.' WHERE id = 998`)

	missing, err := store.Missing(ctx, llm.EmbedModel)
	if err != nil {
		t.Fatal(err)
	}
	if got := ids(missing); !slices.Equal(got, []int{998}) {
		t.Errorf("Missing after rewriting line 998 = %v, want [998]", got)
	}
	embedder := fake()
	if _, err := embeddings.Fill(ctx, store, embedder); err != nil {
		t.Fatal(err)
	}
	if len(embedder.Calls) != 1 || !slices.Equal(embedder.Calls[0], []string{"Oh look. This again."}) {
		t.Errorf("Fill sent %v, want only the new text of line 998", embedder.Calls)
	}
	if n := dbtest.CountAsOwner(t, pool,
		`SELECT count(*) FROM line_embeddings e JOIN nag_messages m ON m.id = e.curated_id WHERE e.text_md5 <> md5(m.text)`); n != 0 {
		t.Errorf("%d embeddings are out of date after the refill, want 0", n)
	}
}

func TestANewModelEmbedsEveryLineAgain(t *testing.T) {
	pool := dbtest.Start(t)
	ctx := context.Background()
	store := embeddings.NewStore(pool)
	if _, err := embeddings.Fill(ctx, store, fake()); err != nil {
		t.Fatal(err)
	}

	// Embeddings from different models can't be compared, so a model change means all lines.
	missing, err := store.Missing(ctx, "gemini-embedding-3")
	if err != nil {
		t.Fatal(err)
	}
	active := dbtest.CountAsOwner(t, pool, `SELECT count(*) FROM nag_messages WHERE active`)
	if len(missing) != active {
		t.Errorf("Missing for a new model = %d lines, want all %d active ones", len(missing), active)
	}
}

func TestSaveRefusesMismatchedLengths(t *testing.T) {
	pool := dbtest.Start(t)
	store := embeddings.NewStore(pool)
	err := store.Save(context.Background(), llm.EmbedModel, []embeddings.Line{{ID: 998, Text: "x"}}, nil)
	if err == nil {
		t.Error("Save stored 1 line with 0 embeddings, want an error")
	}
}

func TestMD5MatchesPostgres(t *testing.T) {
	pool := dbtest.Start(t)
	text := "Oh look, this again. ✓"
	var want string
	if err := pool.QueryRow(context.Background(), `SELECT md5($1)`, text).Scan(&want); err != nil {
		t.Fatal(err)
	}
	if got := embeddings.MD5(text); got != want {
		t.Errorf("MD5(%q) = %s, Postgres says %s", text, got, want)
	}
}

func TestLiteral(t *testing.T) {
	if got := embeddings.Literal([]float32{0.5, -0.25, 0}); got != "[0.5,-0.25,0]" {
		t.Errorf("Literal = %s, want [0.5,-0.25,0]", got)
	}
}
