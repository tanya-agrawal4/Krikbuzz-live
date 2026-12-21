-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('fan', 'admin');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('upcoming', 'live', 'paused', 'completed');

-- CreateEnum
CREATE TYPE "cycle_status" AS ENUM ('in_progress', 'completed', 'abandoned');

-- CreateEnum
CREATE TYPE "team_side" AS ENUM ('home', 'away');

-- CreateEnum
CREATE TYPE "player_role" AS ENUM ('batter', 'bowler', 'all_rounder', 'wicketkeeper');

-- CreateEnum
CREATE TYPE "ball_extra_type" AS ENUM ('none', 'wide', 'no_ball', 'bye', 'leg_bye');

-- CreateEnum
CREATE TYPE "wicket_type" AS ENUM ('bowled', 'caught', 'lbw', 'run_out', 'stumped', 'hit_wicket');

-- CreateEnum
CREATE TYPE "prediction_status" AS ENUM ('pending', 'correct', 'incorrect');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'fan',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "team_a" TEXT NOT NULL,
    "team_b" TEXT NOT NULL,
    "team_a_short" TEXT NOT NULL,
    "team_b_short" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'T20',
    "overs_per_innings" INTEGER NOT NULL DEFAULT 20,
    "status" "match_status" NOT NULL DEFAULT 'upcoming',
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "current_cycle_number" INTEGER NOT NULL DEFAULT 1,
    "last_sequence" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_cycles" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "cycle_number" INTEGER NOT NULL,
    "status" "cycle_status" NOT NULL DEFAULT 'in_progress',
    "winner_team" TEXT,
    "result_summary" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "match_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL,
    "team_side" "team_side" NOT NULL,
    "role" "player_role" NOT NULL,
    "batting_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "balls" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "cycle_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "over_number" INTEGER NOT NULL,
    "ball_in_over" INTEGER NOT NULL,
    "is_legal_delivery" BOOLEAN NOT NULL DEFAULT true,
    "batter_id" TEXT NOT NULL,
    "non_striker_id" TEXT NOT NULL,
    "bowler_id" TEXT NOT NULL,
    "runs_off_bat" INTEGER NOT NULL DEFAULT 0,
    "extra_runs" INTEGER NOT NULL DEFAULT 0,
    "total_runs" INTEGER NOT NULL DEFAULT 0,
    "extra_type" "ball_extra_type" NOT NULL DEFAULT 'none',
    "is_wicket" BOOLEAN NOT NULL DEFAULT false,
    "wicket_type" "wicket_type",
    "dismissed_player_id" TEXT,
    "commentary" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "predictions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "cycle_id" TEXT NOT NULL,
    "innings" INTEGER NOT NULL,
    "over_number" INTEGER NOT NULL,
    "predicted_runs" INTEGER NOT NULL,
    "actual_runs" INTEGER,
    "points" INTEGER NOT NULL DEFAULT 0,
    "status" "prediction_status" NOT NULL DEFAULT 'pending',
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "match_cycles_match_id_status_idx" ON "match_cycles"("match_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "match_cycles_match_id_cycle_number_key" ON "match_cycles"("match_id", "cycle_number");

-- CreateIndex
CREATE INDEX "players_match_id_team_side_idx" ON "players"("match_id", "team_side");

-- CreateIndex
CREATE UNIQUE INDEX "players_match_id_team_side_batting_order_key" ON "players"("match_id", "team_side", "batting_order");

-- CreateIndex
CREATE INDEX "balls_match_id_cycle_id_sequence_idx" ON "balls"("match_id", "cycle_id", "sequence");

-- CreateIndex
CREATE INDEX "balls_match_id_cycle_id_innings_over_number_sequence_idx" ON "balls"("match_id", "cycle_id", "innings", "over_number", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "balls_match_id_sequence_key" ON "balls"("match_id", "sequence");

-- CreateIndex
CREATE INDEX "predictions_cycle_id_innings_over_number_status_idx" ON "predictions"("cycle_id", "innings", "over_number", "status");

-- CreateIndex
CREATE INDEX "predictions_match_id_status_points_idx" ON "predictions"("match_id", "status", "points");

-- CreateIndex
CREATE INDEX "predictions_user_id_points_idx" ON "predictions"("user_id", "points");

-- CreateIndex
CREATE UNIQUE INDEX "predictions_user_id_cycle_id_innings_over_number_key" ON "predictions"("user_id", "cycle_id", "innings", "over_number");

-- CreateIndex
CREATE INDEX "chat_messages_match_id_created_at_id_idx" ON "chat_messages"("match_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "chat_messages_user_id_created_at_idx" ON "chat_messages"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "match_cycles" ADD CONSTRAINT "match_cycles_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "match_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_batter_id_fkey" FOREIGN KEY ("batter_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_non_striker_id_fkey" FOREIGN KEY ("non_striker_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_bowler_id_fkey" FOREIGN KEY ("bowler_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_dismissed_player_id_fkey" FOREIGN KEY ("dismissed_player_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "match_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
