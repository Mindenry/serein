import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fromMinor, type PaymentMethod, type PaymentPurpose } from '@serein/shared';

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface PaymentIntentInput {
  paymentId: string;
  paymentNumber: string;
  reference: string;
  amountMinor: number;
  method: PaymentMethod;
  purpose: PaymentPurpose;
  description: string;
}

export interface PaymentIntent {
  provider: string;
  sandbox: true;
  qrPayload: string | null;
  instructions: string;
}

/**
 * Payment provider abstraction. Only the clearly-labelled sandbox provider is
 * implemented. A real PSP adapter (Stripe, Omise, 2C2P, …) can implement this
 * interface and be selected via config without touching order/booking logic.
 */
export interface PaymentProvider {
  readonly name: string;
  readonly sandbox: boolean;
  createIntent(input: PaymentIntentInput): Promise<PaymentIntent>;
}

@Injectable()
export class SandboxPaymentProvider implements PaymentProvider {
  readonly name = 'sandbox';
  readonly sandbox = true;

  constructor(private readonly config: ConfigService) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntent> {
    const merchant = this.config.get<string>('SANDBOX_PROMPTPAY_ID') ?? '0000000000000';
    let qrPayload: string | null = null;
    let instructions = 'DEMO / SANDBOX: no real money moves. Submit a sample slip and staff will approve or reject it.';
    if (input.method === 'PROMPTPAY_QR') {
      // Deliberately NOT a real EMVCo PromptPay payload — it is prefixed as sandbox data.
      qrPayload = `SEREIN-SANDBOX-PROMPTPAY|ref=${input.reference}|amount=${fromMinor(input.amountMinor)}|merchant=${merchant}|purpose=${input.purpose}`;
      instructions = 'DEMO / SANDBOX PromptPay QR. It cannot be paid by a banking app. Upload any sample slip image and a staff member will review it.';
    } else if (input.method === 'BANK_TRANSFER') {
      instructions = 'DEMO / SANDBOX bank transfer. Do not send real money. Upload a sample slip image and enter a unique demo transfer reference.';
    } else {
      instructions = 'DEMO / SANDBOX card. No card is charged. Submit the payment for staff review.';
    }
    return { provider: this.name, sandbox: true, qrPayload, instructions };
  }
}
