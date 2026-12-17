package messages_test

import (
	"encoding/csv"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// The tagger's answer key (rud. 2.0 doc 4.3): 40 curated lines the owner tagged by hand on
// 30 November 2026. The tagger eval (M9) scores the model against it, so it must keep pointing
// at real, active lines with tags from the agreed list (2.0 doc 4.1).
// The tagger PR moves these two lists into the one place the prompts read them from.
var (
	goldTones = []string{"dry", "playful", "absurd", "warm", "dramatic", "direct"}
	goldForms = []string{"statement", "question", "command", "mini-story"}
)

func TestTheTaggerGoldSetPointsAtActiveLinesWithKnownTags(t *testing.T) {
	f, err := os.Open(apiPath("evals", "tagger_gold.csv"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) == 0 || strings.Join(rows[0], ",") != "id,tone,form" {
		t.Fatalf("header = %v, want id,tone,form", rows[:min(1, len(rows))])
	}
	if got := len(rows) - 1; got != 40 {
		t.Errorf("%d lines, want 40 (the eval's 85%% target is 34 of 40)", got)
	}

	active := map[int]bool{}
	for _, l := range realLines(t) {
		active[l.ID] = l.Active
	}
	seen := map[int]bool{}
	for _, r := range rows[1:] {
		id, err := strconv.Atoi(r[0])
		if err != nil {
			t.Errorf("id %q is not a number", r[0])
			continue
		}
		if seen[id] {
			t.Errorf("line %d is in the gold set twice", id)
		}
		seen[id] = true
		if isActive, ok := active[id]; !ok {
			t.Errorf("line %d is not in messages.csv", id)
		} else if !isActive {
			t.Errorf("line %d was retired: tag its replacement instead", id)
		}
		if !slices.Contains(goldTones, r[1]) {
			t.Errorf("line %d: tone %q is not one of %v", id, r[1], goldTones)
		}
		if !slices.Contains(goldForms, r[2]) {
			t.Errorf("line %d: form %q is not one of %v", id, r[2], goldForms)
		}
	}
}
