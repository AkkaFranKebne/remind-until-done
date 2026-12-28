package llm

import (
	"context"
	"testing"
)

func TestCheckVectors(t *testing.T) {
	good := make([]float32, EmbedDims)
	cases := []struct {
		name    string
		want    int
		vectors [][]float32
		ok      bool
	}{
		{"one per text", 2, [][]float32{good, good}, true},
		{"one missing", 2, [][]float32{good}, false},
		{"one too many", 1, [][]float32{good, good}, false},
		{"Gemini's default length", 1, [][]float32{make([]float32, 3072)}, false},
		{"empty answer for a text", 1, [][]float32{nil}, false},
	}
	for _, c := range cases {
		err := CheckVectors(c.want, c.vectors)
		if (err == nil) != c.ok {
			t.Errorf("%s: CheckVectors error = %v, want ok = %v", c.name, err, c.ok)
		}
	}
}

func TestFakeEmbedderRecordsCalls(t *testing.T) {
	f := &FakeEmbedder{Vector: func(string) []float32 { return make([]float32, EmbedDims) }}
	vectors, usage, err := f.Embed(context.Background(), []string{"a", "b"})
	if err != nil || len(vectors) != 2 || usage.Input != 2 || len(f.Calls) != 1 {
		t.Errorf("Embed = %d vectors, usage %+v, err %v, %d calls; want 2, 2 tokens, nil, 1", len(vectors), usage, err, len(f.Calls))
	}
}

func TestEmbedCost(t *testing.T) {
	if got := (Usage{Input: 1_000_000}).EmbedCostUSD(); got != 0.20 {
		t.Errorf("a million tokens cost $%v, want $0.20", got)
	}
}
