-- The Highlight of an Event item (ADR-0021): the mark that takes the item to
-- the Summary, apart from its Fields'. The items already there are born out of it.
-- AlterTable
ALTER TABLE "event_items" ADD COLUMN "highlight" BOOLEAN NOT NULL DEFAULT false;
