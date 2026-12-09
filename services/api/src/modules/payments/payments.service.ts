import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import Razorpay from 'razorpay';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db, type Queryable } from '../../infra/db.js';

export type ProviderName = 'mock' | 'razorpay';

export interface PaymentIntent {
  provider: ProviderName;
  providerOrderId: string;
  checkoutUrl: string;
  amountPaise: number;
  keyId: string | null;
}

const hmacHex = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex');

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

/**
 * Payment gateway boundary. Razorpay (test mode) when keys are set, otherwise a
 * built-in mock gateway that goes through the exact same signed-webhook path,
 * so the whole order flow can be run with no account at all.
 */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');
  private readonly razorpay: Razorpay | null;
  readonly provider: ProviderName;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DB) private readonly db: Db,
  ) {
    const live = Boolean(config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET);
    this.provider = live ? 'razorpay' : 'mock';
    this.razorpay = live ? new Razorpay({ key_id: config.RAZORPAY_KEY_ID, key_secret: config.RAZORPAY_KEY_SECRET }) : null;
  }

  /** Short-lived token letting the checkout page (opened in a web view) act for one order. */
  pageToken(orderId: string): string {
    const exp = Math.floor(Date.now() / 1000) + this.config.PAYMENT_WINDOW_SECONDS + 120;
    return `${exp}.${hmacHex(this.config.JWT_SECRET, `pay:${orderId}:${exp}`)}`;
  }

  verifyPageToken(orderId: string, token: string | undefined): boolean {
    const [expStr, sig] = (token ?? '').split('.');
    const exp = Number(expStr);
    if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    return safeEqualHex(sig, hmacHex(this.config.JWT_SECRET, `pay:${orderId}:${exp}`));
  }

  async createIntent(q: Queryable, orderId: string, receipt: string, amountPaise: number): Promise<PaymentIntent> {
    let providerOrderId: string;
    if (this.razorpay) {
      const order = await this.razorpay.orders.create({ amount: amountPaise, currency: 'INR', receipt, notes: { orderId } });
      providerOrderId = order.id;
    } else {
      providerOrderId = `mock_order_${randomBytes(8).toString('hex')}`;
    }
    await q.query(
      `insert into payments (order_id, provider, provider_order_id, amount_paise) values ($1, $2, $3, $4)`,
      [orderId, this.provider, providerOrderId, amountPaise],
    );
    return {
      provider: this.provider,
      providerOrderId,
      amountPaise,
      keyId: this.razorpay ? this.config.RAZORPAY_KEY_ID : null,
      checkoutUrl: `${this.config.PUBLIC_URL}/payments/checkout/${orderId}?t=${this.pageToken(orderId)}`,
    };
  }

  /** Razorpay Checkout handler signature: HMAC(order_id|payment_id, key_secret). */
  verifyCheckoutSignature(providerOrderId: string, paymentId: string, signature: string): boolean {
    if (!this.config.RAZORPAY_KEY_SECRET) return false;
    return safeEqualHex(signature, hmacHex(this.config.RAZORPAY_KEY_SECRET, `${providerOrderId}|${paymentId}`));
  }

  /** Webhook body signature, over the raw bytes. */
  verifyWebhook(provider: ProviderName, rawBody: Buffer, signature: string): boolean {
    const secret = provider === 'razorpay' ? this.config.RAZORPAY_WEBHOOK_SECRET : this.config.MOCK_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    return safeEqualHex(signature, hmacHex(secret, rawBody));
  }

  /** What the mock gateway would send as its webhook, signed exactly like a real one. */
  mockWebhook(providerOrderId: string, amountPaise: number): { body: Buffer; signature: string } {
    const body = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: `mock_pay_${randomBytes(8).toString('hex')}`,
              order_id: providerOrderId,
              amount: amountPaise,
              method: 'upi',
              status: 'captured',
            },
          },
        },
      }),
    );
    return { body, signature: hmacHex(this.config.MOCK_WEBHOOK_SECRET, body) };
  }

  async refund(paymentId: string | null, provider: string, amountPaise: number): Promise<void> {
    if (!paymentId) return;
    if (provider === 'razorpay' && this.razorpay) {
      try {
        await this.razorpay.payments.refund(paymentId, { amount: amountPaise, speed: 'optimum' });
      } catch (err) {
        // The order is already marked; a failed refund call is retried by ops tooling, never silently dropped.
        this.log.error(`Refund failed for ${paymentId}: ${(err as Error).message}`);
        throw err;
      }
    }
    this.log.log(`Refunded ${amountPaise} paise on ${provider} payment ${paymentId}`);
  }
}
