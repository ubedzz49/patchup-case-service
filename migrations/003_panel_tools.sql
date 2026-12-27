-- v3 panel tools: private panel notes, the shared board, the understanding note, testimonials,
-- the mutual mediator, reminders and deadline alerts

CREATE TABLE panel_notes (
  sitting_id UUID NOT NULL REFERENCES sittings(id) ON DELETE CASCADE,
  expert_id UUID NOT NULL,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sitting_id, expert_id)
);
CREATE INDEX panel_notes_case_idx ON panel_notes (case_id);

CREATE TABLE board_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('agreed','homework')),
  body TEXT NOT NULL,
  party_id UUID REFERENCES case_parties(id),
  created_by UUID NOT NULL,
  created_by_name TEXT NOT NULL,
  done_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX board_items_case_idx ON board_items (case_id, created_at);

CREATE TABLE understanding_notes (
  case_id UUID PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  written_by UUID NOT NULL,
  written_by_name TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE understanding_acks (
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  party_id UUID NOT NULL REFERENCES case_parties(id) ON DELETE CASCADE,
  acked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, party_id)
);

ALTER TABLE ratings ADD COLUMN testimonial TEXT;
ALTER TABLE ratings ADD COLUMN testimonial_hidden BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX ratings_testimonials_idx ON ratings (expert_id, created_at DESC) WHERE testimonial IS NOT NULL AND NOT testimonial_hidden;

ALTER TABLE cases ADD COLUMN mediator_name TEXT;
ALTER TABLE cases ADD COLUMN mediator_phone TEXT;
ALTER TABLE cases ADD COLUMN alerts_sent TEXT[] NOT NULL DEFAULT '{}';

-- a paid sitting that gets rescheduled stays paid
ALTER TABLE sittings ADD COLUMN was_paid BOOLEAN NOT NULL DEFAULT false;
UPDATE sittings SET was_paid = true WHERE status IN ('paid','completed') AND billable;

CREATE TABLE sitting_reminders (
  sitting_id UUID NOT NULL REFERENCES sittings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('24h','1h')),
  scheduled_for TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sitting_id, kind, scheduled_for)
);
