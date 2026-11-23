-- The customer's declaration is the only copy.
ALTER TABLE "appointments" DROP COLUMN "healthDeclarationSigned",
DROP COLUMN "healthDeclarationDate",
DROP COLUMN "healthDeclarationUrl",
DROP COLUMN "healthDeclarationAnswers";
