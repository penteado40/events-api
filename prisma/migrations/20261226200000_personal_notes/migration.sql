-- Personal notes (PROJ-204): each entry of a people Field, a User or a loose
-- name, may have one, and the Field says who sees them. Only adds: every Field
-- there starts PRIVATE and every entry with no note, no row is rewritten, and
-- the API of before it keeps working, with the defaults.
-- CreateEnum
CREATE TYPE "PersonalNotesVisibility" AS ENUM ('PRIVATE', 'ALL');

-- AlterTable
ALTER TABLE "event_item_field_people" ADD COLUMN "personalNote" TEXT;

-- AlterTable
ALTER TABLE "event_item_fields" ADD COLUMN "personalNotesVisibility" "PersonalNotesVisibility" NOT NULL DEFAULT 'PRIVATE';
