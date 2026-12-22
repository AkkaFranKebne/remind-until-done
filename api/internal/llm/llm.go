// Package llm sends prompts to a language model and returns its JSON answer (rud. 2.0 doc 1.1).
// Like auth, scheduling and push, it is the only package that imports its Google SDK
// (google.golang.org/genai); everything else uses the JSONModel interface, so tests pass a Fake.
//
// No API key, ever: Vertex logs in with Application Default Credentials. On a computer that's
// the developer's own "gcloud auth application-default login" (2.0 doc 11.6); in Cloud Run,
// from M10, the API's service account.
package llm

import "context"

// JSONModel sends one prompt and returns the model's answer: JSON that fits schema, a JSON
// Schema object. The model is asked to keep to the schema (structured output), but callers
// must still check what comes back (2.0 doc 6.4): the model isn't our code.
type JSONModel interface {
	GenerateJSON(ctx context.Context, prompt string, schema map[string]any) ([]byte, Usage, error)
}

// Usage is what one call was billed for, in tokens (about 3/4 of a word each).
type Usage struct {
	Input    int // the prompt
	Output   int // the answer
	Thinking int // the model's reasoning before it answers, billed like output
}

// Add returns the sum of two usages.
func (u Usage) Add(o Usage) Usage {
	return Usage{Input: u.Input + o.Input, Output: u.Output + o.Output, Thinking: u.Thinking + o.Thinking}
}

// CostUSD estimates what usage costs on the model's regional endpoint, from Google's price list
// (Vertex AI pricing, Gemini 3.1 Flash-Lite, standard, non-global: checked 2026-12-17).
// An estimate for the console output only; Google's bill is the truth.
func (u Usage) CostUSD() float64 {
	const inputPerMillion, outputPerMillion = 0.275, 1.65
	return float64(u.Input)*inputPerMillion/1e6 + float64(u.Output+u.Thinking)*outputPerMillion/1e6
}
