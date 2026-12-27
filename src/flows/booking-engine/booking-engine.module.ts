import { HealthFormListener } from './inbound/form-listener.service.js';
import { SlotTakenListener } from './staff/slot-taken.service.js';
import { StaffAppMovesListener } from './staff/app-moves.service.js';
import { LateArrivals } from './arrival/late.service.js';
import { ProjectEstimateController } from './estimate/estimate.controller.js';
import { ProjectEstimate } from './estimate/estimate.service.js';
import { ProjectEstimateTools } from './estimate/estimate.tools.js';
import { ProjectQuote } from './estimate/quote.service.js';
import { NewTimeOffers } from './arrival/new-time.service.js';
import { WaitlistTurns } from './waitlist/turns.service.js';
import { WaitlistOffers } from './waitlist/offers.service.js';
import { WaitlistRemovalController } from './waitlist/removal.controller.js';
import { WaitlistRemoval } from './waitlist/removal.service.js';
import { WaitlistRemovalTools } from './waitlist/removal.tools.js';
import { Module } from '@nestjs/common';
import { SimulationTokenGuard } from '../../platform/common/auth/simulation-token.guard.js';
import { StaffSimulationController } from './simulation/staff-simulation.controller.js';
import { StaffSimulation } from './simulation/staff-simulation.service.js';
import { StaffSimulationTools } from './simulation/staff-simulation.tools.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BookingRequestsModule } from '../../domain/booking-requests/booking-requests.module.js';
import { CostsModule } from '../../domain/costs/costs.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { AnthropicModule } from '../../integrations/anthropic/anthropic.module.js';
import { BookingEngineService } from './booking-engine.service.js';
import { EngineTurnTrigger } from './inbound/engine-trigger.service.js';
import { EngineTurnRunner } from './inbound/runner.service.js';
import { InterpreterService } from './interpret/interpreter.service.js';
import { CustomerTeller } from './reply/teller.service.js';
import { CustomerFacts } from './reply/facts/customer-facts.service.js';
import { ResponderService } from './reply/responder.service.js';
import { ArtistCards } from './reply/rich/artist-cards.service.js';
import { RichSender } from './reply/rich/rich-sender.service.js';
import { SlotService } from './slots/slot.service.js';
import { BotCardsController } from './staff/cards.controller.js';
import { BotCardsService } from './staff/cards.service.js';
import { CardFiles } from './staff/card-files.service.js';
import { DecisionCardTools } from './staff/cards.tools.js';
import { SlotTools } from './slots/slots.tools.js';
import { StaffNotifier } from './staff/notifier.service.js';
import { TurnReads } from './turn/reads.service.js';
import { CatchUpService } from './interpret/catch-up.service.js';
import { TurnReader } from './interpret/reader.service.js';
import { DateCheckService } from './interpret/date-check.service.js';
import { EngineTranscriber } from './inbound/transcriber.service.js';
import { EngineEscalations } from './inbound/escalation.service.js';
import { StaffHoldAck } from './inbound/hold-ack.service.js';
import { TurnService } from './turn/turn.service.js';
import { SlotPick } from './turn/slot-pick.service.js';
import { AvailabilityProbe } from './slots/probe.service.js';
import { ParticipantRequests } from './turn/participants.service.js';
import { BookedChange } from './turn/booked/change.service.js';
import { NextSession } from './turn/booked/next-session.service.js';
import { TurnFiles } from './turn/turn-files.service.js';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { TimerScheduler } from './timers/scheduler.service.js';
import { BookingTimerQueue } from './timers/timer.queue.js';
import { BookingTimerWorker } from './timers/timer.worker.js';

/** The customer bot: the booking engine of docs/bot-spec (the only bot since BC-055). */
@Module({
  controllers: [BotCardsController, StaffSimulationController, WaitlistRemovalController, ProjectEstimateController],
  imports: [
    AnthropicModule,
    AppointmentsModule,
    BookingRequestsModule,
    ClosuresModule,
    ConversationsModule,
    CostsModule,
    CustomersModule,
    NotificationsModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    StaffModule,
    WaitlistModule,
    WhatsAppModule,
  ],
  providers: [HealthFormListener, SlotTakenListener, StaffAppMovesListener, NewTimeOffers, LateArrivals, BookingEngineService, InterpreterService, CatchUpService, TurnReader, DateCheckService, SlotService, TurnService, TurnReads, SlotPick, AvailabilityProbe, TurnFiles, ParticipantRequests, NextSession, BookedChange, ProjectQuote, ProjectEstimate, ProjectEstimateTools, CustomerFacts, ArtistCards, RichSender, ResponderService, CustomerTeller, WaitlistOffers, WaitlistTurns, WaitlistRemoval, WaitlistRemovalTools, EngineTurnRunner, EngineTurnTrigger, EngineTranscriber, EngineEscalations, StaffHoldAck, BotCardsService, CardFiles, DecisionCardTools, SlotTools, StaffNotifier, TimerScheduler, BookingTimerQueue, BookingTimerWorker, StaffSimulation, StaffSimulationTools, SimulationTokenGuard],
  exports: [BookingEngineService, InterpreterService, SlotService, TurnService, ResponderService, EngineTurnRunner],
})
export class BookingEngineModule {}
