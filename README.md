# Lumen

**From scattered feedback to a dev-ready spec — in one flow.**

---

## Inspiration

Writing software has gotten dramatically faster, but deciding what to build — and getting that decision into engineers' hands — has not. PMs still spend evenings stitching together interview notes, support exports, app store reviews, and Slack messages, then manually producing roadmaps, PRDs, wireframes, and tickets every sprint.

The painful part isn't the writing. It's the **loss of the thread**: by the time a feature lands in a ticket, it's hard to tell which user asked for it, why it was prioritized, or which OKR it moves. Lumen is one workspace where raw feedback flows in and dev-ready tickets — with original user quotes attached — come out the other end.

---
## Video 
<p align="center">
  <a href="https://youtu.be/XYkTkJLtuyY">
    <img src="https://github.com/user-attachments/assets/4b82ec75-c8af-40a4-a31e-81be2d0264ea" 
         alt="LumenAI Demo" 
         width="100%" />
  </a>
</p>

<p align="center">
  <b>▶️ Click the image to watch the demo</b>
</p>
---


## What It Does

Lumen is an AI-native product discovery app. A PM signs in, sets up their product once, creates a project and sprint, then walks through one continuous flow:

- **Upload feedback.** Accepts plain text, PDF, DOCX, and CSV. Auto-detects interview transcripts (timestamped speaker turns) and splits them per participant turn, filtering out the interviewer. Each piece becomes a "signal" tagged with sentiment (positive/negative/neutral), severity (high/medium/low), and topic tags.
- **Synthesize themes and personas.** Groups signals by meaning with plain-English cluster names ("Users abandon meal plans mid-week" instead of "Cluster 3"). Proposes 2–3 personas grounded in verbatim user quotes. Skips personas if there aren't enough signals to do so honestly.
- **Decide what to build.** Drafts one feature proposal per theme with a RICE score, MoSCoW priority, OKR alignment, and roadmap slot (Now / Next / Later). All numbers are PM-overridable with instant recalculation.
- **Pipeline board.** Drag-and-drop Now/Next/Later board. Each card shows RICE score, OKR alignment tag, and MoSCoW badge. Clicking opens a side drawer with full breakdown and rationale.
- **Generate the PRD.** Streams a 14-section PRD in real time (overview, success metrics, messaging, timeline, personas, user scenarios, user stories, out-of-scope, open issues, and more). Every user claim is cited inline against the originating signal.
- **Sketch the design.** Produces an interactive lo-fi wireframe brief — 3–5 screens covering the happy path, empty state, and error state — with clickable navigation between screens.
- **Draft communications.** One click generates an engineering handoff doc, executive one-pager, and Slack announcement, each tuned to saved tone preferences.
- **Ship the tickets.** Breaks features into sprint-grouped tickets (Foundation / Core Flows / Polish) with Given/When/Then acceptance criteria, XS–XL size estimates, dependency links, risk flags, and original user quotes as evidence.
- **Export everywhere.** Markdown, MCP-shaped JSON (for Cursor / Claude Code), Linear CSV, or Jira XML — each carrying PRD context and original user quotes.

A **Settings** area lets PMs edit every AI prompt, set tone preferences, and tune RICE weights. A **product context** captured during onboarding (product name, audience, guardrails, competitors, live features) is prepended to every prompt automatically.

---

## How We Built It

**Stack:** Next.js 14 (App Router, TypeScript, Tailwind) front end + FastAPI (Python 3, async) back end, communicating over HTTP JSON + SSE for long-running operations.

**Front end.** Shared `api` client with Bearer token auth. SSE helper with exponential-backoff retries and a `GET /api/v1/jobs/{job_id}/status` polling fallback. Drag-and-drop via `@dnd-kit/core` + `@dnd-kit/sortable`. UI primitives from Radix UI. PRD editor renders Markdown via `react-markdown`, exports PDF via `@react-pdf/renderer`. Signal graph view via `react-force-graph-2d`.

**Back end.** FastAPI `/api/v1` namespace with one router per pipeline stage: auth, product, projects, sprints, ingest, synthesize, decide, generate (PRDs), design (wireframes), comms, handoff (tickets), settings. Pydantic v2 for request/response models. Async SQLAlchemy with `asyncpg`; parameterized raw SQL for vectors, arrays, and JSONB columns.

**Database.** Postgres on Supabase. Schema covers users, products, projects, sprints, signals, themes, personas, features, artifacts, tickets, prompts, tone config, and RICE weight config. Supabase's transaction-mode PgBouncer required disabling prepared-statement caches on both `asyncpg` and SQLAlchemy layers, with UUID-named statements to avoid collisions.

**Embeddings + vector search.** Each signal gets a 1536-dim embedding from OpenAI `text-embedding-3-small`, stored in Postgres via `pgvector` with an HNSW cosine-similarity index. Falls back to deterministic pseudo-random vectors when no API key is configured.

**Theme clustering.** Pulls all sprint signal embeddings, runs scikit-learn `KMeans` with `k = min(9, max(2, n // 5))`, then for each cluster centroid retrieves the top-10 nearest signals via pgvector's `<=>` operator. Those quotes — not a random sample — are what the LLM sees when naming the cluster. A second pass retries unnamed clusters, merges near-duplicate names, and absorbs tiny clusters before persisting.

**LLM orchestration.** All model calls go through a provider-agnostic `call_llm` wrapper mapping two logical roles — `smart` (Claude Sonnet 4.6 class) and `fast` (Claude Haiku 4.5 class) — to concrete identifiers. Anthropic is primary; OpenAI GPT-5/GPT-5-mini is the fallback. The wrapper normalizes both providers into one response shape (`{text, tool_calls, stop_reason}`) and supports streaming on both.

**Product context injection.** When a route passes a `project_id`, the wrapper joins through `projects`, fetches the owning product row, and prepends a `<product_context>` XML block to the system prompt. Every stage — tagging, clustering, feature proposals, PRD, wireframes, comms, tickets — gets the same grounding automatically.

**Structured outputs.** All stages use Anthropic tool use (or its OpenAI equivalent) with strict JSON Schema definitions. Post-generation validation deduplicates tickets, breaks dependency cycles via DFS, drops invalid `source_quote_ids`, and clamps invalid sprint groups.

**Streaming + concurrency.** Synthesis, feature proposals, PRD, comms, and tickets all stream via SSE. Tickets and PRDs use bounded-concurrency fan-out — three parallel workers behind an `asyncio.Semaphore`. PRDs use a `stream_in_order` helper for top-to-bottom section rendering despite parallel generation; tickets use `stream_as_completed` per sprint so each column fills independently. Every long-running endpoint writes state to an in-memory job tracker for mid-flight reconnection.

**File parsing.** Handles `.txt`, `.pdf` (PyPDF2), `.docx` (python-docx), `.csv` (stdlib). Transcripts auto-detected by ≥3 timestamped speaker turns in the first 200 lines; split per non-interviewer turn. CSV ingestion picks the best text-bearing column from an allow-list, falling back to concatenating all non-metadata columns. Tagging and embedding run in parallel behind an `asyncio.Semaphore`.

**Exports.** Ticket and PRD exports are rendered into bytes (Markdown, MCP JSON, Linear CSV, Jira XML), uploaded to a `lumen-exports` Supabase Storage bucket with `upsert: true`, and the public URL returned to the front end.

**Auth + product gate.** Lightweight hackathon auth: base64-encoded user ID as Bearer token. Front-end layout enforces an onboarding gate by checking `has_product` on the cached user object and live-checking the back end on every page load.

**Demo recovery.** When `LUMEN_DEMO_CACHE` is enabled and the user operates on the fixed demo sprint/feature, synthesis, features, PRD, and ticket endpoints replay pre-recorded JSON (dumped via `dump_demo_cache.py`) while still emitting live SSE events.

**Containerization.** Both services have their own Dockerfile and run via `docker compose`, with env vars for DB URL, Anthropic/OpenAI keys, Supabase service key, and CORS origin.

---
## Architecture
```mermaid
%% Lumen — Core System Design (high-level flow)

flowchart LR

USER([PM / User])

subgraph FE["Frontend — Next.js"]
  UI["Web App<br/>(upload → synthesis → pipeline →<br/>spec → comms → handoff)"]
end

subgraph BE["Backend — FastAPI"]
  API["REST + SSE API"]
  PIPE["AI Pipeline<br/>M1 ingest → M2 synthesize → M3 decide<br/>M4 PRD → M5 wireframe → M6 comms → M7 tickets"]
end

subgraph AI["AI Providers"]
  LLM[("Anthropic Claude<br/>+ OpenAI GPT")]
  EMB[("OpenAI<br/>Embeddings")]
end

subgraph DATA["Supabase"]
  DB[("Postgres + pgvector<br/>signals, themes, features,<br/>artifacts, tickets")]
  STO[("Storage<br/>PRD + ticket exports")]
end

USER -->|browser| UI
UI <-->|JSON / SSE| API
API --> PIPE
PIPE -->|prompts + tool_use| LLM
PIPE -->|embed signals| EMB
PIPE <-->|read / write| DB
PIPE -->|upload exports| STO
UI -->|download| STO
```

--- 

## Challenges

- **Streaming across a chain of AI steps.** Keeping ordering consistent, handling slow model calls without blocking others, and recovering mid-flight took several iterations of the SSE helper, bounded-concurrency wrappers, and job tracker.
- **Forcing structure onto AI output.** Strict tool schemas everywhere plus a post-validation layer — deduping tickets, breaking dependency cycles, retrying unnamed clusters, downgrading unsupported OKR alignment claims.
- **Honest ingest scope.** Connectors for Zendesk, Intercom, etc., were pushed to the roadmap instead of faked.
- **Keeping AI on-brand.** The single shared `<product_context>` block fixed drift, but required every router to thread `project_id` through and careful prompt formatting.
- **Supabase pooling.** "Duplicate prepared statement" errors from PgBouncer's transaction mode required disabling both caching layers and UUID-naming every statement.
- **Chunking and prompts.** Long transcripts split mid-thought lost user pain; CSV exports buried useful columns under metadata. Speaker-turn splitting, paragraph-level document splitting, and a CSV column allow-list fixed ingestion. Early prompts produced generic tags and bland cluster names; stricter examples, citation rules, and post-validation fixed generation quality.
- **Demo robustness.** Building the demo cache and the dump script was unglamorous but necessary for a reliable live demo.

---

## Accomplishments

- **One continuous flow.** Upload → Synthesis → Features → Roadmap → PRD → Wireframe → Comms → Tickets wired into a single shared data model.
- **Themes that feel earned.** Real embeddings + real clustering + centroid-based retrieval produce specific, actionable theme names rather than generic clusters.
- **Drag-and-drop pipeline board.** Now/Next/Later with RICE scores, OKR tags, and MoSCoW badges, with optimistic updates on drag.
- **Four real export formats.** Markdown, MCP JSON, Linear CSV, Jira XML — each carrying acceptance criteria, sizing reasoning, dependency links, and original user quotes.
- **Clickable lo-fi wireframes.** Sandboxed React previews where buttons navigate, state patches, and every interactive element traces back to a PRD metric or user story.
- **Streaming everywhere.** PRD sections, feature proposals, comms, and ticket batches stream in with per-section persistence so partial failures don't wipe the artifact.
- **Spec page.** One route loads a streaming PRD editor, an evidence drawer linked to original signals, and a clickable wireframe preview.

---

## What We Learned

- **PM work is orchestration, not one giant prompt.** A chain of small, stateful steps with strict I/O produces dramatically better results than a single "write me a PRD" prompt.
- **Embedding + clustering + retrieval beats a global "find themes" prompt.** The model sees the most representative quotes, not a random sample.
- **Streaming matters as much as the model.** Section-by-section PRD assembly feels completely different from a 40-second spinner.
- **Inject the same product truth everywhere.** One shared context block is the difference between generic AI PM output and output tuned to *this* product.
- **The handoff is the product.** A beautiful PRD with no machine-readable ticket export is a tool engineers quietly stop using.

---

## What's Next

**On the radar:**
- **Live MCP server.** Expose sprints, features, PRD slices, and tickets as MCP tools/resources an IDE or coding agent can pull from directly.
- **Two-way tracker integrations.** Push and pull with Linear, Jira, Figma, and Notion.
- **Audio ingest.** Whisper-based ingestion of interview recordings with chunking and speaker-turn splitting.
- **Scheduled competitor/review ingest.** Automated pulls from app stores and competitor review sources into the signal → theme flow.
- **Backend-driven pipeline status.** Server-tracked pipeline state for dashboards and notifications.

**Ideas to explore:**
- **Customer support connectors** — Zendesk, Intercom, Front.
- **Figma plugin** for wireframe handoff as real Figma frames tied to PRD metrics.
- **Prompt evaluation harness** — golden runs per stage to catch prompt regressions in Settings.
- **Multi-user workspaces, RBAC, and production auth.**
- **BYOK and self-hosted deployment options.**
- **Executive decision memo** — one-pager covering what was decided, why, and what would change the decision.

---

*Lumen: feedback → priorities → spec → handoff, in one continuous flow.*
