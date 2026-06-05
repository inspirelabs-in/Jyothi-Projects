# Leads Agent

AI-powered lead intelligence platform. Discovers companies, researches decision-makers, and surfaces high-intent opportunities automatically.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16, TypeScript, Tailwind v4, shadcn/ui, @hugeicons/react |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2.0 (async), Alembic, LiteLLM |
| Database | PostgreSQL 17 (via Docker) |

---

## Quick Start (Docker — recommended)

### Prerequisites
- Docker & Docker Compose

### Run everything

```bash
# Start all services (Postgres, API, Web)
docker compose up --build
```

Services:
| Service | URL |
|---------|-----|
| Web app | http://localhost:3000 |
| API | http://localhost:8000 |
| API health | http://localhost:8000/health |
| PostgreSQL | localhost:5432 |

`docker compose up` handles everything — Postgres provisioning, Alembic migrations, and running both backend & frontend.

---

## Manual Development Setup

### 1. Backend

```bash
# Create & activate virtual env
python -m venv .venv
.\.venv\Scripts\Activate.ps1   # Windows
# source .venv/bin/activate    # macOS / Linux

# Install deps
pip install -e .[dev]

# Copy env
cp .env.example .env
```

### 2. Database (Postgres via Docker)

```bash
docker run -d --name pg-leads \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=jyothi \
  -p 5432:5432 \
  postgres:17-alpine
```

### 3. Run migrations

```bash
alembic upgrade head
```

### 4. Start backend

```bash
uvicorn backend.app:app --reload --port 8000
```

### 5. Frontend

```bash
cd web
npm install
npm run dev
```

Frontend runs at http://localhost:3000.

---

## Project Structure

```
backend/
├── app.py              # FastAPI app
├── config.py           # Environment settings
├── constants/          # App constants
├── controllers/        # Business logic
├── db/                 # Async engine + session
├── llm/                # LLM execution (LiteLLM)
├── models/             # SQLAlchemy ORM models
├── prompts/            # Prompt templates
├── routes/             # API route handlers
├── types/              # Pydantic schemas
└── utils/              # Utilities

web/src/
├── app/
│   ├── (public)/       # Landing page (/)
│   ├── (private)/      # Dashboard (/dashboard)
│   ├── globals.css     # Brand theme
│   └── layout.tsx      # Root layout
├── components/ui/      # shadcn components
├── constants/          # env.ts + config
├── hooks/              # TanStack Query hooks
├── types/              # TypeScript interfaces
└── utils/              # cn(), formatDate()
```

## API Routes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Health check |
| GET | `/api/v1/leads` | List leads |
| POST | `/api/v1/leads` | Create lead |
| GET | `/api/v1/leads/{id}` | Get lead |
