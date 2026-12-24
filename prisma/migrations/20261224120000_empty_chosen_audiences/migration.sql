-- An Audience chosen is never empty (PROJ-260): the Event items left with a
-- list of no one from before that rule go back to "Todos" (ALL). Data only,
-- and idempotent: with no such item, nothing changes. Written by the
-- migration, so no Author (ADR-0013), and with no Change in the Change log.
UPDATE "event_items" i
SET "audienceKind" = 'ALL',
    "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
    "updatedById" = NULL
WHERE i."audienceKind" = 'SELECTED'
  AND NOT EXISTS (
    SELECT 1 FROM "event_item_audience_members" m WHERE m."eventItemId" = i."id"
  );
