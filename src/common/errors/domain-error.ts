import { HttpException } from '@nestjs/common';

/**
 * An expected failure with a stable machine `code` the Companion app switches on and a Hebrew
 * `message` it may show. Rendered as problem+json by `ProblemDetailsFilter`.
 */
export function domainError(
  status: number,
  code: string,
  message: string,
): HttpException {
  return new HttpException({ code, message }, status);
}
