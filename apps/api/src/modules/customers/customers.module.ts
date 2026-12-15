import { Module } from '@nestjs/common';
import { CustomersAdminController, CustomersMeController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersMeController, CustomersAdminController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
