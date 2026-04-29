# Gemini Chatbot

A minimal chatbot using **Gemini** (LLM), **LangGraph** (agent), **LangChain**, and **ChromaDB** (vector memory) with a plain HTML/CSS/JS frontend served by FastAPI.

---

## Stack

| Layer | Technology |
|---|---|
| LLM | Google Gemini 1.5 Flash via `langchain-google-genai` |
| Agent | LangGraph `create_react_agent` |
| Memory | ChromaDB (embedded, persisted to `./chroma_db`) |
| Backend | FastAPI + Uvicorn |
| Frontend | HTML · CSS · Vanilla JS |

---

## File Structure

```
chatbot/
├── static/
│   ├── index.html      # Chat UI
│   ├── style.css       # Styles
│   └── app.js          # Frontend logic
├── main.py             # FastAPI + LangGraph agent
├── requirements.txt
├── .env.example
├── Dockerfile
└── docker-compose.yml
```

---

## How It Works

1. User sends a message → stored in ChromaDB.
2. **LangGraph ReAct agent** decides whether to call the `search_memory` tool.
3. `search_memory` runs a semantic similarity search over ChromaDB to fetch relevant past context.
4. Gemini generates a response using both the query and any retrieved context.
5. Response is stored in ChromaDB and returned to the frontend.

---

## Quick Start (Local)

### 1. Clone & install

```bash
pip install -r requirements.txt
```

### 2. Set your Gemini API key

```bash
cp .env.example .env
# edit .env and set GEMINI_API_KEY=your_key
```

Get a free API key at <https://aistudio.google.com/app/apikey>.

### 3. Run

```bash
uvicorn main:app --reload
```

Open <http://localhost:8000> in your browser.

---

## Docker

### Build & run with Docker Compose

```bash
cp .env.example .env
# fill in GEMINI_API_KEY in .env

docker compose up --build
```

Open <http://localhost:8000>.

ChromaDB data is persisted in a Docker volume (`chroma_data`).

### Build & run manually

```bash
docker build -t gemini-chatbot .
docker run -p 8000:8000 --env-file .env gemini-chatbot
```

---

## Environment Variables

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Your Google Gemini API key (required) |

---

## API

### `POST /api/chat`

**Request**
```json
{ "message": "Hello!" }
```

**Response**
```json
{ "response": "Hi there! How can I help you?" }
```
