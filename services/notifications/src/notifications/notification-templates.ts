export interface NotificationTemplate {
  readonly key: string;
  readonly category: string;
  readonly title: string;
  readonly body: string;
}

export interface RenderedNotification {
  title: string;
  body: string;
  category: string;
}

export const NOTIFICATION_TEMPLATES: Readonly<Record<string, NotificationTemplate>> = {
  'user.welcome': {
    key: 'user.welcome',
    category: 'account',
    title: 'Welcome to CircleUp',
    body: 'Your account is ready. Create or join a group to get started.',
  },
  'group.member.joined': {
    key: 'group.member.joined',
    category: 'groups',
    title: 'New group member',
    body: 'A member joined your group.',
  },
  'group.member.removed': {
    key: 'group.member.removed',
    category: 'groups',
    title: 'Group membership updated',
    body: 'A member was removed from or left your group.',
  },
  'group.deleted': {
    key: 'group.deleted',
    category: 'groups',
    title: 'Group deleted',
    body: 'One of your groups has been deleted.',
  },
  'group.invitation.email': {
    key: 'group.invitation.email',
    category: 'groups',
    title: 'You are invited to a CircleUp group',
    body: 'Open CircleUp to accept or decline your group invitation.',
  },
  'group.invitation.sms': {
    key: 'group.invitation.sms',
    category: 'groups',
    title: 'You are invited to a CircleUp group',
    body: 'Open CircleUp to accept or decline your group invitation.',
  },
  'call.incoming': {
    key: 'call.incoming',
    category: 'calls',
    title: 'Incoming group call',
    body: 'A {{callType}} call is ringing in your group.',
  },
  'call.started': {
    key: 'call.started',
    category: 'calls',
    title: 'Group call started',
    body: 'A group call has started. Tap to join.',
  },
  'call.ended': {
    key: 'call.ended',
    category: 'calls',
    title: 'Group call ended',
    body: 'The group call has ended.',
  },
  'media.upload.completed': {
    key: 'media.upload.completed',
    category: 'media',
    title: 'New photo added',
    body: 'A new photo was uploaded to your group album.',
  },
  'event.created': {
    key: 'event.created',
    category: 'events',
    title: 'New group event',
    body: 'A new event was created in your group. RSVP now.',
  },
  'event.cancelled': {
    key: 'event.cancelled',
    category: 'events',
    title: 'Event cancelled',
    body: 'An event in your group has been cancelled.',
  },
};

function interpolate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, field: string) => {
    const value = payload[field];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return '';
  });
}

export function renderNotificationTemplate(
  templateKey: string,
  rawPayload?: unknown,
): RenderedNotification {
  const payload =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
      ? (rawPayload as Record<string, unknown>)
      : {};
  const template = NOTIFICATION_TEMPLATES[templateKey];
  if (!template) {
    return {
      title: 'CircleUp notification',
      body: typeof payload.message === 'string' && payload.message.trim() ? payload.message.trim() : templateKey,
      category: 'general',
    };
  }
  return {
    title: interpolate(template.title, payload).replace(/\s+/g, ' ').trim(),
    body: interpolate(template.body, payload).replace(/\s+/g, ' ').trim(),
    category: template.category,
  };
}
