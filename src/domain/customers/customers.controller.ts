import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  BlacklistCustomerDto,
  CreateCustomerDto,
  CustomerDto,
  CustomerListDto,
  CustomersQueryDto,
  UpdateCustomerDto,
} from './customers.dto.js';
import { CustomersService } from './customers.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiProblems(400)
  @ApiOperation({
    summary:
      'Customers the signed-in member may see (admins: all; artists: their own conversations and appointments)',
  })
  @ZodResponse({ status: 200, type: CustomerListDto })
  list(
    @Query() query: CustomersQueryDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerListDto> {
    return this.customers.list(query, actor);
  }

  @Get(':id')
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: CustomerDto })
  get(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerDto> {
    return this.customers.get(id, actor);
  }

  @Post()
  @ApiProblems(400, 409)
  @ZodResponse({ status: 201, type: CustomerDto })
  create(@Body() dto: CreateCustomerDto): Promise<CustomerDto> {
    return this.customers.create(dto);
  }

  @Patch(':id')
  @ApiProblems(400, 404, 409)
  @ZodResponse({
    status: 200,
    type: CustomerDto,
    description: 'Only the fields sent are changed; empty text clears a field',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerDto> {
    return this.customers.update(id, dto, actor);
  }

  @Put(':id/blacklist')
  @ApiProblems(400, 404)
  @ApiOperation({
    summary: "Put the customer on the studio's blacklist, or change why they are on it (BC-102)",
    description:
      'A warning for staff: the customer is still answered and booked, and the mark shows wherever they do. Blocking a customer (`/conversations/{id}/block`) is the action that stops answering them.',
  })
  @ZodResponse({ status: 200, type: CustomerDto })
  blacklist(
    @Param('id') id: string,
    @Body() dto: BlacklistCustomerDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerDto> {
    return this.customers.blacklist(id, dto, actor);
  }

  @Delete(':id/blacklist')
  @ApiProblems(404)
  @ApiOperation({ summary: 'Take the customer off the blacklist (BC-102)' })
  @ZodResponse({ status: 200, type: CustomerDto })
  unblacklist(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerDto> {
    return this.customers.unblacklist(id, actor);
  }
}
