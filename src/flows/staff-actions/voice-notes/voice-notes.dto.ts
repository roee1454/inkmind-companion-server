import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** The text fields that come with a staff recording (the file itself is the multipart `file`). */
export const sendVoiceNoteSchema = z.object({
  /** An id the app makes for this send (a UUID): sending again with it returns the voice note already sent (BC-068). */
  clientId: z.uuid().optional(),
  replyToWamid: z.string().optional(),
});

export class SendVoiceNoteDto extends createZodDto(sendVoiceNoteSchema) {}
