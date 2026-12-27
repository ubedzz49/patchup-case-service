-- day 30 rules (Ubed 12-27): a case that runs out of time either closes as "expired", or, when
-- it is waiting on the family, pauses as "stalled" for our team to follow up
ALTER TABLE cases DROP CONSTRAINT cases_status_check;
ALTER TABLE cases ADD CONSTRAINT cases_status_check CHECK (status IN ('awaiting_panel','active','stalled','closed','cancelled'));
ALTER TABLE cases DROP CONSTRAINT cases_outcome_check;
ALTER TABLE cases ADD CONSTRAINT cases_outcome_check CHECK (outcome IN ('resolved','partly','unresolved','party_no_show','violation','cancelled','expired'));

ALTER TABLE cases ADD COLUMN stalled_at TIMESTAMPTZ;
ALTER TABLE cases ADD COLUMN extended_at TIMESTAMPTZ;
-- experts who never picked a time for a sitting the family proposed
ALTER TABLE cases ADD COLUMN unresponsive_experts UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE cases ADD COLUMN forfeited BOOLEAN NOT NULL DEFAULT false;

-- our team's calls to the family while a case is stalled
CREATE TABLE stall_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  admin_id UUID NOT NULL,
  reached BOOLEAN NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stall_contacts_case_idx ON stall_contacts (case_id, created_at);
CREATE INDEX cases_deadline_idx ON cases (deadline_at) WHERE status = 'active';
CREATE INDEX cases_stalled_idx ON cases (stalled_at) WHERE status = 'stalled';
