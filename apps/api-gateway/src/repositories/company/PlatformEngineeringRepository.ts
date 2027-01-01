import { createLogger } from '@docsearch/shared-core';
const logger = createLogger('platformengineeringrepository');
import { desc } from '@docsearch/database';
import {
  getDatabase,
  platformProjects,
  platformEnvironments,
  platformDeployments
} from '@docsearch/database';

export class PlatformEngineeringRepository {
  async getProjects(dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(platformProjects).orderBy(desc(platformProjects.createdAt));
      } catch (_err) { logger.warn('Suppressed error in platformengineeringrepository', { error: String(_err) }); }
    }
    return [];
  }

  async getEnvironments(dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(platformEnvironments).orderBy(desc(platformEnvironments.createdAt));
      } catch (_err) { logger.warn('Suppressed error in platformengineeringrepository', { error: String(_err) }); }
    }
    return [];
  }

  async getDeployments(dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(platformDeployments);
      } catch (_err) { logger.warn('Suppressed error in platformengineeringrepository', { error: String(_err) }); }
    }
    return [];
  }
}

export const platformEngineeringRepository = new PlatformEngineeringRepository();

