-- Form posts in the browsing lab (/t/browse/<run>/submit). Linked to hits by `hit`.
-- Field names and value lengths only (JSON), never the values.
CREATE TABLE browse_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hit TEXT NOT NULL,
  ts TEXT NOT NULL,
  run TEXT,
  fields TEXT
);
CREATE INDEX browse_forms_hit ON browse_forms (hit);
