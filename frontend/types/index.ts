export type UUID = string;
export type ISODateString = string;

export type Sentiment = "positive" | "negative" | "neutral";
export type Severity = "high" | "medium" | "low";
export type OkrAlignment = "direct" | "indirect" | "none";
export type RoadmapSlot = "now" | "next" | "later";
export type PipelineStatus =
  | "ingestion"
  | "synthesis"
  | "prioritized"
  | "spec_draft"
  | "handoff"
  | "done";
export type Moscow = "must" | "should" | "could" | "wont";
export type TicketSize = "XS" | "S" | "M" | "L" | "XL";
export type SprintGroup = "sprint_1" | "sprint_2" | "sprint_3" | string;

export type BusinessModel =
  | "B2C Freemium"
  | "B2C Paid"
  | "B2B SaaS"
  | "B2B Enterprise"
  | "Marketplace"
  | "Other";

export type AudienceSize =
  | "Hundreds"
  | "Thousands"
  | "Tens of thousands"
  | "Hundreds of thousands"
  | "Millions";

export type Platform = "Web" | "iOS" | "Android" | "Desktop" | "API";

export type ExistingFeatureStatus = "Live" | "Planned" | "Deprecated";

export interface ExistingFeature {
  name: string;
  description: string;
  status: ExistingFeatureStatus;
}

export interface Competitor {
  name: string;
  positioning: string;
  key_features: string[];
  differentiators: string[];
}

export interface Product {
  id: UUID;
  user_id: UUID;
  product_name: string;
  tagline: string | null;
  domain: string | null;
  business_model: BusinessModel | null;
  target_audience: string | null;
  audience_size: AudienceSize | null;
  key_user_problems: string[];
  platforms: Platform[];
  tech_stack: string | null;
  integrations: string[];
  design_principles: string[];
  guardrails: string[];
  existing_features: ExistingFeature[];
  auto_append_features: boolean;
  competitors: Competitor[];
  created_at: ISODateString;
  updated_at: ISODateString;
}

/** @deprecated Use {@link Product} — schema migrated user-scoped. */
export type ProductContext = Product;

export interface Signal {
  id: UUID;
  sprint_id: UUID;
  source_type: string;
  source_file: string | null;
  user_id_ref: string | null;
  raw_text: string;
  sentiment: Sentiment;
  severity: Severity;
  tags: string[];
  created_at: ISODateString;
}

export interface Theme {
  id: UUID;
  sprint_id: UUID;
  name: string;
  description: string;
  signal_ids: UUID[];
  frequency: number;
  severity_score: number;
  created_at: ISODateString;
}

export interface Persona {
  id: UUID;
  sprint_id: UUID;
  name: string;
  goals: string[];
  frustrations: string[];
  behaviors: string[];
  created_at: ISODateString;
}

export interface Feature {
  id: UUID;
  sprint_id: UUID;
  theme_id: UUID | null;
  name: string;
  description: string;
  rice_reach: number;
  rice_impact: number;
  rice_confidence: number;
  rice_effort: number;
  rice_score: number;
  rice_overrides: Partial<{
    reach: number;
    impact: number;
    confidence: number;
    effort: number;
  }> | null;
  okr_alignment: OkrAlignment;
  okr_explanation: string;
  roadmap_slot: RoadmapSlot;
  pipeline_status: PipelineStatus;
  moscow: Moscow;
  created_at: ISODateString;
}

export interface PrdSection {
  section:
    | "title"
    | "change_history"
    | "overview"
    | "success_metrics"
    | "messaging"
    | "timeline"
    | "personas"
    | "user_scenarios"
    | "user_stories"
    | "features_out"
    | "designs"
    | "open_issues"
    | "qa"
    | "other_considerations";
  content: string;
}

export interface Artifact {
  id: UUID;
  feature_id: UUID;
  type: "prd" | "wireframe" | "comms" | "ticket_export" | string;
  content_md: string;
  content_json: Record<string, unknown> | null;
  export_url: string | null;
  created_at: ISODateString;
}

export interface Ticket {
  id: UUID;
  feature_id: UUID;
  title: string;
  description: string;
  acceptance_criteria: string[];
  size: TicketSize;
  size_reasoning: string;
  dependencies: string[];
  risk_flag: string | null;
  source_quote_ids: UUID[];
  sprint_group: SprintGroup;
  order_index: number;
  created_at: ISODateString;
}

export interface Prompt {
  module: string;
  system_prompt: string;
  updated_at: ISODateString;
}

export interface ToneConfig {
  style: "Professional" | "Direct" | "Warm";
  engineer_voice: string;
  exec_voice: string;
}

export interface RiceConfig {
  weight_reach: number;
  weight_impact: number;
  weight_confidence: number;
  weight_effort: number;
}

export type SSEEvent =
  | {
      type: "progress";
      payload: {
        step: "embedding" | "clustering" | "naming" | "personas";
      };
    }
  | { type: "theme"; payload: Theme }
  | { type: "persona"; payload: Persona }
  | { type: "feature"; payload: Feature }
  | { type: "section"; payload: PrdSection }
  | { type: "ticket"; payload: Ticket }
  | {
      type: "warning";
      payload: {
        step: string;
        code?: string;
        message: string;
        signal_count?: number;
        min_required?: number;
      };
    }
  | {
      type: "error";
      payload: { step?: string; message: string };
    }
  | {
      type: "done";
      payload: {
        theme_count?: number;
        persona_count?: number;
        feature_count?: number;
        artifact_id?: UUID;
        skipped_personas?: boolean;
      };
    };

export interface User {
  user_id: UUID;
  name: string;
  email: string;
  token: string;
  has_product: boolean;
}

export interface Project {
  id: UUID;
  product_id: UUID;
  name: string;
  description: string | null;
  sprint_count: number;
  created_at: ISODateString;
  updated_at: ISODateString;
}

export interface OkrEntry {
  key_result: string;
  target: string | null;
}

export interface Sprint {
  id: UUID;
  project_id: UUID;
  name: string;
  north_star: string | null;
  okrs: OkrEntry[];
  created_at: ISODateString;
  updated_at: ISODateString;
}
