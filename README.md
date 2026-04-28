# Lumen

AI-native product discovery tool that turns raw customer feedback into prioritized features, PRD specs, and dev-ready tickets.

## Setup

```bash
# 1. Clone the repo
git clone <repo-url>
cd lumen

# 2. Copy and fill in environment variables
cp .env.example .env
cp backend/.env.example backend/.env
# Edit backend/.env with your real API keys

# 3. Start the stack
docker compose up --build
```

## Services

- Frontend: http://localhost:3000
- Backend: http://localhost:8000
- API health check: http://localhost:8000/api/v1/health
