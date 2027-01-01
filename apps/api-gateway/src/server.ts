import { buildApp } from './app.js';
import { env } from './config/env.js';
import { createLogger } from '@docsearch/shared-core';
import { closeDatabase, ensureDatabaseReady, getDatabaseStatus } from '@docsearch/database';
import { initObservability, shutdownObservability, captureSafeException } from './observability/telemetry.js';

const logger = createLogger('api-gateway-server');

async function start(): Promise<void> {
  try {
    initObservability();
    logger.info('Initializing live PostgreSQL database engine...');
    await ensureDatabaseReady();
    const dbStatus = getDatabaseStatus();
    logger.info(`Live PostgreSQL database engine ready in mode: ${dbStatus.mode}`);

    try {
      const { partnerSyncService } = await import('./services/company/PartnerSyncService.js');
      const syncResult = await partnerSyncService.syncApprovedPartnersToDatabase(true);
      logger.info(`[AUTO-HYDRATION] Hydrated ${syncResult.syncedCount} approved partner(s) into database tables.`);
    } catch (syncErr) {
      logger.warn('[AUTO-HYDRATION] Initial partner sync notice: ' + String(syncErr));
    }

    const app = await buildApp();

    await app.listen({ port: env.PORT, host: env.HOST });
    logger.info(`Doc Search API Gateway running at http://${env.HOST}:${env.PORT}`);

    // Start Autonomous Scheduled Clinical Sweepers Daemon (Crossmatch expiry & Bed SLA escalation)
    const { clinicalSweeperService } = await import('./services/partner/ClinicalSweeperService.js');
    clinicalSweeperService.start(parseInt(process.env['CLINICAL_SWEEPER_INTERVAL_MS'] || '60000', 10));

    // Graceful Shutdown with forced deadline guard so hung sockets cannot stall container termination
    let isShuttingDown = false;
    const shutdownDeadlineMs = parseInt(process.env['SHUTDOWN_TIMEOUT_MS'] || '10000', 10);
    const signals = ['SIGINT', 'SIGTERM'];
    for (const signal of signals) {
      process.on(signal, async () => {
        if (isShuttingDown) return;
        isShuttingDown = true;
        logger.info(`Received ${signal}, initiating graceful shutdown (deadline ${shutdownDeadlineMs}ms)...`);

        const forceExitTimer = setTimeout(() => {
          logger.error(`Graceful shutdown exceeded ${shutdownDeadlineMs}ms deadline; forcing exit.`);
          process.exit(1);
        }, shutdownDeadlineMs);
        forceExitTimer.unref();

        try {
          clinicalSweeperService.stop();
          await app.close();
          await closeDatabase();
          await shutdownObservability();
          clearTimeout(forceExitTimer);
          process.exit(0);
        } catch (shutdownErr) {
          captureSafeException(shutdownErr, { phase: 'graceful_shutdown' });
          logger.error('Error during graceful shutdown', shutdownErr);
          clearTimeout(forceExitTimer);
          process.exit(1);
        }
      });
    }
  } catch (err) {
    logger.error('Failed to start API Gateway', err);
    process.exit(1);
  }
}

start();
