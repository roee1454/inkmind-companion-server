import { createZodDto } from 'nestjs-zod';
import { artistEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';

/** The same terms an estimate card is answered with. */
export class SendEstimateDto extends createZodDto(artistEstimateSchema) {}
