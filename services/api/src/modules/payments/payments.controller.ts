import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { AuthedRequest } from '../../common/http.js';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { Public } from '../auth/auth.guard.js';
import { OrdersService } from '../orders/orders.service.js';
import { checkoutPage } from './checkout-page.js';
import { PaymentsService } from './payments.service.js';

interface WebhookBody {
  event?: string;
  payload?: { payment?: { entity?: { id: string; order_id: string; amount: number } } };
}

@Public()
@Controller('payments')
export class PaymentsController {
  private readonly log = new Logger('PaymentsHttp');

  constructor(
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private async pending(orderId: string, token: string | undefined) {
    if (!this.payments.verifyPageToken(orderId, token)) throw new ForbiddenException({ error: 'bad_token', message: 'This payment link expired.' });
    const row = await this.db.one<{
      code: string; total_paise: number; status: string; outlet_name: string; email: string; name: string;
      provider: 'mock' | 'razorpay'; provider_order_id: string;
    }>(
      `select o.code, o.total_paise, o.status, ou.name as outlet_name, u.email, u.name, p.provider, p.provider_order_id
         from orders o join outlets ou on ou.id = o.outlet_id join users u on u.id = o.user_id
         join payments p on p.order_id = o.id
        where o.id = $1 order by p.created_at desc limit 1`,
      [orderId],
    );
    if (!row) throw new NotFoundException();
    return row;
  }

  @Get('checkout/:orderId')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  async page(@Param('orderId', ParseUUIDPipe) orderId: string, @Query('t') t: string) {
    const p = await this.pending(orderId, t);
    return checkoutPage({
      orderId,
      code: p.code,
      outletName: p.outlet_name,
      amountPaise: p.total_paise,
      token: t,
      provider: p.provider,
      keyId: p.provider === 'razorpay' ? this.config.RAZORPAY_KEY_ID || null : null,
      providerOrderId: p.provider_order_id,
      email: p.email,
      name: p.name,
    });
  }

  /** Mock gateway "pay" button: builds a signed webhook and feeds it through the real handler. */
  @Post('mock/:orderId/capture')
  @HttpCode(200)
  async mockCapture(@Param('orderId', ParseUUIDPipe) orderId: string, @Query('t') t: string) {
    const p = await this.pending(orderId, t);
    if (p.provider !== 'mock') throw new BadRequestException();
    const hook = this.payments.mockWebhook(p.provider_order_id, p.total_paise);
    return this.handleWebhook('mock', hook.body, hook.signature);
  }

  /** Razorpay Checkout success handler, verified with the checkout signature. */
  @Post('razorpay/verify')
  @HttpCode(200)
  async razorpayVerify(
    @Query('t') t: string,
    @Body() b: { razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string },
  ) {
    if (!b.razorpay_order_id || !b.razorpay_payment_id || !b.razorpay_signature) throw new BadRequestException();
    const pay = await this.db.one<{ order_id: string; amount_paise: number }>(
      'select order_id, amount_paise from payments where provider_order_id = $1',
      [b.razorpay_order_id],
    );
    if (!pay || !this.payments.verifyPageToken(pay.order_id, t)) throw new ForbiddenException();
    if (!this.payments.verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) {
      throw new ForbiddenException({ error: 'bad_signature', message: 'Payment could not be verified.' });
    }
    const order = await this.orders.onPaymentCaptured(b.razorpay_order_id, b.razorpay_payment_id, pay.amount_paise, b);
    return { ok: true, status: order?.status };
  }

  /** Server-to-server webhook from Razorpay. The source of truth even if the app is closed mid-payment. */
  @Post('webhooks/razorpay')
  @HttpCode(200)
  async razorpayWebhook(@Req() req: AuthedRequest, @Headers('x-razorpay-signature') sig: string) {
    if (!req.rawBody) throw new BadRequestException();
    return this.handleWebhook('razorpay', req.rawBody, sig);
  }

  private async handleWebhook(provider: 'mock' | 'razorpay', raw: Buffer, signature: string) {
    if (!this.payments.verifyWebhook(provider, raw, signature)) {
      this.log.warn(`Rejected ${provider} webhook with a bad signature`);
      throw new ForbiddenException({ error: 'bad_signature' });
    }
    const body = JSON.parse(raw.toString('utf8')) as WebhookBody;
    const entity = body.payload?.payment?.entity;
    if (body.event !== 'payment.captured' || !entity) return { ok: true, ignored: body.event };
    const order = await this.orders.onPaymentCaptured(entity.order_id, entity.id, entity.amount, body);
    return { ok: true, status: order?.status };
  }
}
