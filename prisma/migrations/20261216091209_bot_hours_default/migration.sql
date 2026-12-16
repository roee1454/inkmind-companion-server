-- B-87 (BC-058): the bot keeps fixed hours by default, 09:00-21:00 every day, editable in the studio settings.
-- A studio that never set hours (always_on with no windows) moves to those hours; one that chose hours keeps them.
UPDATE "settings"
SET "botScheduleMode" = 'custom_hours', "botActiveHours" = '[{"day":0,"start":"09:00","end":"21:00"},{"day":1,"start":"09:00","end":"21:00"},{"day":2,"start":"09:00","end":"21:00"},{"day":3,"start":"09:00","end":"21:00"},{"day":4,"start":"09:00","end":"21:00"},{"day":5,"start":"09:00","end":"21:00"},{"day":6,"start":"09:00","end":"21:00"}]'
WHERE "botScheduleMode" = 'always_on' AND ("botActiveHours" IS NULL OR "botActiveHours" = '[]'::jsonb);

UPDATE "settings" SET "botActiveHours" = '[]' WHERE "botActiveHours" IS NULL;

ALTER TABLE "settings" ALTER COLUMN "botScheduleMode" SET DEFAULT 'custom_hours',
ALTER COLUMN "botActiveHours" SET NOT NULL,
ALTER COLUMN "botActiveHours" SET DEFAULT '[{"day":0,"start":"09:00","end":"21:00"},{"day":1,"start":"09:00","end":"21:00"},{"day":2,"start":"09:00","end":"21:00"},{"day":3,"start":"09:00","end":"21:00"},{"day":4,"start":"09:00","end":"21:00"},{"day":5,"start":"09:00","end":"21:00"},{"day":6,"start":"09:00","end":"21:00"}]';
