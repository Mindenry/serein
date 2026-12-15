import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: { id: string } }>();
    const response = http.getResponse<Response>();
    const started = Date.now();
    const emit = (error?: unknown) => {
      const status = error ? (error as { status?: number }).status ?? 500 : response.statusCode;
      const path = request.originalUrl.split('?')[0];
      this.logger.log(
        JSON.stringify({
          event: 'http_request',
          method: request.method,
          path,
          status,
          durationMs: Date.now() - started,
          userId: request.user?.id ?? null,
        }),
      );
    };
    return next.handle().pipe(
      tap({
        next: () => emit(),
        error: (error) => emit(error),
      }),
    );
  }
}
