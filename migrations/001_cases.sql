CREATE TABLE cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  owner_is_party BOOLEAN NOT NULL,
  category TEXT NOT NULL,
  sub_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  voice_note_key TEXT,
  since_text TEXT NOT NULL DEFAULT '',
  hoped_outcome TEXT NOT NULL DEFAULT '',
  preferred_language TEXT NOT NULL DEFAULT 'en',
  wants_scholar BOOLEAN NOT NULL,
  share_recordings BOOLEAN NOT NULL DEFAULT false,
  screening JSONB NOT NULL,
  terms_version TEXT NOT NULL,
  consent_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_panel' CHECK (status IN ('awaiting_panel','active','closed','cancelled')),
  outcome TEXT CHECK (outcome IN ('resolved','partly','unresolved','party_no_show','violation','cancelled')),
  closing_note TEXT,
  activated_at TIMESTAMPTZ,
  deadline_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX cases_owner_idx ON cases (owner_id, created_at DESC);
CREATE INDEX cases_status_idx ON cases (status, created_at DESC);

CREATE TABLE case_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  ordinal INT NOT NULL,
  name TEXT NOT NULL,
  relation TEXT NOT NULL,
  phone TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  religion TEXT,
  is_owner BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (case_id, ordinal),
  UNIQUE (case_id, phone)
);

CREATE TABLE case_experts (
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  expert_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('psychologist','scholar')),
  religion TEXT,
  name TEXT NOT NULL,
  -- rate frozen when invited, so a later rate change never alters an open case
  rate_paise INT NOT NULL,
  is_free BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','accepted','declined','replaced')),
  no_shows INT NOT NULL DEFAULT 0,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, expert_id)
);
CREATE INDEX case_experts_expert_idx ON case_experts (expert_id, status);

CREATE TABLE sittings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('one_on_one','huddle','joint','check_in')),
  label TEXT NOT NULL,
  party_ids UUID[] NOT NULL,
  expert_ids UUID[] NOT NULL,
  minutes INT NOT NULL,
  billable BOOLEAN NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','proposing','scheduled','paid','completed','missed','cancelled')),
  scheduled_at TIMESTAMPTZ,
  actual_minutes INT,
  no_join BOOLEAN NOT NULL DEFAULT false,
  completed_at TIMESTAMPTZ,
  UNIQUE (case_id, seq)
);
CREATE INDEX sittings_expert_gin ON sittings USING GIN (expert_ids);
CREATE INDEX sittings_upcoming_idx ON sittings (scheduled_at) WHERE status IN ('scheduled','paid');

CREATE TABLE slot_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sitting_id UUID NOT NULL REFERENCES sittings(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX slot_options_sitting_idx ON slot_options (sitting_id);

CREATE TABLE slot_picks (
  option_id UUID NOT NULL REFERENCES slot_options(id) ON DELETE CASCADE,
  expert_id UUID NOT NULL,
  PRIMARY KEY (option_id, expert_id)
);

CREATE TABLE messages (
  id BIGSERIAL PRIMARY KEY,
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL,
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('user','psychologist','scholar','system')),
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_case_idx ON messages (case_id, id);
