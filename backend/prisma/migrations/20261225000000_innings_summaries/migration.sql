-- Persist async AI (or deterministic fallback) innings summaries with exactly 3 factual highlights.
CREATE TABLE IF NOT EXISTS "innings_summaries" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "cycle_id" TEXT NOT NULL,
    "innings" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "highlights" TEXT[] NOT NULL,
    "source" "commentary_source" NOT NULL DEFAULT 'fallback',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "innings_summaries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "innings_summaries_highlights_len_check" CHECK (array_length("highlights", 1) = 3)
);

CREATE UNIQUE INDEX IF NOT EXISTS "innings_summaries_cycle_id_innings_key" ON "innings_summaries"("cycle_id", "innings");
CREATE INDEX IF NOT EXISTS "innings_summaries_match_id_created_at_idx" ON "innings_summaries"("match_id", "created_at");

ALTER TABLE "innings_summaries" ADD CONSTRAINT "innings_summaries_match_id_fkey"
  FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "innings_summaries" ADD CONSTRAINT "innings_summaries_cycle_id_fkey"
  FOREIGN KEY ("cycle_id") REFERENCES "match_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
