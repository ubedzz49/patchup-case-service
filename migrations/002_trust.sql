-- v2 trust and safety: a rating card per expert, reports in every direction, recording retention
CREATE TABLE ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id),
  expert_id UUID NOT NULL,
  rater_id UUID NOT NULL,
  stars INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, expert_id)
);

CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id),
  reporter_kind TEXT NOT NULL CHECK (reporter_kind IN ('user','expert')),
  reporter_id UUID NOT NULL,
  against_kind TEXT NOT NULL CHECK (against_kind IN ('user','expert')),
  against_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL CHECK (source IN ('manual','rating','stopped_sitting')),
  sitting_id UUID,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed','dismissed')),
  admin_note TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- one open report per reporter and target in a case, so a report can't be spammed
CREATE UNIQUE INDEX reports_one_open_idx ON reports (case_id, reporter_id, against_id) WHERE status = 'open';
CREATE INDEX reports_status_idx ON reports (status, created_at);

ALTER TABLE cases ADD COLUMN recordings_purged_at TIMESTAMPTZ;
ALTER TABLE sittings ADD COLUMN stopped_reason TEXT;
CREATE INDEX cases_retention_idx ON cases (closed_at) WHERE recordings_purged_at IS NULL AND closed_at IS NOT NULL;
