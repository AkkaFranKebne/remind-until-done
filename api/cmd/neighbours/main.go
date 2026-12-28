// neighbours prints what is close to what in your LOCAL line_embeddings, so a person can see the
// embeddings make sense before dev gets them (rud. 2.0 M10). It only reads: it never calls Gemini
// and never writes. Fill the table first the one way it is filled everywhere, the refill:
//
//	make run EMBED_LINES=on   (in one terminal)
//	make refill               (in another; Gemini on dev, about $0.001 the first time)
//	make neighbours
//
// It only ever opens the local docker database (config.LocalDatabaseURL).
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/config"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/db"
)

// samples are the "new user" profile's lines (M10 plan: worked 998, 1065; ignored 1022, 1083,
// 1015), so their neighbours are the ones the retrieval eval will care about.
var samples = []int{998, 1065, 1022, 1083, 1015}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := run(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context) error {
	pool, err := db.Open(ctx, config.LocalDatabaseURL, false)
	if err != nil {
		return fmt.Errorf("local database (make db-up migrate in the repo root): %w", err)
	}
	defer pool.Close()
	var table *string
	if err := pool.QueryRow(ctx, `SELECT to_regclass('line_embeddings')::text`).Scan(&table); err != nil {
		return err
	}
	if table == nil {
		return errors.New("no line_embeddings table: run make migrate in the repo root (V8)")
	}
	var embedded, active int
	err = pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM line_embeddings), (SELECT count(*) FROM nag_messages WHERE active)`).Scan(&embedded, &active)
	if err != nil {
		return err
	}
	if embedded == 0 {
		return errors.New("no embeddings yet: run make run EMBED_LINES=on, then make refill")
	}
	fmt.Printf("%d embeddings for %d active lines\n\n", embedded, active)

	for _, id := range samples {
		if err := printNeighbours(ctx, pool, id); err != nil {
			return err
		}
	}
	return printClosestPairs(ctx, pool)
}

// printNeighbours prints the 3 active lines closest in meaning to line id. Cosine similarity is
// 1 minus pgvector's cosine distance (<=>): 1 means the same meaning.
func printNeighbours(ctx context.Context, pool *pgxpool.Pool, id int) error {
	var text string
	if err := pool.QueryRow(ctx, `SELECT text FROM nag_messages WHERE id = $1`, id).Scan(&text); err != nil {
		return fmt.Errorf("line %d: %w", id, err)
	}
	rows, err := pool.Query(ctx, `
		SELECT m.id, m.text, 1 - (e.embedding <=> s.embedding)
		FROM line_embeddings s
		JOIN line_embeddings e ON e.curated_id <> s.curated_id
		JOIN nag_messages m ON m.id = e.curated_id AND m.active
		WHERE s.curated_id = $1
		ORDER BY e.embedding <=> s.embedding
		LIMIT 3`, id)
	if err != nil {
		return err
	}
	defer rows.Close()
	fmt.Printf("%d %q is closest to:\n", id, text)
	for rows.Next() {
		var nid int
		var ntext string
		var sim float64
		if err := rows.Scan(&nid, &ntext, &sim); err != nil {
			return err
		}
		fmt.Printf("  %.3f  %d %q\n", sim, nid, ntext)
	}
	fmt.Println()
	return rows.Err()
}

// printClosestPairs prints the 10 most similar pairs in the whole list: likely near-copies (the
// owner marked 1041 and 997 as one).
func printClosestPairs(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		SELECT a.curated_id, ma.text, b.curated_id, mb.text, 1 - (a.embedding <=> b.embedding) AS sim
		FROM line_embeddings a
		JOIN line_embeddings b ON b.curated_id > a.curated_id
		JOIN nag_messages ma ON ma.id = a.curated_id AND ma.active
		JOIN nag_messages mb ON mb.id = b.curated_id AND mb.active
		ORDER BY sim DESC
		LIMIT 10`)
	if err != nil {
		return err
	}
	defer rows.Close()
	fmt.Println("the 10 closest pairs:")
	for rows.Next() {
		var a, b int
		var ta, tb string
		var sim float64
		if err := rows.Scan(&a, &ta, &b, &tb, &sim); err != nil {
			return err
		}
		fmt.Printf("  %.3f  %d %q · %d %q\n", sim, a, ta, b, tb)
	}
	return rows.Err()
}
