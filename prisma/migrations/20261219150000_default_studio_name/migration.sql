-- BC-080: the studio is always named INKMIND Tattoos; onboarding no longer asks for a name.
UPDATE "settings" SET "studioName" = 'INKMIND Tattoos' WHERE btrim("studioName") = '';
