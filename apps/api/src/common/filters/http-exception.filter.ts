import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

interface DriverError {
  code?: string;
  errno?: number;
  sqlMessage?: string;
  cause?: DriverError;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = '';
    let message = 'An unexpected error occurred. Please try again.';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        message = Array.isArray(record.message)
          ? record.message.join('; ')
          : typeof record.message === 'string'
            ? record.message
            : exception.message;
        code = typeof record.code === 'string' ? record.code : '';
        details = record.details;
      }
      if (!code) code = CODE_BY_STATUS[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR');
    } else {
      // Drizzle wraps driver errors in DrizzleQueryError with the mysql2 error on `cause`.
      const raw = exception as DriverError;
      const driver: DriverError = raw?.cause?.code ? raw.cause : raw;
      if (driver?.code === 'ER_DUP_ENTRY') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'That record already exists or conflicts with an existing record.';
      } else if (driver?.code === 'ER_LOCK_DEADLOCK' || driver?.code === 'ER_LOCK_WAIT_TIMEOUT') {
        status = HttpStatus.CONFLICT;
        code = 'CONCURRENT_UPDATE';
        message = 'The request conflicted with another update. Please try again.';
      } else if (driver?.code === 'LIMIT_FILE_SIZE') {
        status = HttpStatus.PAYLOAD_TOO_LARGE;
        code = 'FILE_TOO_LARGE';
        message = 'The uploaded file is too large.';
      } else {
        const stack = exception instanceof Error ? exception.stack : String(exception);
        this.logger.error(`Unhandled error on ${request.method} ${request.originalUrl}: ${stack}`);
      }
      if (!code) code = status >= 500 ? 'INTERNAL_ERROR' : 'ERROR';
    }

    if (status >= 500 && status !== HttpStatus.SERVICE_UNAVAILABLE) {
      const stack = exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(`${request.method} ${request.originalUrl} -> ${status}: ${stack}`);
    }

    response.status(status).json({
      statusCode: status,
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      timestamp: new Date().toISOString(),
      path: request.originalUrl,
    });
  }
}
