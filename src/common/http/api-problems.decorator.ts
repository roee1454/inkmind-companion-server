import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ProblemDetailsDto } from './problem-details.dto.js';

const DESCRIPTIONS: Record<number, string> = {
  400: 'Validation failed or the request is malformed',
  401: 'Missing, invalid or expired credentials',
  403: 'The signed-in member is not allowed to do this',
  404: 'The thing asked for does not exist',
  409: 'Conflicts with the current state (duplicate, last owner, ...)',
  410: 'The link or token is no longer valid',
  429: 'Too many attempts; try again later',
  502: 'An external service (WhatsApp, Google, ...) refused or failed',
};

/** Documents the problem+json responses a route can produce, so the generated client knows them. */
export const ApiProblems = (...statuses: number[]) =>
  applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: DESCRIPTIONS[status] ?? 'Error',
        type: ProblemDetailsDto,
      }),
    ),
  );
