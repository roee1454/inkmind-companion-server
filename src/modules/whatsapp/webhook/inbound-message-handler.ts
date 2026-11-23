export interface InboundMessageParams {
  conversationId: string;
  customerId: string;
  wamid: string;
}

export const INBOUND_MESSAGE_HANDLER = Symbol('INBOUND_MESSAGE_HANDLER');

export interface InboundMessageHandler {
  handleInbound(params: InboundMessageParams): Promise<void>;
}
