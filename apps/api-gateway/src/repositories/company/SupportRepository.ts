import { createLogger } from '@docsearch/shared-core';
const logger = createLogger('supportrepository');
import { eq, desc } from '@docsearch/database';
import {
  getDatabase,
  supportTickets,
  partnerHealthProfiles
} from '@docsearch/database';

export class SupportRepository {
  async getTickets(_status?: string, _priority?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(supportTickets).orderBy(desc(supportTickets.createdAt));
      } catch (_err) { logger.warn('Suppressed error in supportrepository', { error: String(_err) }); }
    }
    return [];
  }

  async getTicketById(ticketId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const [tkt] = await dbClient.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
        if (tkt) return tkt;
      } catch (_err) { logger.warn('Suppressed error in supportrepository', { error: String(_err) }); }
    }
    return null;
  }

  async getPartnerHealth(_partnerId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(partnerHealthProfiles);
      } catch (_err) { logger.warn('Suppressed error in supportrepository', { error: String(_err) }); }
    }
    return [];
  }
}

export const supportRepository = new SupportRepository();

