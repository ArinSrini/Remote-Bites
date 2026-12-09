import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { localMediaRoot } from './modules/media/storage.js';
import { AppModule } from './app.module.js';
import { loadConfig } from './config.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const log = new Logger('Boot');
  const module = AppModule.forRole(config.RB_ROLE);

  if (config.RB_ROLE === 'worker') {
    const ctx = await NestFactory.createApplicationContext(module);
    ctx.enableShutdownHooks();
    log.log('Worker process running');
    return;
  }

  const app = await NestFactory.create<NestExpressApplication>(module, { rawBody: true, logger: ['log', 'warn', 'error'] });
  app.enableCors({ origin: true, credentials: true });
  if (config.MEDIA_DRIVER === 'local') {
    // Keys are never reused, so photos can be cached forever.
    app.useStaticAssets(localMediaRoot(config), { prefix: '/media/', immutable: true, maxAge: '365d', index: false });
  }
  app.enableShutdownHooks();
  const port = config.RB_ROLE === 'realtime' ? config.REALTIME_PORT : config.PORT;
  await app.listen(port, '0.0.0.0');
  log.log(`Remote Bites ${config.RB_ROLE} listening on http://localhost:${port}`);
}

void bootstrap();
