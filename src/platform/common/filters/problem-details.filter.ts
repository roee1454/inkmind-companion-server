import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationException } from 'nestjs-zod';
import type { ZodError } from 'zod';
import { ERRORS, type ErrorCode } from '../errors/error-catalogue.js';
import type { ProblemDetails } from '../http/problem-details.dto.js';

const STATUS_CODES: Record<number, ErrorCode> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  // The only bodies that can be this big are staff attachments; the upload refuses them before reading them all.
  413: 'attachment_too_large',
  422: 'unprocessable',
  429: 'rate_limited',
};

/** Turns every thrown error into `application/problem+json`. Unknown errors never leak details. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const problem = this.toProblem(exception, request.originalUrl);

    // The code only, so a search over the logs counts one error and carries no customer data.
    this.logger.log(
      `${request.method} ${request.path} ${problem.status} ${problem.code}`,
    );
    if (problem.status >= 500) {
      this.logger.error(
        `${request.method} ${request.originalUrl}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response
      .status(problem.status)
      .type('application/problem+json')
      .json(problem);
  }

  private toProblem(exception: unknown, instance: string): ProblemDetails {
    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodError;
      return {
        type: 'about:blank',
        title: 'Validation failed',
        status: HttpStatus.BAD_REQUEST,
        code: 'validation_failed',
        instance,
        errors: zodError.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const detail =
        typeof body === 'string'
          ? body
          : (body as { message?: string | string[] }).message;
      const code =
        typeof body === 'object' &&
        'code' in body &&
        typeof body.code === 'string' &&
        body.code in ERRORS
          ? (body.code as ErrorCode)
          : (STATUS_CODES[status] ?? 'error');
      return {
        type: 'about:blank',
        title:
          HttpStatus[status]
            ?.toLowerCase()
            .split('_')
            .map((w) => w[0]?.toUpperCase() + w.slice(1))
            .join(' ') ?? exception.name,
        status,
        code,
        detail: Array.isArray(detail) ? detail.join('; ') : detail,
        instance,
      };
    }
    return {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'internal_error',
      instance,
    };
  }
}
