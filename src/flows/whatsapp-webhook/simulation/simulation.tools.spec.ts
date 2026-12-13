import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WhatsAppConfig } from '../../../domain/whatsapp/whatsapp-config.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import type { SimulationService } from './simulation.service.js';
import { SimulationTools } from './simulation.tools.js';

type Handler = (args: object) => Promise<{
  isError?: boolean;
  content: { text: string }[];
}>;

const owner: AuthUser = { id: 's1', role: 'owner', name: 'R', email: 'r@x' };
const artist: AuthUser = { ...owner, role: 'staff' };

function setup(enabled: boolean) {
  const send = vi.fn(async () => ({ replies: [], timedOut: false }));
  const simulation = { send } as unknown as SimulationService;
  const registry = new McpToolRegistry();
  const tools = new SimulationTools(
    simulation,
    { simulationEnabled: () => enabled } as WhatsAppConfig,
    registry,
  );
  tools.onModuleInit();
  const registered = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _meta: unknown, handler: Handler) =>
      registered.set(name, handler),
  } as unknown as McpServer;
  return { registry, tools, server, registered, send };
}

describe('SimulationTools', () => {
  it('joins the MCP server only where the simulation is on', () => {
    expect(setup(false).registry.all()).toHaveLength(0);
    expect(setup(true).registry.all()).toHaveLength(1);
  });

  it('offers its tools to owners and admins only', () => {
    const forOwner = setup(true);
    forOwner.tools.register(forOwner.server, owner);
    expect([...forOwner.registered.keys()]).toEqual([
      'simulate_customer_message',
      'get_simulated_conversation',
      'simulate_staff_confirm_booking',
    ]);
    const forArtist = setup(true);
    forArtist.tools.register(forArtist.server, artist);
    expect(forArtist.registered.size).toBe(0);
  });

  it('refuses a message with neither text nor a photo, and passes the rest to the simulation', async () => {
    const { tools, server, registered, send } = setup(true);
    tools.register(server, owner);
    const simulate = registered.get('simulate_customer_message')!;

    const empty = await simulate({
      phone: '+999123456',
      text: '  ',
      image: false,
      waitSeconds: 5,
    });
    expect(empty.isError).toBe(true);
    expect(send).not.toHaveBeenCalled();

    const message = {
      phone: '+999123456',
      text: 'היי',
      image: false,
      waitSeconds: 5,
    };
    await simulate(message);
    expect(send).toHaveBeenCalledWith(message);
  });
});
