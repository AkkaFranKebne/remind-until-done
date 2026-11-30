package db

import (
	"errors"

	"github.com/jackc/pgx/v5/pgconn"
)

// Unreachable reports whether err means the database couldn't be reached at all, as opposed to a
// query that reached it and failed. Neon suspends a free project at its monthly limit (design doc
// 4.2), and then every connection is refused until the next month; an outage looks the same.
// The API answers those with 503 "down", so the app says rud. is down for a while and keeps
// the user signed in, instead of a 500 that reads like a bug (decision 94).
func Unreachable(err error) bool {
	var connect *pgconn.ConnectError
	return errors.As(err, &connect) || pgconn.Timeout(err)
}
