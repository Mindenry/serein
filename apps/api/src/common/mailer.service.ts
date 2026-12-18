import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface MailDeliveryResult {
  /** True when the provider accepted the message. */
  delivered: boolean;
  /** True when no provider is configured, so the caller may surface the link as a demo affordance. */
  demo: boolean;
}

/**
 * Transactional email sender. Uses the Resend HTTP API when RESEND_API_KEY and
 * MAIL_FROM are configured; otherwise the app runs in demo mode and callers
 * receive the link to show in the interface (clearly labelled) instead.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  constructor(private readonly config: ConfigService) {}

  isDemo(): boolean {
    return !this.config.get<string>('RESEND_API_KEY') || !this.config.get<string>('MAIL_FROM');
  }

  async send(to: string, subject: string, text: string): Promise<MailDeliveryResult> {
    const apiKey = this.config.get<string>('RESEND_API_KEY') ?? '';
    const from = this.config.get<string>('MAIL_FROM') ?? '';
    if (!apiKey || !from) return { delivered: false, demo: true };

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!response.ok) {
        // Never log the body of the message: it carries single-use links.
        this.logger.warn(`Email delivery failed with status ${response.status}`);
        return { delivered: false, demo: false };
      }
      return { delivered: true, demo: false };
    } catch {
      this.logger.warn('Email delivery failed: network error');
      return { delivered: false, demo: false };
    }
  }
}
