import { describe, expect, it } from 'vitest';
import { collectConstants, parseControllers, renderRoutesModule } from './routes-parse.mjs';

const CONSTANTS = `
export const PERMISSIONS = {
  ORDER_CREATE: 'order:create',
  ORDER_READ: 'order:read',
} as const;
export const HANDOVER_FORCE = 'staff:handover_force';
export const REPORT_PERMS = [PERMISSIONS.ORDER_READ, 'reports:view'];
`;

const CONTROLLER = `
@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrdersController {
  // Create an order
  @Post()
  @RequirePermissions(PERMISSIONS.ORDER_CREATE)
  async create(@Body() dto: CreateDto) {
    return this.orders.create(dto);
  }

  @Get(':id')
  @RequirePermissions(
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.ORDER_CREATE,
  )
  async one(@Param('id') id: string) {
    return this.orders.one(id);
  }

  @Post([':id/force', ':id/force-move'])
  @RequirePermissions(HANDOVER_FORCE)
  force() {}

  @Get('reports/summary')
  @RequirePermissions(...REPORT_PERMS)
  summary() {}

  @Public()
  @Get('public/ping')
  ping() {}

  @Get('mine')
  mine() {}

  @Get('at-godown')
  async atGodown(
    @CompanyId() company: string,
    @Godowns('shared') godowns: string[] | undefined,
  ) {}

  /** Not @Godowns(): the whole company's */
  @Get('everywhere')
  everywhere(@CompanyId() company: string) {}

  @Post('one-line')
  oneLine(@Godowns() godowns: string[] | undefined) {}
}
`;

describe('parseControllers', () => {
  const consts = collectConstants([CONSTANTS]);
  const routes = parseControllers(CONTROLLER, consts, 'orders.controller.ts');
  const byKey = Object.fromEntries(routes.map((r) => [r.key, r]));

  it('reads the prefix, the path and the permissions, multi-line decorators included', () => {
    expect(byKey['POST /orders'].anyOf).toEqual(['order:create']);
    expect(byKey['GET /orders/:id'].anyOf).toEqual(['order:read', 'order:create']);
  });
  it('resolves scalar constants, spreads of constant arrays and array paths', () => {
    expect(byKey['POST /orders/:id/force'].anyOf).toEqual(['staff:handover_force']);
    expect(byKey['POST /orders/:id/force-move'].anyOf).toEqual(['staff:handover_force']);
    expect(byKey['GET /orders/reports/summary'].anyOf).toEqual(['order:read', 'reports:view']);
  });
  it('marks public routes, and routes with no permission as open to anyone signed in', () => {
    expect(byKey['GET /orders/public/ping']).toMatchObject({ public: true, anyOf: [] });
    expect(byKey['GET /orders/mine']).toMatchObject({ public: false, anyOf: [] });
  });
  it('marks the routes that take a godown', () => {
    expect(routes.filter((r) => r.godown).map((r) => r.key)).toEqual(['GET /orders/at-godown', 'POST /orders/one-line']);
  });
  it('refuses a permission it cannot resolve', () => {
    const bad = CONTROLLER.replace('PERMISSIONS.ORDER_CREATE)', 'PERMISSIONS.NO_SUCH)');
    expect(() => parseControllers(bad, consts, 'x.ts')).toThrow(/cannot resolve/);
  });
});

describe('renderRoutesModule', () => {
  it('refuses a code that is not in the catalogue, and a route two services claim', () => {
    const route = { key: 'POST /orders', anyOf: ['order:create'], public: false };
    expect(() => renderRoutesModule([['a-service', [route]]], new Set())).toThrow(/not in the catalogue/);
    expect(() => renderRoutesModule([['a-service', [route]], ['b-service', [route]]], new Set(['order:create']))).toThrow(/both/);
  });
});
