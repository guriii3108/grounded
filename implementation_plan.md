# Grounded — Backend & End-to-End Implementation Plan

> **How to use this document:** Work strictly one phase at a time. Complete every checklist item in the active phase, run its **Exit Gate** checks, mark items `[x]`, and only then proceed to the next phase. This keeps the codebase clean, testable, and aligned with `grounded.md` and `frontend/lib/types.ts`.

---

## 1. Current State Snapshot

| Layer | Current Status | Notes |
| --- | --- | --- |
| **Frontend UI (`frontend/`)** | **Done (Mocked)** | Editorial UI complete across `/`, `/collections`, `/collections/[id]`, `/collections/[id]/chat`, `/evals`, `/evals/runs/[id]`, `/evals/test-sets/[id]`, `/compare`, `/settings`, `⌘K` palette, light/dark themes. |
| **Frontend State (`frontend/lib/store/app-context.tsx`)** | **In-memory mock** | Backed by `frontend/lib/data/mock-data.ts` + `setTimeout` simulations. Chat streaming in `chat/page.tsx` is simulated locally. |
| **Backend (`backend/`)** | **Not started** | No FastAPI app, database, Redis/arq worker, or Docker Compose stack exists yet. |

---

## 2. Target Architecture & Directory Layout

```text
grounded/
├── docker-compose.yml            # postgres (pgvector), redis, api, worker, frontend
├── .env.example                  # DATABASE_URL, REDIS_URL, ENCRYPTION_KEY, ADMIN_PASSWORD
├── grounded.md                   # Product & MVP requirements
├── frontend_design.md            # Frontend architecture & tokens
├── implementation_plan.md        # This living tracker
├── frontend/                     # Existing Next.js App Router UI
│   └── lib/api/                  # (To add) Typed REST + SSE client replacing mock-data
└── backend/                      # (To build) FastAPI + arq worker
    ├── pyproject.toml            # ruff, mypy (strict), pytest config
    ├── Dockerfile
    ├── alembic.ini
    ├── alembic/                  # DB migrations
    ├── app/
    │   ├── main.py               # FastAPI app, CORS, lifespan, request-ID logging
    │   ├── core/
    │   │   ├── config.py         # Pydantic BaseSettings from env
    │   │   ├── security.py       # Fernet key encryption + optional admin auth
    │   │   └── database.py       # Async SQLAlchemy engine & session dependency
    │   ├── models/               # SQLAlchemy ORM models (1:1 with frontend types)
    │   ├── schemas/              # Pydantic v2 request/response schemas
    │   ├── providers/            # Thin adapter interface (no LangChain)
    │   │   ├── base.py           # ProviderAdapter protocol: chat_stream, chat_complete, embed, list_models, test
    │   │   ├── openai_compat.py  # OpenAI, Ollama, vLLM, Groq, OpenRouter, LM Studio
    │   │   └── anthropic_client.py # Native Anthropic adapter
    │   ├── services/
    │   │   ├── parser.py         # PDF, DOCX, MD, TXT, URL text extraction w/ page metadata
    │   │   ├── chunker.py        # Fixed-size overlapping chunker w/ metadata
    │   │   ├── retrieval.py      # Vector (pgvector), Keyword (tsvector), Hybrid (RRF)
    │   │   ├── chat.py           # Grounded prompt builder + SSE citation mapper
    │   │   ├── evaluator.py      # Recall@k, MRR, LLM-as-judge (Faithfulness, Relevance), cost/p95
    │   │   └── seed.py           # Optional sample dataset loader
    │   ├── api/
    │   │   ├── health.py
    │   │   ├── providers.py      # /api/providers, /api/settings/roles
    │   │   ├── collections.py    # /api/collections, /documents, /indexes
    │   │   ├── chat.py           # /api/collections/{id}/chat (SSE) & /conversations
    │   │   ├── test_sets.py      # /api/test-sets, /cases, /generate, /import
    │   │   ├── eval_runs.py      # /api/eval-runs, /cancel, /compare
    │   │   └── jobs.py           # /api/jobs (active background jobs for JobIndicator)
    │   └── workers/
    │       ├── worker.py         # arq WorkerSettings
    │       ├── ingest_task.py    # Async parse -> chunk -> embed -> store chunks
    │       └── eval_task.py      # Async eval runner w/ cancellation & progress updates
    └── tests/
        ├── test_chunker.py
        ├── test_rrf.py
        ├── test_metrics.py
        ├── test_encryption.py
        └── test_providers.py
```

---

## 3. Core Data Model & Critical Design Rules

Every table maps directly to `frontend/lib/types.ts` so UI wiring requires zero structural guesswork:

1. **`providers` & `model_roles`**:
   - Stores `id`, `name`, `type` (`openai | anthropic | ollama | openai-compatible`), `base_url`, `api_key_encrypted` (Fernet), `api_key_masked` (e.g. `sk-...9a2f`), `status`, `latency_ms`, `models` (JSONB).
   - **Rule:** Never return `api_key_encrypted` or raw keys in any API response.
2. **`collections` & `collection_indexes`**:
   - `collection_indexes` binds `(collection_id, chunk_size, chunk_overlap, embedding_model, dimension, is_default)`.
   - **Rule (Immutability):** Changing `chunk_size` or `embedding_model` creates a new `CollectionIndex` rather than mutating an existing index.
3. **`documents` & `chunks`**:
   - `documents` tracks `status` (`queued | processing | ready | failed`), `progress_percent`, `error_message`, `pages`, `chunks_count`, `storage_path`.
   - `chunks` stores `index_id`, `document_id`, `page`, `chunk_index`, `text`, `tsv` (`TSVECTOR` + GIN index), and vector embedding.
   - **Gotcha (Vector Dimensions):** Providers output different dimensions (`768`, `1024`, `1536`, `3072`). Use an untyped `vector` column in Postgres (pgvector supports variable-dimension `vector` without `(N)` on the table column) and build partial HNSW/IVFFlat indexes or query filtered by `index_id` (where all chunks in one `index_id` share one dimension). Validate embedding dimension on insert against `collection_indexes.dimension`.
4. **`pipeline_configs`**:
   - Stores the 9 A/B variables (`chunk_size`, `chunk_overlap`, `embedding_model`, `retrieval_mode`, `top_k`, `score_threshold`, `chat_model`, `temperature`, `system_prompt_template`) + `is_locked`.
   - **Rule:** Once referenced by an `eval_run`, the config is immutable (`is_locked = true`).
5. **`conversations` & `messages`**:
   - Persists chat history per collection, including `citations`, `retrieved_chunks` snapshot, `latency_ms`, `tokens`, `is_not_found`.
6. **`test_sets` & `test_cases`**:
   - Stores `source` (`generated | imported | manual`) and `test_cases` (`question`, `expected_answer`, `source_chunk_id`, `doc_name`, `page`, `snippet`).
7. **`eval_runs` & `eval_results`**:
   - `eval_runs` tracks `status` (`queued | running | completed | failed | cancelled`), `progress_percent`, `recall_at_k`, `mrr`, `faithfulness`, `answer_relevance`, `p95_latency_ms`, `token_cost_usd`.
   - `eval_results` stores per-question `retrieved_hit`, `faithfulness`, `relevance`, `latency_ms`, `generated_answer`, `citations`, `retrieved_chunks`, `judge_reasoning`.
8. **`background_jobs`**:
   - Tracks running `ingestion` and `eval` jobs so `JobIndicator` in the top bar stays synchronized with real worker progress.

---

## 4. Phased Implementation Checklist

### Phase 0 — UI & UX Baseline (Completed)
- [x] Neutral monochrome editorial UI across Landing, Collections, Collection Detail, Chat, Evals, Run Detail, Test Sets, Compare, Settings
- [x] Viewport-level `Portal` overlays & refined glass scrims
- [x] Custom `<Select />` dropdowns replacing OS-default `<select>` menus
- [x] Frontend `eslint` + `tsc --noEmit` passing cleanly

---

### Phase 1 — Infrastructure, Database & Backend Skeleton
**Goal:** One-command local infra (`postgres` w/ `pgvector`, `redis`), FastAPI skeleton, Alembic migrations, and encryption utilities.

- [x] Create `.env.example` (`DATABASE_URL`, `REDIS_URL`, `ENCRYPTION_KEY`, `ADMIN_PASSWORD`, `NEXT_PUBLIC_API_URL`, `UPLOAD_DIR`)
- [x] Create `docker-compose.yml` (`postgres` using `pgvector/pgvector:pg16`, `redis:7-alpine`, `api`, `worker`, `frontend` services + healthchecks)
- [x] Initialize `backend/pyproject.toml` (FastAPI, Uvicorn, SQLAlchemy 2 async, `asyncpg`, `pgvector`, Alembic, Pydantic Settings, `arq`, `httpx`, `cryptography`, `pypdf`, `python-docx`; dev deps: `pytest`, `pytest-asyncio`, `ruff`, `mypy`)
- [x] Implement `backend/app/core/config.py`, `database.py`, `security.py` (Fernet encrypt/decrypt/mask helpers)
- [x] Define all SQLAlchemy models in `backend/app/models/` and generate initial Alembic migration (`001_initial_schema.py` enabling `CREATE EXTENSION IF NOT EXISTS vector`)
- [x] Implement `backend/app/main.py` with `/api/health` (verifies Postgres + Redis connectivity), CORS, and structured request-ID logging

**Phase 1 Exit Gate:**
- [ ] `docker compose up -d postgres redis` starts cleanly and stays healthy *(pending Docker Desktop installation on this machine)*
- [x] `alembic upgrade head --sql` generates clean Postgres + pgvector DDL *(live DB apply pending Docker/Postgres)*
- [x] `GET /api/health` returns `200 OK` with DB + Redis status (verified in API tests)
- [x] Unit tests for Fernet encryption/masking & health endpoint pass (`pytest`: 7 passed, `ruff`: clean, `mypy --strict`: 0 errors)

---

### Phase 2 — Thin Provider Adapters & Settings API
**Goal:** Connect OpenAI, Anthropic, Ollama, or any OpenAI-compatible endpoint from `/settings` with real connection testing, model discovery, and encrypted keys.

- [x] Define `ProviderAdapter` protocol in `backend/app/providers/base.py` (`test_connection`, `list_models`, `embed`, `chat_complete`, `chat_stream`)
- [x] Implement `backend/app/providers/openai_compat.py` using `httpx` async (handles OpenAI, Ollama `/v1` + `/api/tags`, Groq, OpenRouter, vLLM, LM Studio; optional API key for local Ollama)
- [x] Implement `backend/app/providers/anthropic_client.py` using `httpx` async (Messages API + SSE streaming + model listing/fallback)
- [x] Implement provider factory & router (`provider/model` parsing, e.g. `openai/gpt-4o`, `ollama/llama3.3:70b`)
- [x] Build `/api/providers` (`GET`, `POST`, `DELETE`), `/api/providers/probe` (`POST`), and `/api/providers/{id}/test` (`POST`)
- [x] Build `/api/settings/roles` (`GET`, `PUT`) for default `chat`, `embedding`, `judge` bindings
- [x] Add warning flag if `judge` and `chat` share a model family (self-preference bias check)

**Phase 2 Exit Gate:**
- [x] Mocked adapter unit tests (`test_providers.py`) pass for OpenAI-compatible and Anthropic clients
- [x] API integration test (`test_providers_api.py`): verifies Fernet encryption at rest, masked API responses, connection testing, probing, deletion, and role bias warnings *(live external endpoint smoke test optional when Ollama/keys configured)*
- [x] `ruff check`, `mypy`, `pytest` pass (`15 passed`)

---

### Phase 3 — Document Parsing, Chunking & Async Ingestion Worker
**Goal:** Upload PDF/DOCX/MD/TXT or add URLs to a collection, process asynchronously in `arq`, and store searchable `chunks` in Postgres.

- [x] Implement `backend/app/services/parser.py`:
  - PDF extraction preserving page numbers (`pypdf`)
  - DOCX paragraph/heading extraction (`python-docx`)
  - MD/TXT UTF-8 reader
  - URL fetcher + clean text extraction (`httpx`)
- [x] Implement `backend/app/services/chunker.py` (configurable `chunk_size`, `chunk_overlap`, preserves `page` & `chunk_index`)
- [x] Implement `backend/app/workers/ingest_task.py` (`arq` task + local BackgroundTasks fallback):
  - Updates `documents.status` (`queued` → `processing` → `ready` / `failed` with stack trace in `error_message`)
  - Updates `background_jobs` progress
  - Calls embedding adapter in batches, inserts `chunks` with `embedding` and `tsv` (`to_tsvector('english', text)`)
  - Updates `collection_indexes.doc_count` / `chunk_count` and `collections` aggregate counts
- [x] Build Collections API (`GET/POST/PATCH/DELETE /api/collections`, `POST /api/collections/{id}/documents`, `POST /api/collections/{id}/documents/url`, `POST /api/collections/{id}/documents/{docId}/retry`, `DELETE /api/collections/{id}/documents/{docId}`, `POST /api/collections/{id}/indexes`)
- [x] Build Jobs API (`GET /api/jobs`)

**Phase 3 Exit Gate:**
- [x] Unit tests for `chunker.py` & `parser.py` (empty docs, overlap bounds, page attribution, PDF/DOCX/MD/URL) pass (`test_chunker.py`)
- [x] End-to-end worker test: upload document, run ingestion job, verify status moves `queued -> processing -> ready`, chunks & embeddings stored, counts & jobs updated (`test_ingestion_api.py`)
- [x] Simulated failure test: upload corrupt PDF -> status becomes `failed` with error message -> retry endpoint re-queues cleanly (`23 passed`, `ruff` & `mypy` clean)

---

### Phase 4 — Hybrid Retrieval & Grounded SSE Chat
**Goal:** Real vector, keyword, and RRF hybrid search + streamed cited answers with conversation persistence.

- [x] Implement `backend/app/services/retrieval.py`:
  - Vector search (`pgvector` cosine similarity filtered by `index_id` & `score_threshold`, with portable Python cosine fallback for SQLite tests)
  - Keyword search (`websearch_to_tsquery` + `ts_rank_cd` on `chunks.tsv`)
  - Hybrid search via **Reciprocal Rank Fusion (RRF)**: `score = sum(1 / (60 + rank))`
- [x] Implement `backend/app/services/chat.py`:
  - Grounded system prompt templates (`Grounded-Strict-v1`, `Grounded-Concise-v1`) injecting numbered chunks `[1]..[k]`
  - Strict instruction to reply *"not found in the documents"* when context is insufficient
  - Parse inline `[n]` citations from streamed/completed text and flag `is_cited` on `RetrievedChunk`
- [x] Build `/api/collections/{id}/chat` (`POST` returning `text/event-stream` SSE events: `meta`, `token`, `done`, `error`)
- [x] Build `/api/collections/{id}/conversations` (`GET`, `DELETE`) & `/api/pipeline-configs` (`GET`, `POST`)

**Phase 4 Exit Gate:**
- [x] Unit tests for RRF fusion (`test_rrf.py`) and citation parsing pass
- [x] Retrieval benchmark sanity check: query against ingested doc returns expected chunk in top-`k` (`test_chat_api.py`)
- [x] SSE chat stream emits chunks, streamed tokens, and final persisted message with `[1]` citations (`31 passed`, `ruff` & `mypy` clean)

---

### Phase 5 — Evaluation Harness, Synthetic QA & A/B Compare
**Goal:** Real test-set generation, async benchmark runner (Recall@k, MRR, Faithfulness, Relevance, Latency, Cost), and Compare API.

- [x] Build Test Sets API (`GET/POST/DELETE /api/test-sets`, `POST /api/test-sets/{id}/cases`, `DELETE /api/test-sets/{id}/cases/{caseId}`, `POST /api/test-sets/{id}/import` CSV/JSON, `POST /api/test-sets/{id}/generate` synthetic QA from sampled chunks)
- [x] Implement deterministic metrics in `backend/app/services/evaluator.py`:
  - `Recall@k` (whether `source_chunk_id` or matching ground-truth snippet appears in top-`k`)
  - `MRR` (`1 / rank` of first relevant chunk, `0` if missed)
  - `p50` / `p95` latency and token cost estimation
- [x] Implement LLM-as-judge (`temperature=0`, strict JSON rubric returning `faithfulness` 0..1, `relevance` 0..1, and `reasoning`)
- [x] Implement `backend/app/workers/eval_task.py` (`arq` task + local BackgroundTasks fallback):
  - Locks `pipeline_config`
  - Iterates test cases, supports cooperative cancellation (`status == "cancelled"` check between cases)
  - Stores `eval_results`, computes aggregate run metrics, updates `background_jobs`
- [x] Build Eval Runs & Compare API (`GET/POST /api/eval-runs`, `GET /api/eval-runs/{id}`, `POST /api/eval-runs/{id}/cancel`, `GET /api/compare?a=...&b=...`)

**Phase 5 Exit Gate:**
- [x] Unit tests for `Recall@k`, `MRR`, `p95`, and judge JSON parsing (`test_metrics.py`) pass
- [x] Run two evals with different `retrieval_mode` and `top_k`, verify `GET /api/compare` returns accurate config diff + metric deltas, and verify cancellation (`test_evals_api.py`, `37 passed`, `ruff` & `mypy` clean)

---

### Phase 6 — Frontend API Wiring & Full-Stack Verification
**Goal:** Replace `mock-data.ts` simulations with real backend REST + SSE calls while keeping the UI snappy and intact.

- [x] Add `frontend/lib/api/client.ts` (typed fetch wrapper + SSE stream parser using Next.js rewrite `/api/* -> BACKEND_INTERNAL_URL/api/*` so CORS stays clean in Docker and local dev)
- [x] Update `frontend/lib/store/app-context.tsx` to hydrate from `/api/*` and poll `/api/jobs` while active jobs are running (with graceful offline demo fallback)
- [x] Wire `collections/[id]/page.tsx` real file upload (`FormData`) + document retry + delete
- [x] Wire `collections/[id]/chat/page.tsx` to real `POST /api/collections/{id}/chat` SSE stream + persisted conversation history + `Save pipeline config`
- [x] Wire `evals/page.tsx`, `evals/runs/[id]/page.tsx` (including cancellation), `evals/test-sets/[id]/page.tsx` (synthetic QA preview & commit), `compare/page.tsx`, and `settings/page.tsx` (real endpoint probing, encrypted keys, custom `<Select />` role bindings)
- [x] Add `POST /api/seed` (`backend/app/api/seed.py`) wired to `loadSampleDataset()`
- [x] Add `frontend/Dockerfile` and `frontend` service to `docker-compose.yml`

**Phase 6 Exit Gate (Final Definition of Done):**
- [ ] `docker compose up -d` boots Postgres, Redis, API, Worker, and Frontend cleanly from a fresh clone *(Docker not installed in current workspace environment)*
- [x] Backend: `ruff check`, `mypy`, `pytest` all pass with 0 errors (`38 passed`, 52 files typed)
- [x] Frontend: `eslint` and `tsc --noEmit` pass with 0 errors *(Note: `next build` requires network access to fetch `Geist` fonts)*
- [ ] Full manual loop verified end-to-end in browser against running Postgres + Redis + API + Worker

---

## 5. Implementation Guardrails (To Avoid Common Flaws)

1. **Docker networking for Ollama:** Inside Docker, `localhost:11434` points to the container itself. Normalize/hint `http://host.docker.internal:11434` in docs and connection error messages.
2. **Embedding dimension safety:** Never mix embeddings of different dimensions in the same `collection_index`. Validate dimensions before insert.
3. **Secret hygiene:** `api_key` is accepted only on `POST /api/providers` (or `PATCH`), encrypted immediately with `ENCRYPTION_KEY`, and never serialized back in `GET` responses.
4. **Judge bias & determinism:** Always run the judge at `temperature=0` with structured JSON output, and surface a notice when `judge_model` matches the generator family.
5. **Cancellation & cleanup:** Chat SSE streams must respect `AbortController` / client disconnect; eval worker tasks must check cancellation status before each question.
