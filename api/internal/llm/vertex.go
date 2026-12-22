package llm

import (
	"context"
	"errors"
	"fmt"
	"os"

	"google.golang.org/genai"
)

const (
	// DevProject is the only project the local tools call (2.0 doc 11.6): never prod.
	DevProject = "rud-dev-4f7k2"
	// Location is Vertex AI's EU multi-region: the text is processed inside the EU only
	// (2.0 doc 12.2). The global endpoint makes no such promise and is never used.
	Location = "eu"
	// Model writes, checks and tags lines (2.0 doc 1.1). Its fallback is gemini-3.5-flash-lite.
	Model = "gemini-3.1-flash-lite"
	// baseURL is Location's own address. Set here, it wins over GOOGLE_VERTEX_BASE_URL, which
	// would otherwise let a leftover shell setting send the text somewhere else.
	baseURL = "https://aiplatform.eu.rep.googleapis.com/"
	// maxOutputTokens caps one answer, thinking included. A 50-line answer needs about 1,500;
	// a longer one stops as MAX_TOKENS and is refused, so a runaway answer costs little.
	maxOutputTokens = 8192
)

// Vertex is a JSONModel on Google's Vertex AI.
type Vertex struct {
	client *genai.Client
	model  string
}

// NewVertex logs in with Application Default Credentials and calls Model in project at Location.
func NewVertex(ctx context.Context, project string) (*Vertex, error) {
	// The library would read an API key from these, and an API key goes to the global
	// endpoint. rud. uses none (2.0 doc 1.1), so a set one is a mistake to stop at.
	for _, name := range []string{"GOOGLE_API_KEY", "GEMINI_API_KEY"} {
		if os.Getenv(name) != "" {
			return nil, fmt.Errorf("%s is set: rud. calls Vertex AI with your Google login, never an API key. Unset it", name)
		}
	}
	client, err := genai.NewClient(ctx, &genai.ClientConfig{
		Backend:     genai.BackendVertexAI,
		Project:     project,
		Location:    Location,
		HTTPOptions: genai.HTTPOptions{BaseURL: baseURL},
	})
	if err != nil {
		return nil, err
	}
	return &Vertex{client: client, model: Model}, nil
}

// GenerateJSON sends prompt and asks for JSON that fits schema. Temperature and thinking stay
// at the model's defaults (2.0 decision 29).
func (v *Vertex) GenerateJSON(ctx context.Context, prompt string, schema map[string]any) ([]byte, Usage, error) {
	resp, err := v.client.Models.GenerateContent(ctx, v.model, genai.Text(prompt), &genai.GenerateContentConfig{
		ResponseMIMEType:   "application/json",
		ResponseJsonSchema: schema,
		MaxOutputTokens:    maxOutputTokens,
	})
	if err != nil {
		return nil, Usage{}, err
	}
	var usage Usage
	if m := resp.UsageMetadata; m != nil {
		usage = Usage{Input: int(m.PromptTokenCount), Output: int(m.CandidatesTokenCount), Thinking: int(m.ThoughtsTokenCount)}
	}
	if len(resp.Candidates) == 0 {
		return nil, usage, errors.New("the model gave no answer")
	}
	if c := resp.Candidates[0]; c.FinishReason != genai.FinishReasonStop {
		// Cut off (MAX_TOKENS) or blocked (SAFETY...): the JSON would be incomplete.
		return nil, usage, fmt.Errorf("the answer stopped early: %s", c.FinishReason)
	}
	return []byte(resp.Text()), usage, nil
}
