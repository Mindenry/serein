import type { LoggerService } from '@nestjs/common';

type Level = 'debug' | 'info' | 'warn' | 'error';

function serialize(level: Level, message: unknown, context?: string, trace?: string): string {
  if (typeof message === 'string') {
    try {
      const parsed = JSON.parse(message) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return JSON.stringify({ timestamp: new Date().toISOString(), level, context: context ?? null, ...parsed });
      }
    } catch {
      // Plain-text log message; wrap it below.
    }
  }
  const text =
    message instanceof Error
      ? message.message
      : typeof message === 'string'
        ? message
        : (() => {
            try {
              return JSON.stringify(message);
            } catch {
              return String(message);
            }
          })();
  const stack = trace ?? (message instanceof Error ? message.stack : undefined);
  return JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    context: context ?? null,
    message: text,
    ...(stack ? { trace: stack } : {}),
  });
}

/** Minimal structured JSON logger for production and local debugging. */
export class StructuredLogger implements LoggerService {
  log(message: unknown, context?: string): void {
    process.stdout.write(`${serialize('info', message, context)}\n`);
  }
  error(message: unknown, trace?: string, context?: string): void {
    process.stderr.write(`${serialize('error', message, context, trace)}\n`);
  }
  warn(message: unknown, context?: string): void {
    process.stderr.write(`${serialize('warn', message, context)}\n`);
  }
  debug(message: unknown, context?: string): void {
    if (process.env.NODE_ENV !== 'production') process.stdout.write(`${serialize('debug', message, context)}\n`);
  }
  verbose(message: unknown, context?: string): void {
    this.debug(message, context);
  }
}
