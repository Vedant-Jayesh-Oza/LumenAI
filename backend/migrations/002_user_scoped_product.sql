-- ===========================================================================
-- Migration 002 — User ↔ Product (1:1), Product → Projects (1:many)
--
-- Clean-slate restructure:
--   * Adds a single `products` row per user (replaces project-scoped
--     product_context). User → Product is strictly 1:1.
--   * Projects now link to product_id (not user_id).
--   * rice_config moves to product scope; prompts + tone_config stay on user.
--   * Every table gets `updated_at` auto-bumped via trigger.
--
-- Per the team decision: drop & recreate everything (no row migration).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Drop everything in dependency order
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS tickets         CASCADE;
DROP TABLE IF EXISTS artifacts       CASCADE;
DROP TABLE IF EXISTS features        CASCADE;
DROP TABLE IF EXISTS personas        CASCADE;
DROP TABLE IF EXISTS themes          CASCADE;
DROP TABLE IF EXISTS signals         CASCADE;
DROP TABLE IF EXISTS sprints         CASCADE;
DROP TABLE IF EXISTS rice_config     CASCADE;
DROP TABLE IF EXISTS tone_config     CASCADE;
DROP TABLE IF EXISTS prompts         CASCADE;
DROP TABLE IF EXISTS projects        CASCADE;
DROP TABLE IF EXISTS product_context CASCADE;  -- legacy name
DROP TABLE IF EXISTS products        CASCADE;
DROP TABLE IF EXISTS users           CASCADE;

DROP FUNCTION IF EXISTS set_updated_at() CASCADE;

-- ---------------------------------------------------------------------------
-- 2. Extension + shared trigger
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS vector;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Products: 1:1 with users. The 4 mandatory fields enforce the onboarding
-- gate; the rest are optional extended context shown on /settings/product.
CREATE TABLE products (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    -- Mandatory at creation (cannot be NULL)
    product_name         TEXT NOT NULL,
    tagline              TEXT NOT NULL,
    domain               TEXT NOT NULL,
    business_model       TEXT NOT NULL,
    -- Optional extended context (editable from /settings/product)
    target_audience      TEXT,
    audience_size        TEXT,
    key_user_problems    TEXT[]  DEFAULT '{}',
    platforms            TEXT[]  DEFAULT '{}',
    tech_stack           TEXT,
    integrations         TEXT[]  DEFAULT '{}',
    design_principles    TEXT[]  DEFAULT '{}',
    guardrails           TEXT[]  DEFAULT '{}',
    existing_features    JSONB   DEFAULT '[]'::jsonb,
    auto_append_features BOOLEAN DEFAULT true,
    competitors          JSONB   DEFAULT '[]'::jsonb,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE projects (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sprints (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    north_star TEXT,
    okrs       JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE signals (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sprint_id   UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL,
    source_file TEXT,
    user_id_ref TEXT,
    raw_text    TEXT NOT NULL,
    sentiment   TEXT,
    severity    TEXT,
    tags        TEXT[],
    embedding   vector(1536),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE themes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sprint_id      UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    description    TEXT,
    signal_ids     UUID[],
    frequency      INT NOT NULL,
    severity_score FLOAT,
    centroid       vector(1536),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE personas (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sprint_id    UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    goals        TEXT[],
    frustrations TEXT[],
    behaviors    TEXT[],
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE features (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sprint_id       UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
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
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE artifacts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feature_id   UUID NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    type         TEXT NOT NULL,
    content_md   TEXT,
    content_json JSONB,
    export_url   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE tickets (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feature_id          UUID NOT NULL REFERENCES features(id) ON DELETE CASCADE,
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
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prompts stay user-scoped (per-PM customization).
CREATE TABLE prompts (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module        TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, module)
);

-- Tone stays user-scoped.
CREATE TABLE tone_config (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    style          TEXT DEFAULT 'professional',
    engineer_voice TEXT,
    exec_voice     TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RICE moves to product scope.
CREATE TABLE rice_config (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id        UUID NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
    weight_reach      FLOAT DEFAULT 1.0,
    weight_impact     FLOAT DEFAULT 1.0,
    weight_confidence FLOAT DEFAULT 1.0,
    weight_effort     FLOAT DEFAULT 1.0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 4. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX idx_signals_sprint    ON signals(sprint_id);
CREATE INDEX idx_signals_embedding ON signals USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_themes_sprint     ON themes(sprint_id);
CREATE INDEX idx_features_sprint   ON features(sprint_id);
CREATE INDEX idx_features_pipeline ON features(pipeline_status);
CREATE INDEX idx_tickets_feature   ON tickets(feature_id);
CREATE INDEX idx_projects_product  ON projects(product_id);
CREATE INDEX idx_sprints_project   ON sprints(project_id);

-- ---------------------------------------------------------------------------
-- 5. updated_at auto-bump triggers (every table)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOR tbl IN
        SELECT unnest(ARRAY[
            'users', 'products', 'projects', 'sprints', 'signals',
            'themes', 'personas', 'features', 'artifacts', 'tickets',
            'prompts', 'tone_config', 'rice_config'
        ])
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%1$s_updated_at
             BEFORE UPDATE ON %1$I
             FOR EACH ROW EXECUTE FUNCTION set_updated_at();',
            tbl
        );
    END LOOP;
END $$;
