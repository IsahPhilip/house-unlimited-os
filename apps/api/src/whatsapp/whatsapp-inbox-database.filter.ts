import { Catch } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Response } from 'express';

@Catch(DrizzleQueryError)
export class WhatsAppInboxDatabaseFilter implements ExceptionFilter {
  catch(_error: DrizzleQueryError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(500).json({
      statusCode: 500,
      message: 'Unable to complete the WhatsApp inbox request',
    });
  }
}
