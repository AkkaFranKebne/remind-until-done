package llm

import (
	"context"
	"fmt"

	"google.golang.org/genai"
)

const (
	// EmbedModel turns lines into embeddings (2.0 doc 5.2): processed in the EU multi-region only
	// (checked 2026-12-27, doc 14.3).
	EmbedModel = "gemini-embedding-2"
	// EmbedDims is how many numbers each embedding has. Gemini's default is 3,072; 768 is a
	// quarter of the space and still precise enough (2.0 doc 5.2). The database column is
	// vector(768) and refuses any other length.
	EmbedDims = 768
	// embedBatch is how many texts go in one call. Google states no limit for this model, so this
	// stays well below what similar APIs allow: 353 lines are 4 calls.
	embedBatch = 100
)

// Embedder turns texts into embeddings: lists of EmbedDims numbers that stand for their meaning
// (2.0 doc 5.6). The answer has one vector per text, in the same order.
type Embedder interface {
	Embed(ctx context.Context, texts []string) ([][]float32, Usage, error)
}

// Embed sends texts to EmbedModel, embedBatch at a time, and checks every answer has one vector
// of EmbedDims numbers per text. Only the texts go to Google: callers pass rud.'s own lines,
// never a title, note, email or id (2.0 doc 12.2).
func (v *Vertex) Embed(ctx context.Context, texts []string) ([][]float32, Usage, error) {
	dims := int32(EmbedDims)
	config := &genai.EmbedContentConfig{OutputDimensionality: &dims}
	var all [][]float32
	var usage Usage
	for start := 0; start < len(texts); start += embedBatch {
		batch := texts[start:min(start+embedBatch, len(texts))]
		contents := make([]*genai.Content, len(batch))
		for i, text := range batch {
			contents[i] = genai.NewContentFromText(text, genai.RoleUser)
		}
		resp, err := v.client.Models.EmbedContent(ctx, EmbedModel, contents, config)
		if err != nil {
			return nil, usage, err
		}
		if m := resp.UsageMetadata; m != nil {
			usage.Input += int(m.PromptTokenCount)
		}
		vectors := make([][]float32, len(resp.Embeddings))
		for i, e := range resp.Embeddings {
			if e != nil {
				vectors[i] = e.Values
			}
		}
		if err := CheckVectors(len(batch), vectors); err != nil {
			return nil, usage, err
		}
		all = append(all, vectors...)
	}
	return all, usage, nil
}

// CheckVectors checks Gemini's answer before it is used. There must be exactly one vector per
// text sent (want), and each must have EmbedDims (768) numbers; otherwise it returns an error.
//   - Too few or too many vectors: vectors are matched to texts by position, so a line could
//     get another line's numbers.
//   - Another length: vectors can only be compared if they have the same length, and the
//     database column takes exactly 768.
func CheckVectors(want int, vectors [][]float32) error {
	if len(vectors) != want {
		return fmt.Errorf("asked for %d embeddings, got %d", want, len(vectors))
	}
	for i, v := range vectors {
		if len(v) != EmbedDims {
			return fmt.Errorf("embedding %d has %d numbers, want %d", i, len(v), EmbedDims)
		}
	}
	return nil
}

// EmbedCostUSD estimates what usage costs for EmbedModel: $0.20 per million input tokens, and
// nothing for the answer (Vertex AI pricing, checked 2026-12-14, 2.0 doc 14.3).
func (u Usage) EmbedCostUSD() float64 {
	return float64(u.Input) * 0.20 / 1e6
}

// FakeEmbedder is an Embedder for tests: no network, no cost. Vector gives each text its
// numbers; Calls records the texts of every call.
type FakeEmbedder struct {
	Vector func(text string) []float32
	Calls  [][]string
}

// Embed records texts and returns Vector's answer for each, billed as 1 token per text.
func (f *FakeEmbedder) Embed(_ context.Context, texts []string) ([][]float32, Usage, error) {
	f.Calls = append(f.Calls, texts)
	vectors := make([][]float32, len(texts))
	for i, text := range texts {
		vectors[i] = f.Vector(text)
	}
	return vectors, Usage{Input: len(texts)}, CheckVectors(len(texts), vectors)
}
