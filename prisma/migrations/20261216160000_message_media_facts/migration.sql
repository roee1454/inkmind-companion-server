-- BC-069: what the app needs to draw a file's bubble before it downloads the file.
ALTER TABLE "messages" ADD COLUMN "mediaMime" TEXT,
ADD COLUMN "mediaName" TEXT,
ADD COLUMN "mediaBytes" INTEGER,
ADD COLUMN "mediaWidth" INTEGER,
ADD COLUMN "mediaHeight" INTEGER;

-- Files stored before: the name is the last part of the key, the type follows its extension. Size and picture
-- dimensions stay unknown (the app falls back to a fixed frame).
UPDATE "messages"
SET "mediaName" = regexp_replace("mediaKey", '^.*/', ''),
    "mediaMime" = CASE lower(substring("mediaKey" from '\.([A-Za-z0-9]+)$'))
      WHEN 'jpg' THEN 'image/jpeg'
      WHEN 'jpeg' THEN 'image/jpeg'
      WHEN 'png' THEN 'image/png'
      WHEN 'webp' THEN 'image/webp'
      WHEN 'gif' THEN 'image/gif'
      WHEN 'mp4' THEN 'video/mp4'
      WHEN '3gp' THEN 'video/3gpp'
      WHEN 'ogg' THEN 'audio/ogg'
      WHEN 'mp3' THEN 'audio/mpeg'
      WHEN 'm4a' THEN 'audio/mp4'
      WHEN 'pdf' THEN 'application/pdf'
      ELSE 'application/octet-stream'
    END
WHERE "mediaKey" IS NOT NULL;
