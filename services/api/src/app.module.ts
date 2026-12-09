import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Config } from './config.js';
import { InfraModule } from './infra/infra.module.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { AuthService } from './modules/auth/auth.service.js';
import { TokenService } from './modules/auth/tokens.js';
import { CartController } from './modules/cart/cart.controller.js';
import { CartService } from './modules/cart/cart.service.js';
import { CatalogController } from './modules/catalog/catalog.controller.js';
import { CatalogService } from './modules/catalog/catalog.service.js';
import { EtaService } from './modules/eta/eta.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { InventoryService } from './modules/inventory/inventory.service.js';
import { MerchantController } from './modules/merchant/merchant.controller.js';
import { OrdersController } from './modules/orders/orders.controller.js';
import { OrdersService } from './modules/orders/orders.service.js';
import { PaymentsController } from './modules/payments/payments.controller.js';
import { PaymentsService } from './modules/payments/payments.service.js';
import { PrintsController } from './modules/prints/prints.controller.js';
import { RealtimeGateway } from './modules/realtime/realtime.gateway.js';
import { WorkersService } from './modules/workers/workers.service.js';

/** Domain services shared by every process role. */
@Module({
  providers: [TokenService, InventoryService, EtaService, PaymentsService, OrdersService, CatalogService, CartService, AuthService],
  exports: [TokenService, InventoryService, EtaService, PaymentsService, OrdersService, CatalogService, CartService, AuthService],
})
export class CoreModule {}

/**
 * One codebase, three deployable processes:
 *   api       REST, auth and the business modules
 *   realtime  the WebSocket gateway, scaled on its own
 *   worker    hold reaper, outbox relay, order sweeper
 * `all` runs the three together for local development.
 */
@Module({})
export class AppModule {
  static forRole(role: Config['RB_ROLE']): DynamicModule {
    const api = role === 'all' || role === 'api';
    const realtime = role === 'all' || role === 'realtime';
    const worker = role === 'all' || role === 'worker';

    const providers: Provider[] = [];
    if (api) providers.push({ provide: APP_GUARD, useClass: AuthGuard });
    if (realtime) providers.push(RealtimeGateway);
    if (worker) providers.push(WorkersService);

    return {
      module: AppModule,
      imports: [InfraModule, CoreModule],
      controllers: api
        ? [HealthController, AuthController, CatalogController, CartController, OrdersController, PaymentsController, MerchantController, PrintsController]
        : realtime
          ? [HealthController]
          : [],
      providers,
    };
  }
}
