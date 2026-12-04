# NotePilot

**An AI research assistant that answers questions from your own documents, with citations.**

You add sources to a workspace: PDFs, websites, YouTube videos or notes. NotePilot reads them, splits them into chunks and indexes them. You can then chat with an AI that answers from those sources and shows which passage each answer came from. It also turns your sources into study material: summaries, flashcards, quizzes, mind maps and reports.

It is a full-stack TypeScript app. The frontend is built with Next.js and the backend with Express. It uses retrieval-augmented generation (RAG), background jobs, streamed replies and long-term memory for each user.

---

## Key features

| Feature | What it does |
| --- | --- |
| **Workspaces** | Each workspace keeps its own sources, chats and study material, with its own search index. |
| **Many kinds of sources** | Upload PDFs, import a website (via Firecrawl), import a YouTube transcript, or paste text and Markdown. |
| **Background processing** | Text extraction, chunking and embedding run as retryable background jobs (Inngest), so uploads never block the UI. |
| **Chat with citations (RAG)** | Answers are grounded in the most relevant chunks, and every reply links back to the source passage and page. |
| **Focused questions** | Limit a question to selected sources, or just name a source in the question and NotePilot searches only that one. |
| **Optional web search** | The model can call a web search tool (Tavily) for current information. Web results are cited separately. |
| **Streamed replies** | Answers appear token by token, using the Vercel AI SDK. |
| **Long-term memory** | NotePilot learns facts and preferences about the user across chats (Mem0). Users can view, edit and delete these memories. |
| **Long chats** | Long conversations are summarised in the background, so the model keeps the context without hitting token limits. |
| **Study tools** | Generates summaries, key takeaways, flashcards, quizzes, mind maps and reports. The output is validated against a schema (Zod). |
| **Sign-in** | Google sign-in with Better Auth, using cookie-based sessions. Every API route is limited to the signed-in user's own data. |
| **Model choice** | Each workspace has a default model (GPT-4o mini or GPT-4o). |

---

## Tech stack

**Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query, Vercel AI SDK (`useChat`), react-markdown, Shiki, Recharts

**Backend:** Node.js, Express 5, TypeScript, Prisma ORM, Zod, Multer

**Data and AI:**
- **PostgreSQL**: users, workspaces, sources, chunks, chats and study material
- **Pinecone**: vector database, with one namespace per workspace
- **OpenAI**: `gpt-4o-mini` / `gpt-4o` for chat and generation, `text-embedding-3-small` for embeddings
- **Inngest**: background jobs with steps and retries
- **Mem0**: long-term memory for each user
- **Firecrawl**: website scraping
- **Tavily**: web search
- **Cloudinary**: PDF file storage
- **Better Auth**: Google sign-in and sessions

**Infrastructure:** Docker Compose runs a local PostgreSQL database.

---

## Architecture

```mermaid
flowchart LR
    U[User] --> C[Next.js client]
    C -- "/api/* (proxied, cookie auth)" --> S[Express API]
    C -- "streamed chat" --> S

    S --> PG[(PostgreSQL<br/>Prisma)]
    S --> PC[(Pinecone<br/>vectors)]
    S --> OA[OpenAI<br/>LLM + embeddings]
    S --> M0[Mem0<br/>user memory]
    S --> TV[Tavily<br/>web search]
    S -- events --> IN[Inngest<br/>background jobs]
    IN --> S

    S --> FC[Firecrawl]
    S --> YT[YouTube transcripts]
    S --> CL[Cloudinary]
```

### 1. Adding a source

```
Upload / import  ->  Source row saved (PENDING)  ->  "source/created" event
                                                          |
                     Inngest job "process-source" (3 retries)
                     1. mark PROCESSING
                     2. extract text  (PDF / website / YouTube / text)
                     3. split into ~1000-character chunks (100-character overlap), saved to Postgres
                     4. embed the chunks with OpenAI and store them in Pinecone (workspace namespace)
                     5. mark READY  (or FAILED, with the error saved)
```

### 2. Answering a question (RAG)

1. Save the user's message, and create the conversation if this is the first message.
2. Pick the sources to search: the ones the user selected, or any source the question names.
3. Run in parallel:
   - Embed the question and fetch the 6 closest chunks from Pinecone. Chunks scoring below 0.35 are dropped.
   - Look up relevant memories about the user in Mem0.
4. Build the system prompt from the retrieved chunks, the conversation summary and the user's memories.
5. Stream the model's reply. If web search is on, the model can call a `web_search` tool, for up to 3 steps.
6. When the reply is finished:
   - Save the reply with its citations (source, web and memory).
   - Every 8 messages, start a background job that summarises the conversation.
   - Send the exchange to Mem0 so it can learn from it.

### 3. Generating study material

Creating a study item starts the Inngest job `generate-artifact`. The job collects the text of the chosen sources (up to 120k characters). It asks the model for structured output that must match a Zod schema for that type, for example a quiz needs 3–15 questions, each with options, a correct answer and an explanation. The client then shows the result as an interactive quiz, flashcards or mind map.

---

## Project structure

```
NotePilot/
├── client/                      # Next.js frontend
│   ├── app/
│   │   ├── dashboard/           # List of workspaces
│   │   ├── memory/              # View and edit long-term memories
│   │   └── workspace/[id]/      # Chat, sources, study tools, settings
│   ├── components/
│   │   ├── chat/                # Streamed chat view with citations
│   │   ├── learn/               # Flashcards, quiz, mind map
│   │   ├── workspace/           # Workspace shell, add-source dialog
│   │   └── ui/                  # shadcn/ui components
│   ├── lib/                     # API client, React Query hooks, auth client, types
│   └── .env.example             # Client environment variables
│
├── server/                      # Express backend
│   ├── prisma/                  # Database schema and migrations
│   ├── src/
│   │   ├── routes/              # Express routers
│   │   ├── controllers/         # Request and response handling
│   │   ├── services/            # Business logic (chat, sources, study material, memory)
│   │   ├── repository/          # Database access (Prisma)
│   │   ├── validators/          # Zod request schemas
│   │   ├── middleware/          # Auth, error handler, file upload
│   │   ├── inngest/             # Background job definitions
│   │   └── lib/                 # Integrations: OpenAI, Pinecone, Mem0, Firecrawl, Tavily, RAG
│   └── .env.example             # Server environment variables
│
└── docker-compose.yaml          # Local PostgreSQL
```

The backend is split into layers: **routes → controllers → services → repositories**. Request bodies are checked with Zod before they reach a service, and one error handler turns typed errors (`NotFoundError`, `ValidationError`, …) into consistent HTTP responses.

---

## API overview

Every route except `/api/auth/*` requires a signed-in session.

| Area | Endpoints |
| --- | --- |
| Auth | `/api/auth/*` (Better Auth, Google sign-in) |
| Workspaces | `GET/POST /api/workspaces`, `GET/PATCH/DELETE /api/workspaces/:id` |
| Sources | `GET/POST …/sources`, `POST …/sources/upload` (PDF), `POST …/sources/import/website`, `POST …/sources/import/youtube`, `POST …/sources/reprocess`, `POST …/sources/bulk-delete`, `GET/DELETE …/sources/:sourceId` |
| Chat | `POST …/chat` (streamed reply; the conversation id is returned in the `X-Conversation-Id` header) |
| Conversations | `GET/POST …/conversations`, `GET …/conversations/:id/messages`, `DELETE …/conversations/:id` |
| Study material | `GET/POST …/artifacts`, `GET/DELETE …/artifacts/:artifactId` |
| Memory | `GET/POST /api/memory`, `PATCH/DELETE /api/memory/:memoryId` |
| Background jobs | `/api/inngest` (Inngest endpoint) |

`…` stands for `/api/workspaces/:workspaceId`.

---

## Running it locally

### Prerequisites

- Node.js 20 or later
- Docker, for PostgreSQL
- API keys for OpenAI, Pinecone, Google OAuth, Firecrawl, Cloudinary, Mem0 and, optionally, Tavily
- A Pinecone index with **1536 dimensions** (cosine), to match `text-embedding-3-small`

### 1. Start the database

```bash
docker compose up -d        # PostgreSQL (pgvector image) on localhost:5435
```

### 2. Backend

Copy the example file and fill in your keys. Each variable is explained in [`server/.env.example`](server/.env.example).

```bash
cd server
cp .env.example .env        # then add your API keys
npm install
npx prisma migrate dev      # create the tables and generate the Prisma client
npm run dev                 # http://localhost:8081
```

### 3. Background jobs

In a separate terminal, start the Inngest dev server and point it at the API:

```bash
npx inngest-cli@latest dev -u http://localhost:8081/api/inngest
```

### 4. Frontend

```bash
cd client
cp .env.example .env.local  # API URLs; the defaults work for local development
npm install
npm run dev                 # http://localhost:3000
```

The client forwards `/api/*` to the Express server (`API_URL`, default `http://localhost:8081`), so the auth cookie stays on one origin. Chat streams go straight to `NEXT_PUBLIC_API_URL`, so the Next.js dev proxy does not buffer them.

In your Google OAuth client, set the redirect URI to `http://localhost:3000/api/auth/callback/google`.

### Environment variables

| Variable | Where | Required | Purpose |
| --- | --- | --- | --- |
| `PORT` | server | yes | Port for the Express API (default setup: `8081`) |
| `CLIENT_URL` | server | yes | Frontend URL, allowed by CORS |
| `DATABASE_URL` | server | yes | PostgreSQL connection string |
| `BETTER_AUTH_URL` | server | yes | Public URL of the app (the Next.js client) |
| `BETTER_AUTH_SECRET` | server | yes | Secret used to sign sessions |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | server | yes | Google sign-in |
| `OPENAI_API_KEY` | server | yes | Chat, generation and embeddings |
| `PINECONE_API_KEY` / `PINECONE_INDEX` | server | yes | Vector database |
| `FIRECRAWL_API_KEY` | server | yes | Website import |
| `CLOUDINARY_*` | server | yes | PDF storage |
| `MEM0_API_KEY` | server | yes | Long-term memory |
| `TAVILY_API_KEY` | server | no | Turns on web search in chat |
| `SUPADATA_API_KEY` | server | no | YouTube transcripts through Supadata, for servers that YouTube blocks |
| `INNGEST_DEV` | server | dev only | Use the local Inngest dev server |
| `API_URL` | client | no | Where Next.js forwards `/api/*` (default `http://localhost:8081`) |
| `NEXT_PUBLIC_API_URL` | client | no | API URL the browser uses for streamed chat (default `http://localhost:8081`) |

---

## Deployment (Vercel)

The app is deployed as two Vercel projects from this repo:

| Project | Root directory | Preset | Notes |
| --- | --- | --- | --- |
| Backend | `server` | Express | `prisma generate` runs on install; the Express app is the default export of `src/index.ts` |
| Frontend | `client` | Next.js | Forwards `/api/*` to the backend through `API_URL` |

- **Database:** hosted PostgreSQL (e.g. Neon). Run `npx prisma migrate deploy` against it.
- **Background jobs:** Inngest Cloud, connected to the backend project through the Vercel integration.
- **Auth:** set `BETTER_AUTH_URL` and `CLIENT_URL` to the frontend URL, and set `NEXT_PUBLIC_API_URL` to the **frontend's own URL**, so every request, chat included, stays on one domain and the login cookie is sent.
- **Uploads:** PDFs are limited to 4 MB, because Vercel functions reject request bodies over 4.5 MB.

---

## Engineering highlights

- **End-to-end RAG pipeline**: extraction, chunking with overlap, embeddings, vector search with a score threshold, and citations at the chunk level, with page numbers for PDFs.
- **Data kept apart per workspace**: one Pinecone namespace per workspace, and ownership checks in the service layer on every request.
- **Reliable background processing**: Inngest jobs split into steps with retries, and source statuses (`PENDING → PROCESSING → READY / FAILED`) shown in the UI.
- **Long chats without token blow-up**: background summaries plus a window of recent messages.
- **Memory that learns, under user control**: Mem0 memories are used in prompts and cited as `[M1]`, `[M2]` only when the model actually uses them.
- **Type-safe structured output**: study material comes from the model already matching a Zod schema, so the frontend can render it reliably.
- **Clean backend layers**: routes, controllers, services and repositories, with Zod validation and central error handling.

---

## Author

**Fazil Shafi Bhat**: [github.com/fazilshafibhat](https://github.com/fazilshafibhat)
