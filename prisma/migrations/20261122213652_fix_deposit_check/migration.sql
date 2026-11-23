-- settings_deposit_has_amount passed when "depositAmount" was NULL: a CHECK accepts NULL, and
-- `NOT true OR NULL` is NULL. COALESCE makes a missing amount count as 0, so it fails as intended.
ALTER TABLE "settings" DROP CONSTRAINT "settings_deposit_has_amount";
ALTER TABLE "settings"
  ADD CONSTRAINT "settings_deposit_has_amount"
  CHECK (NOT "depositRequired" OR COALESCE("depositAmount", 0) > 0)
  NOT VALID;
