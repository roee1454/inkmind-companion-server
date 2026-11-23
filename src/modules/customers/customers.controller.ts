import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  CreateCustomerDto,
  CustomerDto,
  CustomerListDto,
  CustomersQueryDto,
  UpdateCustomerDto,
} from './customers.dto.js';
import { CustomerOverviewDto } from './customer-overview.dto.js';
import { CustomerOverviewService } from './customer-overview.service.js';
import { CustomersService } from './customers.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly overviews: CustomerOverviewService,
  ) {}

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

  @Get(':id/overview')
  @ApiOperation({
    summary: "The customer card: the customer's projects and money",
  })
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: CustomerOverviewDto })
  overview(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerOverviewDto> {
    return this.overviews.overview(id, actor);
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
}
