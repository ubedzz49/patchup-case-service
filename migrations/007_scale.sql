-- v5: experts' weekly hours (India time) and days away, used to suggest sitting times
CREATE TABLE expert_availability (
  expert_id UUID PRIMARY KEY,
  weekly JSONB NOT NULL DEFAULT '{}',
  away DATE[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
