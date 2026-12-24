import { createDatabase } from '@house-unlimited/database';
import { config } from 'dotenv';

import { WhatsAppConversationService } from './whatsapp-conversation.service.js';

async function run() {
  if (!process.env.DATABASE_URL_DIRECT)
    config({ path: '../../.env', quiet: true });
  const connectionString = process.env.DATABASE_URL_DIRECT;
  if (!connectionString) {
    console.error(
      'Set DATABASE_URL_DIRECT for the intended database before running the backfill.',
    );
    process.exitCode = 1;
    return;
  }

  const { db, pool } = createDatabase(connectionString);
  try {
    const summary = await new WhatsAppConversationService().backfill(db);
    console.log(JSON.stringify(summary));
  } finally {
    await pool.end();
  }
}

void run().catch(() => {
  console.error(
    'WhatsApp conversation backfill failed. Verify the database connection and apply the conversation migration before retrying.',
  );
  process.exitCode = 1;
});
