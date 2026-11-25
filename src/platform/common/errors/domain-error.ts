import { HttpException } from '@nestjs/common';
import { ERRORS, type ErrorCode } from './error-catalogue.js';

/**
 * An expected failure with a stable machine `code` the Companion app switches on and a Hebrew
 * `message` it may show. The status and the default message come from the catalogue; pass `message`
 * where the site has a more specific text. Rendered as problem+json by `ProblemDetailsFilter`.
 */
export function domainError(code: ErrorCode, message?: string): HttpException {
  const entry = ERRORS[code];
  return new HttpException(
    { code, message: message ?? entry.message },
    entry.status,
  );
}
