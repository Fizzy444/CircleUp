import type { ClientGrpc } from '@nestjs/microservices';
import type { ConnectRouter } from '@connectrpc/connect';
import { GroupsService } from '@circleup/generated/web/groups/v1/groups_pb';
import { PlacesService } from '@circleup/generated/web/admin/v1/places_pb';
import { RulesService } from '@circleup/generated/web/rules/v1/rules_pb';
import { ExpensesService } from '@circleup/generated/web/expenses/v1/expenses_pb';
import { EventsService } from '@circleup/generated/web/events/v1/events_pb';
import { PollsService } from '@circleup/generated/web/polls/v1/polls_pb';
import { MediaService } from '@circleup/generated/web/media/v1/media_pb';
import { CallsService } from '@circleup/generated/web/calls/v1/calls_pb';
import { GuardianService } from '@circleup/generated/web/guardian/v1/guardian_pb';
import { createDomainRoutes } from './domain-routes';

export function memberRoutes(router: ConnectRouter, core: ClientGrpc, calls: ClientGrpc) {
  createDomainRoutes(core, 'core', [GuardianService], ['RequestGuardianLink', 'RespondGuardianLink', 'RevokeGuardianLink', 'RecordConsent', 'ListGuardianLinks', 'ListConsentRecords'])(router);
  createDomainRoutes(calls, 'calls', [CallsService], ['StartCall', 'JoinCall', 'EndCall', 'LeaveCall', 'GetCall', 'ListCalls'])(router);
}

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
    ['CreateGroup', 'GetGroup', 'ListMyGroups', 'ListMembers', 'UpdateMemberRole', 'UpdateGroupState', 'InviteMember', 'InviteMemberByContact', 'AcceptInvitation', 'DeclineInvitation', 'ListInvitations', 'RevokeInvitation', 'RemoveMember', 'TransferOwnership', 'LeaveGroup', 'ListMessages', 'SendMessage', 'EditMessage', 'DeleteMessage', 'SendFriendRequest', 'RespondFriendRequest', 'CancelFriendRequest', 'ListSocialOverview', 'ListDirectMessages', 'SendDirectMessage'],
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
    ['GetEffectiveRules', 'GetEffectiveConfiguration', 'ListRuleVersions', 'UpdateRule', 'RollbackRule'],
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
