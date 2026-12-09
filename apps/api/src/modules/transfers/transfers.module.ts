import { Module } from '@nestjs/common';
import { StatementsController, TransfersController } from './transfers.controller';

@Module({
  controllers: [TransfersController, StatementsController],
})
export class TransfersModule {}
