package tagger

import (
	"encoding/csv"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
)

// The eval's targets (2.0 doc 4.3, milestone M9).
const (
	// TargetAgreement is the share of gold lines whose tone the tagger must match in every run:
	// 28 of 40. Good versions scored 75-88% and worse ones 40-68% (2.0 decision 38): the six
	// tones overlap, and the owner's own second reading agreed with the first on about half.
	TargetAgreement = 0.70
	// TargetConsistency is the share of lines that must get the same tone in every run: 32 of 40.
	TargetConsistency = 0.80
	// Runs is how often the eval tags the gold set, to measure consistency.
	Runs = 3
)

// ReadGold reads api/evals/tagger_gold.csv: the header id,tone,form, then the owner's tags.
func ReadGold(r io.Reader) (map[int]Tag, error) {
	rows, err := csv.NewReader(r).ReadAll()
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 || strings.Join(rows[0], ",") != "id,tone,form" {
		return nil, fmt.Errorf("the first row must be id,tone,form")
	}
	gold := make(map[int]Tag, len(rows)-1)
	for _, row := range rows[1:] {
		id, err := strconv.Atoi(row[0])
		if err != nil {
			return nil, fmt.Errorf("id %q: %w", row[0], err)
		}
		gold[id] = Tag{ID: id, Tone: row[1], Form: row[2]}
	}
	return gold, nil
}

// Score is how one eval went.
type Score struct {
	// ToneAgreement and FormAgreement are per run: the share of gold lines the run matched.
	ToneAgreement []float64
	FormAgreement []float64
	// Consistency is the share of gold lines that got the same tone in every run.
	Consistency float64
	// Misses lists the gold lines some run disagreed with on tone.
	Misses []Miss
}

// Miss is a gold line where some run's tone differed from the owner's.
type Miss struct {
	ID    int
	Owner string   // the owner's tone
	Runs  []string // each run's tone, "none" if it gave none
}

// Passed reports whether every run reached TargetAgreement and the runs reached
// TargetConsistency. Form is reported, not a target: only tone steers the writing (2.0 doc 4.1).
func (s Score) Passed() bool {
	for _, a := range s.ToneAgreement {
		if a < TargetAgreement {
			return false
		}
	}
	return s.Consistency >= TargetConsistency
}

// ScoreRuns compares each run with the owner's gold tags, and the runs with each other.
func ScoreRuns(gold map[int]Tag, runs []map[int]Tag) Score {
	ids := make([]int, 0, len(gold))
	for id := range gold {
		ids = append(ids, id)
	}
	sort.Ints(ids)

	var s Score
	for _, run := range runs {
		tone, form := 0, 0
		for _, id := range ids {
			if run[id].Tone == gold[id].Tone {
				tone++
			}
			if run[id].Form == gold[id].Form {
				form++
			}
		}
		s.ToneAgreement = append(s.ToneAgreement, share(tone, len(ids)))
		s.FormAgreement = append(s.FormAgreement, share(form, len(ids)))
	}
	s.Consistency = consistency(ids, runs)
	for _, id := range ids {
		m := Miss{ID: id, Owner: gold[id].Tone}
		missed := false
		for _, run := range runs {
			m.Runs = append(m.Runs, orNone(run[id].Tone))
			missed = missed || run[id].Tone != gold[id].Tone
		}
		if missed {
			s.Misses = append(s.Misses, m)
		}
	}
	return s
}

// consistency returns the share of ids whose tone was the same in every run (2.0 doc 4.3: the
// same line should get the same tag on almost every run, at temperature 1.0).
func consistency(ids []int, runs []map[int]Tag) float64 {
	if len(runs) > 0 && len(ids) > 0 {
		numberOfGoodOnes := 0
		for _, id := range ids {
			first := runs[0][id].Tone
			same := true
			for _, run := range runs {
				if run[id].Tone != first {
					same = false
					break
				}
			}
			if same {
				numberOfGoodOnes++
			}
		}
		return share(numberOfGoodOnes, len(ids))
	}
	return 0
}

func share(n, of int) float64 {
	if of == 0 {
		return 0
	}
	return float64(n) / float64(of)
}

func orNone(s string) string {
	if s == "" {
		return "none"
	}
	return s
}
