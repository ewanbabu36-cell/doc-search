import { desc } from '@docsearch/database';
import {
  getDatabase,
  infrastructureClusters,
  infrastructureDatabases,
  disasterRecoveryPlans
} from '@docsearch/database';
import { createLogger } from '@docsearch/shared-core';

const logger = createLogger('infrastructure-repository');

export class InfrastructureRepository {
  async getClusters(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('InfrastructureRepository.getClusters called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(infrastructureClusters).orderBy(desc(infrastructureClusters.createdAt));
    } catch (err) {
      logger.error('Failed to query infrastructure_clusters', err);
      throw err;
    }
  }

  async getDatabases(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('InfrastructureRepository.getDatabases called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(infrastructureDatabases).orderBy(desc(infrastructureDatabases.createdAt));
    } catch (err) {
      logger.error('Failed to query infrastructure_databases', err);
      throw err;
    }
  }

  async getDRPlans(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('InfrastructureRepository.getDRPlans called without active DB connection.');
      return [];
    }
    try {
      return await dbClient.select().from(disasterRecoveryPlans);
    } catch (err) {
      logger.error('Failed to query disaster_recovery_plans', err);
      throw err;
    }
  }
}

export const infrastructureRepository = new InfrastructureRepository();

