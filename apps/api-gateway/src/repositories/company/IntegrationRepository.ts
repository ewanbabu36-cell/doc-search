import { desc } from '@docsearch/database';
import {
  getDatabase,
  integrationProviders,
  integrationEndpoints,
  webhookEndpoints
} from '@docsearch/database';
import { createLogger } from '@docsearch/shared-core';

const logger = createLogger('integration-repository');

export class IntegrationRepository {
  async getProviders(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('IntegrationRepository.getProviders called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(integrationProviders).orderBy(desc(integrationProviders.createdAt));
    } catch (err) {
      logger.error('Failed to query integration_providers', err);
      throw err;
    }
  }

  async getEndpoints(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('IntegrationRepository.getEndpoints called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(integrationEndpoints).orderBy(desc(integrationEndpoints.createdAt));
    } catch (err) {
      logger.error('Failed to query integration_endpoints', err);
      throw err;
    }
  }

  async getWebhooks(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('IntegrationRepository.getWebhooks called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(webhookEndpoints).orderBy(desc(webhookEndpoints.createdAt));
    } catch (err) {
      logger.error('Failed to query webhook_endpoints', err);
      throw err;
    }
  }
}

export const integrationRepository = new IntegrationRepository();

