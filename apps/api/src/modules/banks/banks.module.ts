import { Module } from '@nestjs/common';
import { ExternalAdaptersService } from '../adapters/external-adapters.service';
import { BanksController } from './banks.controller';

@Module({
  controllers: [BanksController],
  providers: [ExternalAdaptersService],
  exports: [ExternalAdaptersService],
})
export class BanksModule {}
