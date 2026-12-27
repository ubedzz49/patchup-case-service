-- v4 reach: "Call me instead" (our team calls and fills the case in with you) and "Explain Patch Up
-- first" (a free 10-minute call at a time you pick). The intake call's recording and notes travel
-- with the case the caller registers afterwards
CREATE TABLE callbacks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('intake','explain')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  best_time TEXT NOT NULL DEFAULT '',
  slot_at TIMESTAMPTZ,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','done','no_answer','closed')),
  attempts INT NOT NULL DEFAULT 0,
  admin_note TEXT NOT NULL DEFAULT '',
  recording_key TEXT,
  called_at TIMESTAMPTZ,
  case_id UUID REFERENCES cases(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX callbacks_phone_idx ON callbacks (phone, created_at DESC);
CREATE INDEX callbacks_open_idx ON callbacks (status, created_at) WHERE status IN ('new','no_answer');
-- one explain call per slot
CREATE UNIQUE INDEX callbacks_slot_idx ON callbacks (slot_at) WHERE kind = 'explain' AND status <> 'closed';

ALTER TABLE cases ADD COLUMN intake_callback_id UUID REFERENCES callbacks(id);
