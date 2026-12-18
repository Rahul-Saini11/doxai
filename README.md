# DoxAI

### Chat with your documents. Find answers you can check.

DoxAI turns your PDFs into a searchable, conversational workspace. Upload a handbook, report or research paper, ask a question in plain language, and follow the citations back to the original page.

**[Open DoxAI](https://doxai-liart.vercel.app)**

## What you can do

- **Build your private library.** Upload PDFs and track their progress from processing to ready.
- **Ask across documents.** Search all ready documents or select up to five for a focused conversation.
- **Check the evidence.** Answers include clickable citations with the document, version, page and supporting passage.
- **Read the source in context.** Open the cited PDF page in the built-in viewer or download the document.
- **Pick up where you left off.** Revisit saved conversations and ask follow-up questions.
- **Manage your workspace.** Search and filter documents, inspect version history and retry failed processing.

## How it works

1. **Create an account** and verify your email.
2. **Upload a text-based PDF** and wait for its status to become **Ready**.
3. **Ask a question**, such as “What is the annual leave policy?” or “What evidence supports this conclusion?”
4. **Explore the answer** and open its citations to check the original source.

Behind the scenes, DoxAI extracts the text, splits it into passages and builds a searchable index. For each question, it combines semantic and keyword search to find relevant evidence, then generates an answer with validated source references. When the evidence is insufficient, it abstains.

## Privacy and access

Each account has its own document library and conversations. Access is checked by the backend, and PDFs are stored in a private S3 bucket. Uploads and downloads use short-lived access grants.

Authentication uses AWS Cognito with encrypted HttpOnly cookies. Provider tokens are not exposed to browser JavaScript or stored in localStorage. API traffic uses the frontend's same-origin proxy; PDF bytes transfer directly between your browser and S3.

Document text is processed by OpenAI for embeddings, and relevant excerpts and conversation context are sent for answer generation. DoxAI is not an offline document processor.

## Current limits

- Text-based PDFs only, up to **25 MB** and **300 pages**. Scanned PDFs need OCR, which is not currently supported.
- AI answers can be incomplete or incorrect. Citation checks verify source references and supporting quotes, but do not guarantee that every conclusion is correct.
- Permanent document deletion is not available yet. Full lifecycle cleanup remains on the roadmap.
- Issued file grants remain usable until expiry; an active transfer or an already downloaded copy cannot be recalled immediately.

## Built with

| Area             | Technology                                           |
| ---------------- | ---------------------------------------------------- |
| Interface        | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui  |
| API              | Express, TypeScript, Zod                             |
| Authentication   | AWS Cognito                                          |
| Search and data  | PostgreSQL, pgvector, Prisma                         |
| Background jobs  | BullMQ, Redis                                        |
| Documents and AI | AWS S3, PDF.js, OpenAI                               |
| Deployment       | Vercel frontend; Docker Compose and Nginx on AWS EC2 |

The RAG pipeline is built directly, without LangChain or a ready-made RAG framework. Express owns authentication and business logic; the worker handles document processing. Redis is used exclusively for background jobs.

## Run locally

You need **Node.js 22.22+ within the 22.x release line**, **npm 10+**, and **Docker with Compose**.

For a new checkout:

```sh
cp .env.example .env
```

Configure `.env` before starting:

- Set `POSTGRES_PASSWORD` to a URL-safe local password and use the same password in `DATABASE_URL`.
- Generate two independent keys with `openssl rand -base64 32` for `AUTH_COOKIE_SECRET` and `AUTH_CSRF_SECRET`.
- Configure Cognito, S3 and OpenAI for working authentication, uploads and answers. Placeholder values only support the application shell and health checks.
- Allow your local frontend origin in S3 CORS for direct uploads and PDF access. Set local AWS credentials using the entries in `.env.example`; production uses an EC2 IAM role.

Preserve an existing `.env` rather than overwriting it. Never commit credentials or reuse production secrets locally.

```sh
npm ci
docker compose up --build -d --wait
```

Open [localhost:3000](http://localhost:3000). Compose starts the frontend, API, worker, PostgreSQL and Redis, and applies database migrations before API startup.

To stop the services while retaining local data:

```sh
docker compose down
```

For development checks, run `npm run check`. Production builds require a valid HTTPS `API_UPSTREAM_ORIGIN`. Environment defaults are in [.env.example](.env.example); backend production settings are in [.env.production.example](.env.production.example).

## Project documentation

- [Roadmap and implementation progress](PLAN.md)
- [Architecture and technical decisions](docs/DECISIONS.md)
- [Engineering instructions](AGENTS.md)
- [AI development corrections](docs/AI_LOG.md)

The deployed sample-document flow has been manually verified through upload, processing, question answering and citation viewing. Broader security, concurrency, recovery and load testing remain separate acceptance work.
