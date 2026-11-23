/** Pure notification rules. No Nest or Prisma imports. */

/** The app route that opens a conversation. Links are routes of the Companion app, not web URLs. */
export function conversationLink(conversationId: string): string {
  return `/conversations/${conversationId}`;
}

/** What a customer's WhatsApp message looks like as a push: the title says who wrote. */
export function whatsAppPushTitle(sender: string): string {
  return `הודעה חדשה: ${sender}`;
}
