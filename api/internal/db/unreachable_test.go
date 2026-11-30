package db_test

import (
	"context"
	"errors"
	"fmt"
	"net"
	"testing"
	"time"

	"github.com/AkkaFranKebne/remind-until-done/api/internal/db"
	"github.com/AkkaFranKebne/remind-until-done/api/internal/dbtest"
)

// closedPort is a local port that refuses connections: a database that's down.
func closedPort(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	if err := l.Close(); err != nil {
		t.Fatal(err)
	}
	return addr
}

func TestUnreachableWhenTheDatabaseRefusesConnections(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	pool, err := db.Open(ctx, "postgres://rud:x@"+closedPort(t)+"/rud?sslmode=disable", false)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	var one int
	err = pool.QueryRow(ctx, `SELECT 1`).Scan(&one)
	// Wrapped, the way the services return it.
	if err == nil || !db.Unreachable(fmt.Errorf("find user: %w", err)) {
		t.Errorf("Unreachable(%v) = false, want true: nothing answers on that port", err)
	}
}

func TestUnreachableIsFalseWhenAQueryFails(t *testing.T) {
	pool := dbtest.Start(t)
	_, err := pool.Exec(context.Background(), `SELECT * FROM no_such_table`)
	if err == nil || db.Unreachable(err) {
		t.Errorf("Unreachable(%v) = true, want false: the database answered", err)
	}
}

func TestUnreachableIsFalseForOtherErrors(t *testing.T) {
	if db.Unreachable(errors.New("something else")) || db.Unreachable(nil) {
		t.Error("other errors and nil should not count as unreachable")
	}
}
