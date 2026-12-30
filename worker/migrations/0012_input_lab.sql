-- Input lab (Dec 2026): how an agent operates a page (/t/input/<run>/, worker/src/input-lab.mjs).
-- `body` is the recorder's JSON: event types, isTrusted, timing and browser values. No typed text.
CREATE TABLE input_lab (
  hit TEXT,
  ts TEXT NOT NULL,
  run TEXT NOT NULL,
  page TEXT NOT NULL,
  view TEXT NOT NULL,
  seq INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX input_lab_run ON input_lab (run, ts);
