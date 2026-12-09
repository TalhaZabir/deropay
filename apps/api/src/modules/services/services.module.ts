import { Module } from '@nestjs/common';
import { ExternalAdaptersService } from '../adapters/external-adapters.service';
import { ServicesController } from './services.controller';

@Module({
  controllers: [ServicesController],
  providers: [ExternalAdaptersService],
})
export class ServicesModule {}
