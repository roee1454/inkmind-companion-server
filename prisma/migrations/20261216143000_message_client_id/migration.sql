-- BC-068: the id the app gives a staff send, so a retried send is not sent twice.
ALTER TABLE "messages" ADD COLUMN "clientId" TEXT;

CREATE UNIQUE INDEX "messages_clientId_key" ON "messages"("clientId");
