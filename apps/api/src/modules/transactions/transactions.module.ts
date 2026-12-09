import { Global, Module } from '@nestjs/common';
import { TransactionEngineService } from './transaction-engine.service';
import { TransactionsController } from './transactions.controller';

@Global()
@Module({
  controllers: [TransactionsController],
  providers: [TransactionEngineService],
  exports: [TransactionEngineService],
})
export class TransactionsModule {}
