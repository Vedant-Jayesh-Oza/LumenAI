CREATE EXTENSION IF NOT EXISTS vector;

-- Users (local session only — no real auth)
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Projects (one product = one project)
CREATE TABLE projects (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Sprints (one discovery cycle within a project)
CREATE TABLE sprints (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  north_star TEXT,
  okrs       JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Signals (atomic user feedback items — output of M1)
CREATE TABLE signals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id   UUID REFERENCES sprints(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  source_file TEXT,
  user_id_ref TEXT,
  raw_text    TEXT NOT NULL,
  sentiment   TEXT,
  severity    TEXT,
  tags        TEXT[],
  embedding   vector(1536),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Themes (clustered signal groups — output of M2)
CREATE TABLE themes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id      UUID REFERENCES sprints(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  description    TEXT,
  signal_ids     UUID[],
  frequency      INT NOT NULL,
  severity_score FLOAT,
  centroid       vector(1536),
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- Personas (output of M2)
CREATE TABLE personas (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id    UUID REFERENCES sprints(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  goals        TEXT[],
  frustrations TEXT[],
  behaviors    TEXT[],
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- Features (prioritized proposals — output of M3)
CREATE TABLE features (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id       UUID REFERENCES sprints(id) ON DELETE CASCADE,
  theme_id        UUID REFERENCES themes(id),
  name            TEXT NOT NULL,
  description     TEXT,
  rice_reach      FLOAT NOT NULL,
  rice_impact     FLOAT NOT NULL,
  rice_confidence FLOAT NOT NULL,
  rice_effort     FLOAT NOT NULL,
  rice_score      FLOAT NOT NULL,
  rice_overrides  JSONB,
  okr_alignment   TEXT,
  okr_explanation TEXT,
  roadmap_slot    TEXT DEFAULT 'next',
  pipeline_status TEXT DEFAULT 'prioritized',
  moscow          TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Artifacts (documents produced by M4/M5/M6)
CREATE TABLE artifacts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feature_id   UUID REFERENCES features(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  content_md   TEXT,
  content_json JSONB,
  export_url   TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- Tickets (atomic dev tasks — output of M7)
CREATE TABLE tickets (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feature_id          UUID REFERENCES features(id) ON DELETE CASCADE,
  title               TEXT NOT NULL,
  description         TEXT NOT NULL,
  acceptance_criteria TEXT[],
  size                TEXT NOT NULL,
  size_reasoning      TEXT,
  dependencies        UUID[],
  risk_flag           TEXT,
  source_quote_ids    UUID[],
  sprint_group        TEXT,
  order_index         INT DEFAULT 0,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);

-- Prompts (editable prompt registry — M-Settings)
CREATE TABLE prompts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID REFERENCES users(id) ON DELETE CASCADE,
  module        TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, module)
);

-- Tone config (M-Settings)
CREATE TABLE tone_config (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID REFERENCES users(id) ON DELETE CASCADE UNIQUE,
  style          TEXT DEFAULT 'professional',
  engineer_voice TEXT,
  exec_voice     TEXT,
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- RICE weight config (M-Settings)
CREATE TABLE rice_config (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID REFERENCES users(id) ON DELETE CASCADE UNIQUE,
  weight_reach      FLOAT DEFAULT 1.0,
  weight_impact     FLOAT DEFAULT 1.0,
  weight_confidence FLOAT DEFAULT 1.0,
  weight_effort     FLOAT DEFAULT 1.0,
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX idx_signals_sprint    ON signals(sprint_id);
CREATE INDEX idx_signals_embedding ON signals USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_themes_sprint     ON themes(sprint_id);
CREATE INDEX idx_features_sprint   ON features(sprint_id);
CREATE INDEX idx_features_pipeline ON features(pipeline_status);
CREATE INDEX idx_tickets_feature   ON tickets(feature_id);

-- [UPDATED] Product Context — global product guardrails injected into every module prompt
CREATE TABLE product_context (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id           UUID REFERENCES projects(id) ON DELETE CASCADE UNIQUE,
  product_name         TEXT NOT NULL,
  tagline              TEXT,
  domain               TEXT,
  business_model       TEXT,
  target_audience      TEXT,
  audience_size        TEXT,
  key_user_problems    TEXT[] DEFAULT '{}',
  platforms            TEXT[] DEFAULT '{}',
  tech_stack           TEXT,
  integrations         TEXT[] DEFAULT '{}',
  design_principles    TEXT[] DEFAULT '{}',
  guardrails           TEXT[] DEFAULT '{}',
  existing_features    JSONB DEFAULT '[]',
  auto_append_features BOOLEAN DEFAULT true,
  competitors          JSONB DEFAULT '[]',
  created_at           TIMESTAMPTZ DEFAULT now(),
  updated_at           TIMESTAMPTZ DEFAULT now()
);
