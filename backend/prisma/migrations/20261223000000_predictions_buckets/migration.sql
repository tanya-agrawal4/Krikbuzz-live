-- Add ADJACENT and CANCELLED statuses to prediction_status enum.
ALTER TYPE "prediction_status" ADD VALUE IF NOT EXISTS 'adjacent';
ALTER TYPE "prediction_status" ADD VALUE IF NOT EXISTS 'cancelled';

-- Add bucket-based prediction columns and make legacy predicted_runs optional.
ALTER TABLE "predictions"
  ADD COLUMN IF NOT EXISTS "predicted_bucket" TEXT,
  ADD COLUMN IF NOT EXISTS "actual_bucket" TEXT,
  ALTER COLUMN "predicted_runs" DROP NOT NULL;

-- Backfill predicted_bucket for any pre-existing rows before enforcing NOT NULL.
UPDATE "predictions"
SET "predicted_bucket" = CASE
  WHEN COALESCE("predicted_runs", 0) <= 5 THEN '0-5'
  WHEN "predicted_runs" <= 10 THEN '6-10'
  ELSE '11+'
END
WHERE "predicted_bucket" IS NULL;

ALTER TABLE "predictions"
  ALTER COLUMN "predicted_bucket" SET NOT NULL;

-- Enforce valid prediction buckets at the database level.
ALTER TABLE "predictions"
  ADD CONSTRAINT "predictions_predicted_bucket_check"
  CHECK ("predicted_bucket" IN ('0-5', '6-10', '11+'));
