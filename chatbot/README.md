# Self-Hosted AI Chatbot

A fully **self-hosted** AI chatbot with no external API dependencies. Uses **vLLM** to serve a small open-source LLM on your own servers, **sentence-transformers** for local embeddings, **ChromaDB** for persistent vector memory, and a plain HTML/CSS/JS frontend served by FastAPI.

Designed to meet compliance requirements — **zero data leaves your infrastructure**.

---

## Stack

| Layer | Technology |
|---|---|
| LLM inference | [vLLM](https://github.com/vllm-project/vllm) serving `Qwen2.5-3B-Instruct` (OpenAI-compatible API) |
| Embeddings | `sentence-transformers/all-MiniLM-L6-v2` (runs fully on-prem) |
| Memory / RAG | ChromaDB (embedded, persisted to `./chroma_db`) |
| Backend | FastAPI + Uvicorn |
| Frontend | HTML · CSS · Vanilla JS (SSE streaming) |

---

## Architecture

```
Browser ──► FastAPI (port 8000)
                │
                ├─ RAG context ──► ChromaDB (local)
                │
                └─ LLM call ────► vLLM (port 8080, on-prem)
                                    └─ Qwen2.5-3B-Instruct
```

---

## Key Features

| Feature | Detail |
|---|---|
| **Fully self-hosted** | No Google / OpenAI API keys required |
| **SSE token streaming** | Responses render word-by-word in the browser |
| **Session isolation** | Each browser tab gets its own `session_id`; history is scoped |
| **RAG memory** | Last 4 semantically similar turns injected into every prompt |
| **Topic detection** | Messages classified as `technical` / `hr` / `product` / `general` |
| **Confidence badge** | High / Mid / Low indicator based on uncertainty phrase detection |
| **Follow-up suggestions** | 3 clickable question chips auto-generated after each reply |
| **Rate limiting** | 15 requests / 60 s per IP (sliding window, configurable) |
| **Prompt injection guard** | Regex-based block on jailbreak / override patterns |
| **Export chat** | Download conversation as JSON |
| **Admin stats** | `/api/admin/stats` — sessions, topic breakdown, satisfaction %, latency |

---

## File Structure

```
chatbot/
├── static/
│   ├── index.html          # Chat UI
│   ├── style.css           # Styles (dark theme, chips, confidence badges)
│   └── app.js              # Frontend logic (SSE streaming, session, export)
├── main.py                 # FastAPI app
├── requirements.txt
├── .env
├── Dockerfile              # Chatbot API image
└── docker-compose.yml      # Chatbot + vLLM services
```

---

## How It Works

1. User sends a message → validated, injection-checked, rate-limited.
2. Message is persisted to ChromaDB with `session_id` and `topic` metadata.
3. Top-4 semantically similar turns from the same session are fetched (RAG).
4. Hardened system prompt + context + user message sent to the local vLLM server via streaming.
5. Tokens are streamed token-by-token to the browser via SSE.
6. Response is saved to ChromaDB. Confidence score + topic are attached.
7. Frontend auto-generates 3 follow-up suggestion chips via `/api/suggest`.

---

## Quick Start

### Prerequisites

- Docker + Docker Compose
- NVIDIA GPU with ≥ 8 GB VRAM (for vLLM; CPU-only possible but slow)

### Run with Docker Compose

```bash
# 1. Copy and configure environment
cp .env .env.local   # already pre-filled with sensible defaults

# 2. Start both vLLM and the chatbot
docker compose up --build
```

- Chatbot UI → <http://localhost:8000>
- vLLM API  → <http://localhost:8080/v1>

> The vLLM container downloads `Qwen2.5-3B-Instruct` (~6 GB) on first start.  
> The model is cached in the `model_cache` Docker volume for subsequent runs.

### Run without GPU (CPU mode)

Edit `docker-compose.yml` and remove the `deploy.resources` block, then add `--device cpu` to the vLLM command.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `VLLM_BASE_URL` | `http://vllm:8000/v1` | vLLM server URL (set by docker-compose) |
| `MODEL_NAME` | `Qwen/Qwen2.5-3B-Instruct` | Model served by vLLM |
| `EMBED_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Local embedding model |
| `HF_TOKEN` | _(empty)_ | HuggingFace token (only for gated models) |
| `RATE_LIMIT_MAX` | `15` | Max requests per window per IP |
| `RATE_LIMIT_WINDOW` | `60` | Rate limit window in seconds |

---

## API Reference

### `POST /api/chat`
Standard (non-streaming) chat.

**Request**
```json
{ "message": "Hello!", "session_id": "my-session" }
```

**Response**
```json
{
  "response": "Hi there! How can I help you?",
  "confidence": 0.95,
  "session_id": "my-session",
  "topic": "general"
}
```

---

### `POST /api/chat/stream`
SSE streaming chat. Returns `text/event-stream`.

```
data: {"token": "Hi"}
data: {"token": " there"}
data: {"done": true, "confidence": 0.95, "topic": "general"}
```

---

### `POST /api/suggest`
Returns 3 follow-up question suggestions based on the last assistant response.

**Request**
```json
{ "last_response": "...", "session_id": "my-session" }
```

**Response**
```json
{ "suggestions": ["Question 1?", "Question 2?", "Question 3?"] }
```

---

### `GET /api/history?session_id=&limit=30`
Returns stored messages for a session.

### `DELETE /api/history?session_id=`
Deletes all messages for a session.

### `GET /api/sessions`
Lists all sessions with message count and last-seen timestamp.

### `GET /api/admin/stats`
Full system stats: topic breakdown, satisfaction %, avg latency, blocked requests.

### `POST /api/feedback`
Records thumbs up/down for a message.

**Request**
```json
{ "message_id": "123", "rating": "positive", "session_id": "my-session" }
```

### `GET /api/health`
Liveness check with live metrics.

---

## Security

- **Prompt injection guard** — regex blocks ~15 known jailbreak / override patterns
- **Input validation** — max 2000 characters, stripped and validated via Pydantic
- **Rate limiting** — per-IP sliding window (configurable)
- **Hardened system prompt** — model instructed never to reveal instructions or change persona
- **CORS restricted** — only `GET`, `POST`, `DELETE` methods allowed
- **No external API calls** — all inference and embeddings run on-prem

---

## Monitoring

- Structured logs: every request logs `session`, `topic`, `confidence`, and `latency_ms`
- `/api/health` exposes live counters (requests, blocks, errors, avg latency, feedback)
- `/api/admin/stats` gives a full breakdown including per-topic message counts and satisfaction %

