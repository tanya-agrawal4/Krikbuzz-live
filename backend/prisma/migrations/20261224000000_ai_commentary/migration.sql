-- Track whether a ball's commentary line is deterministic, AI-generated, or deterministic fallback.
CREATE TYPE "commentary_source" AS ENUM ('deterministic', 'ai', 'fallback');

ALTER TABLE "balls"
  ADD COLUMN IF NOT EXISTS "commentary_source" "commentary_source" NOT NULL DEFAULT 'deterministic';
