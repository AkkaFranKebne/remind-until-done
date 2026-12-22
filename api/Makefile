.PHONY: run test vet fmt build docker fire sweep messages evals tag-lines

# Your personal local settings, not in git (.gitignore has .env.*). For example:
#   ALLOWED_EMAILS=you@gmail.com
-include .env.local
export ALLOWED_EMAILS

# Local sign-in uses the dev Firebase project (design doc decision 32).
export GCP_PROJECT ?= rud-dev-4f7k2

# Locally nothing signs Google ID tokens, so /internal/* is open (the API refuses this in dev and prod).
export INTERNAL_AUTH ?= off

# Cloud Tasks can't call a laptop, so locally pushes are only logged (the API refuses this in dev and prod).
export SCHEDULER ?= log

# Locally pushes are only logged. To send real ones to your phone: make run PUSH= (needs
# gcloud auth application-default login with access to the dev project).
export PUSH ?= log

# rud. 2.0: note which nag line each push sent and whether a Done followed (line_reactions).
# Turn it off with: make run TRACKING=off
export TRACKING ?= on

# Start the API on http://localhost:8080 (local database: make db-up migrate in the repo root)
run:
	go run ./cmd/api

# Do what Cloud Tasks would: fire push N of a reminder (the API log shows each booked task).
#   make fire ID=<reminder id> V=<version> N=<push number, 0 = first>
fire:
	@test -n "$(ID)" -a -n "$(V)" -a -n "$(N)" || (echo "usage: make fire ID=<reminder id> V=<version> N=<push number>" && exit 1)
	curl -sS -i -X POST http://localhost:$${PORT:-8080}/internal/tasks/fire \
	  -H "Authorization: Bearer local" -H "Content-Type: application/json" \
	  -d '{"reminderId":"$(ID)","version":$(V),"n":$(N)}'

# Do what Cloud Scheduler does daily: run the sweep now (books first pushes that have no task).
sweep:
	curl -sS -i -X POST http://localhost:$${PORT:-8080}/internal/sweep -H "Authorization: Bearer local"

# After editing db/seed/messages.csv: check the rules and regenerate the Flyway file.
messages:
	go run ./cmd/genmessages

# rud. 2.0 tagger (needs "gcloud auth application-default login"; calls Gemini on dev, a few cents).
# Score it against the owner's 40 hand-tagged lines (api/evals/tagger_gold.csv):
evals:
	go run ./cmd/tagger eval

# Tag every active untagged line in db/seed/messages.csv, then regenerate the Flyway file.
tag-lines:
	go run ./cmd/tagger tag
	go run ./cmd/genmessages

test:
	go test ./...

vet:
	go vet ./...

# Fails if any file is not gofmt-formatted
fmt:
	@test -z "$$(gofmt -l .)" || (gofmt -l . && exit 1)

build:
	CGO_ENABLED=0 go build -o bin/api ./cmd/api

docker:
	docker build -t rud-api .
