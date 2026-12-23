import type { ClientGrpc } from '@nestjs/microservices';
import type { ConnectRouter } from '@connectrpc/connect';
import { GroupsService } from '@circleup/generated/web/groups/v1/groups_pb';
import { PlacesService } from '@circleup/generated/web/admin/v1/places_pb';
import { RulesService } from '@circleup/generated/web/rules/v1/rules_pb';
import { ExpensesService } from '@circleup/generated/web/expenses/v1/expenses_pb';
import { EventsService } from '@circleup/generated/web/events/v1/events_pb';
import { PollsService } from '@circleup/generated/web/polls/v1/polls_pb';
import { MediaService } from '@circleup/generated/web/media/v1/media_pb';
import { createDomainRoutes } from './domain-routes';

export function activityRoutes(
  router: ConnectRouter,
  core: ClientGrpc,
  expenses: ClientGrpc,
  events: ClientGrpc,
  media: ClientGrpc,
) {
  createDomainRoutes(
    core,
    'core',
    [GroupsService],
    ['ListMyGroups', 'ListMembers'],
  )(router);
  createDomainRoutes(
    core,
    'core',
    [PlacesService],
    ['SavePlace', 'Nearby'],
  )(router);
  createDomainRoutes(
    core,
    'core',
    [RulesService],
    ['GetEffectiveRules', 'ListRuleVersions', 'UpdateRule', 'RollbackRule'],
  )(router);
  createDomainRoutes(
    expenses,
    'expenses',
    [ExpensesService],
    ['CreateExpense', 'GetBalances', 'RecordSettlement', 'ConfirmSettlement'],
  )(router);
  createDomainRoutes(
    events,
    'events',
    [EventsService],
    [
      'CreateEvent',
      'EditEvent',
      'ListEvents',
      'SetRSVP',
      'CancelEvent',
      'StartEventCall',
      'CreateFromPoll',
    ],
  )(router);
  createDomainRoutes(
    events,
    'events',
    [PollsService],
    ['CreatePoll', 'Vote', 'ClosePoll', 'GetResults'],
  )(router);
  createDomainRoutes(
    media,
    'media',
    [MediaService],
    [
      'CreateUpload',
      'CompleteUpload',
      'ListPhotos',
      'DeletePhoto',
      'CreateAlbum',
      'SetCover',
    ],
  )(router);
}
