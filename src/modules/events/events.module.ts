import { Module, type OnModuleInit } from '@nestjs/common'
import { Clock } from '../../shared/application/clock.js'
import { UnitOfWork } from '../../shared/application/unit-of-work.js'
import { InProcessEventPublisher } from '../../shared/infrastructure/in-process-event-publisher.js'
import { GroupLookup, type GroupMemberRemoved, GroupsQueriesModule } from '../groups/index.js'
import { IdentityQueriesModule, UserLookup } from '../identity/index.js'
import { EventItemWriteDeps } from './application/event-item-write-deps.js'
import { OnGroupMemberRemovedHandler } from './application/handlers/on-group-member-removed.handler.js'
import { ParticipantWriteDeps } from './application/participant-list-change.js'
import { EventScheduleReader } from './application/ports/event-schedule-reader.js'
import { GroupDirectory } from './application/ports/group-directory.js'
import { UserDirectory } from './application/ports/user-directory.js'
import { AddParticipantUseCase } from './application/use-cases/add-participant.use-case.js'
import { CancelEventItemUseCase } from './application/use-cases/cancel-event-item.use-case.js'
import { CreateEventItemUseCase } from './application/use-cases/create-event-item.use-case.js'
import { CancelEventUseCase } from './application/use-cases/cancel-event.use-case.js'
import { CreateEventUseCase } from './application/use-cases/create-event.use-case.js'
import { CreateFieldUseCase } from './application/use-cases/create-field.use-case.js'
import { DeleteEventItemUseCase } from './application/use-cases/delete-event-item.use-case.js'
import { DeleteFieldUseCase } from './application/use-cases/delete-field.use-case.js'
import { EditEventItemUseCase } from './application/use-cases/edit-event-item.use-case.js'
import { EditEventUseCase } from './application/use-cases/edit-event.use-case.js'
import { EditFieldUseCase } from './application/use-cases/edit-field.use-case.js'
import { GetEventUseCase } from './application/use-cases/get-event.use-case.js'
import { GetScheduleUseCase } from './application/use-cases/get-schedule.use-case.js'
import { LinkLooseNameUseCase } from './application/use-cases/link-loose-name.use-case.js'
import { ListEventsUseCase } from './application/use-cases/list-events.use-case.js'
import { ListParticipantsUseCase } from './application/use-cases/list-participants.use-case.js'
import { MarkLastSeenUseCase } from './application/use-cases/mark-last-seen.use-case.js'
import { PublishEventItemUseCase } from './application/use-cases/publish-event-item.use-case.js'
import { PublishEventUseCase } from './application/use-cases/publish-event.use-case.js'
import { RemoveParticipantUseCase } from './application/use-cases/remove-participant.use-case.js'
import { ReorderEventItemsUseCase } from './application/use-cases/reorder-event-items.use-case.js'
import { ReorderFieldsUseCase } from './application/use-cases/reorder-fields.use-case.js'
import { UncancelEventItemUseCase } from './application/use-cases/uncancel-event-item.use-case.js'
import { UncancelEventUseCase } from './application/use-cases/uncancel-event.use-case.js'
import { ChangeRepository } from './domain/change.repository.js'
import { EventItemRepository } from './domain/event-item.repository.js'
import { EventRepository } from './domain/event.repository.js'
import { FieldRepository } from './domain/field.repository.js'
import { LastSeenRepository } from './domain/last-seen.repository.js'
import { EventsPersistenceModule } from './events-persistence.module.js'
import { ParticipantRepository } from './domain/participant.repository.js'
import { InProcessGroupDirectory } from './infrastructure/in-process-group-directory.js'
import { InProcessUserDirectory } from './infrastructure/in-process-user-directory.js'
import { PrismaChangeRepository } from './infrastructure/prisma-change.repository.js'
import { PrismaEventItemRepository } from './infrastructure/prisma-event-item.repository.js'
import { PrismaEventScheduleReader } from './infrastructure/prisma-event-schedule-reader.js'
import { PrismaEventRepository } from './infrastructure/prisma-event.repository.js'
import { PrismaFieldRepository } from './infrastructure/prisma-field.repository.js'
import { PrismaLastSeenRepository } from './infrastructure/prisma-last-seen.repository.js'
import { EventItemsController } from './presentation/event-items.controller.js'
import { EventsController } from './presentation/events.controller.js'
import { FieldsController } from './presentation/fields.controller.js'

/** Composition root of the events context: Events, with where and when, their Participants, adjusted by the production, their publication, cancel, their Changes and their Event items, with their Draft, their cancel, the order of the production and their Fields, and the Last seen of each person. Roles come from groups; names and phones, from identity. */
@Module({
  imports: [EventsPersistenceModule, GroupsQueriesModule, IdentityQueriesModule],
  controllers: [EventsController, EventItemsController, FieldsController],
  providers: [
    { provide: EventRepository, useClass: PrismaEventRepository },
    { provide: ChangeRepository, useClass: PrismaChangeRepository },
    { provide: EventItemRepository, useClass: PrismaEventItemRepository },
    { provide: FieldRepository, useClass: PrismaFieldRepository },
    { provide: LastSeenRepository, useClass: PrismaLastSeenRepository },
    { provide: EventScheduleReader, useClass: PrismaEventScheduleReader },
    {
      provide: GroupDirectory,
      useFactory: (lookup: GroupLookup) => new InProcessGroupDirectory(lookup),
      inject: [GroupLookup],
    },
    {
      provide: UserDirectory,
      useFactory: (lookup: UserLookup) => new InProcessUserDirectory(lookup),
      inject: [UserLookup],
    },
    {
      provide: CreateEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        participants: ParticipantRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) => new CreateEventUseCase(directory, events, participants, unitOfWork, clock),
      inject: [GroupDirectory, EventRepository, ParticipantRepository, UnitOfWork, Clock],
    },
    {
      provide: ListEventsUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        participants: ParticipantRepository,
        clock: Clock,
      ) => new ListEventsUseCase(directory, events, participants, clock),
      inject: [GroupDirectory, EventRepository, ParticipantRepository, Clock],
    },
    {
      provide: GetEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        participants: ParticipantRepository,
        clock: Clock,
      ) => new GetEventUseCase(directory, events, participants, clock),
      inject: [GroupDirectory, EventRepository, ParticipantRepository, Clock],
    },
    {
      provide: ListParticipantsUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        participants: ParticipantRepository,
        users: UserDirectory,
      ) => new ListParticipantsUseCase(directory, events, participants, users),
      inject: [GroupDirectory, EventRepository, ParticipantRepository, UserDirectory],
    },
    {
      provide: ParticipantWriteDeps,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        items: EventItemRepository,
        fields: FieldRepository,
        participants: ParticipantRepository,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ): ParticipantWriteDeps => ({
        directory,
        events,
        items,
        fields,
        participants,
        changeLog,
        unitOfWork,
        clock,
      }),
      inject: [
        GroupDirectory,
        EventRepository,
        EventItemRepository,
        FieldRepository,
        ParticipantRepository,
        ChangeRepository,
        UnitOfWork,
        Clock,
      ],
    },
    {
      provide: AddParticipantUseCase,
      useFactory: (deps: ParticipantWriteDeps) => new AddParticipantUseCase(deps),
      inject: [ParticipantWriteDeps],
    },
    {
      provide: RemoveParticipantUseCase,
      useFactory: (deps: ParticipantWriteDeps) => new RemoveParticipantUseCase(deps),
      inject: [ParticipantWriteDeps],
    },
    {
      provide: OnGroupMemberRemovedHandler,
      useFactory: (deps: ParticipantWriteDeps) => new OnGroupMemberRemovedHandler(deps),
      inject: [ParticipantWriteDeps],
    },
    {
      provide: EditEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) => new EditEventUseCase(directory, events, changeLog, unitOfWork, clock),
      inject: [GroupDirectory, EventRepository, ChangeRepository, UnitOfWork, Clock],
    },
    {
      provide: PublishEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) => new PublishEventUseCase(directory, events, changeLog, unitOfWork, clock),
      inject: [GroupDirectory, EventRepository, ChangeRepository, UnitOfWork, Clock],
    },
    {
      provide: CancelEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) => new CancelEventUseCase(directory, events, changeLog, unitOfWork, clock),
      inject: [GroupDirectory, EventRepository, ChangeRepository, UnitOfWork, Clock],
    },
    {
      provide: UncancelEventUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) => new UncancelEventUseCase(directory, events, changeLog, unitOfWork, clock),
      inject: [GroupDirectory, EventRepository, ChangeRepository, UnitOfWork, Clock],
    },
    {
      provide: EventItemWriteDeps,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        items: EventItemRepository,
        participants: ParticipantRepository,
        fields: FieldRepository,
        users: UserDirectory,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ): EventItemWriteDeps => ({
        directory,
        events,
        items,
        participants,
        fields,
        users,
        changeLog,
        unitOfWork,
        clock,
      }),
      inject: [
        GroupDirectory,
        EventRepository,
        EventItemRepository,
        ParticipantRepository,
        FieldRepository,
        UserDirectory,
        ChangeRepository,
        UnitOfWork,
        Clock,
      ],
    },
    {
      provide: CreateEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new CreateEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: EditEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new EditEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: PublishEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new PublishEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: CancelEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new CancelEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: UncancelEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new UncancelEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: DeleteEventItemUseCase,
      useFactory: (deps: EventItemWriteDeps) => new DeleteEventItemUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: ReorderEventItemsUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        items: EventItemRepository,
        fields: FieldRepository,
        users: UserDirectory,
        changeLog: ChangeRepository,
        unitOfWork: UnitOfWork,
        clock: Clock,
      ) =>
        new ReorderEventItemsUseCase(
          directory,
          events,
          items,
          fields,
          users,
          changeLog,
          unitOfWork,
          clock,
        ),
      inject: [
        GroupDirectory,
        EventRepository,
        EventItemRepository,
        FieldRepository,
        UserDirectory,
        ChangeRepository,
        UnitOfWork,
        Clock,
      ],
    },
    {
      provide: CreateFieldUseCase,
      useFactory: (deps: EventItemWriteDeps) => new CreateFieldUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: EditFieldUseCase,
      useFactory: (deps: EventItemWriteDeps) => new EditFieldUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: DeleteFieldUseCase,
      useFactory: (deps: EventItemWriteDeps) => new DeleteFieldUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: LinkLooseNameUseCase,
      useFactory: (deps: EventItemWriteDeps) => new LinkLooseNameUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: ReorderFieldsUseCase,
      useFactory: (deps: EventItemWriteDeps) => new ReorderFieldsUseCase(deps),
      inject: [EventItemWriteDeps],
    },
    {
      provide: GetScheduleUseCase,
      useFactory: (directory: GroupDirectory, reader: EventScheduleReader, users: UserDirectory) =>
        new GetScheduleUseCase(directory, reader, users),
      inject: [GroupDirectory, EventScheduleReader, UserDirectory],
    },
    {
      provide: MarkLastSeenUseCase,
      useFactory: (
        directory: GroupDirectory,
        events: EventRepository,
        changeLog: ChangeRepository,
        lastSeen: LastSeenRepository,
        clock: Clock,
      ) => new MarkLastSeenUseCase(directory, events, changeLog, lastSeen, clock),
      inject: [GroupDirectory, EventRepository, ChangeRepository, LastSeenRepository, Clock],
    },
  ],
})
export class EventsModule implements OnModuleInit {
  constructor(
    private readonly publisher: InProcessEventPublisher,
    private readonly onMemberRemoved: OnGroupMemberRemovedHandler,
  ) {}

  onModuleInit(): void {
    this.publisher.on<GroupMemberRemoved>('GroupMemberRemoved', (event) =>
      this.onMemberRemoved.handle(event),
    )
  }
}
