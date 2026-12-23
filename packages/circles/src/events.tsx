import { useEffect, useRef, useState } from 'react';
import { local, time } from './api';
import { useCircle, useAction } from './ui';
type Item = {
  eventId: string;
  title: string;
  description: string;
  location: string;
  status: string;
  startsAt?: { seconds: bigint };
  endsAt?: { seconds: bigint };
};
export function Events() {
  const {
      ui,
      api,
      group: { groupId },
      demo,
    } = useCircle(),
    { Label, Box, Field, Button } = ui;
  const { run, pending, status } = useAction(ui);
  const [items, fill] = useState<Item[]>(() => {
      if (!demo) return [];
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(8, 30, 0, 0);
      return [
        {
          eventId: 'demo',
          title: 'Breakfast before the drive',
          description: 'Meet at the main entrance.',
          location: 'Coimbatore Junction',
          startsAt: time(local(d.getTime())),
          endsAt: time(local(d.getTime() + 3600000)),
          status: 'SCHEDULED',
        },
      ];
    }),
    [cursor, next] = useState(''),
    [editing, edit] = useState(''),
    [open, show] = useState(false);
  const [title, name] = useState(''),
    [description, describe] = useState(''),
    [location, locate] = useState(''),
    [pollId, poll] = useState('');
  const [start, from] = useState(''),
    [end, to] = useState(''),
    [lat, x] = useState(''),
    [lon, y] = useState('');
  const [nearby, options] = useState<string[]>([]),
    [answers, answer] = useState<Record<string, number>>({});
  const paginated = useRef(false);
  async function load(page = '') {
    if (demo) return;
    paginated.current = Boolean(page);
    const data = await api.events.listEvents(
      { groupId, cursor: page },
      api.read,
    );
    fill((old) =>
      [...(page ? old : []), ...data.events].sort(
        (a, b) => Number(a.startsAt?.seconds) - Number(b.startsAt?.seconds),
      ),
    );
    next(data.cursor);
  }
  useEffect(() => {
    void run(() => load());
  }, []);
  useEffect(() => {
    if (demo || open) return;
    const timer = setInterval(() => {
      if (!paginated.current) void load().catch(() => {});
    }, 15_000);
    return () => clearInterval(timer);
  }, [demo, open, groupId, api]);
  function form(e?: Item) {
    edit(e?.eventId || '');
    name(e?.title || '');
    describe(e?.description || '');
    locate(e?.location || '');
    poll('');
    from(local(e ? Number(e.startsAt?.seconds) * 1000 : Date.now() + 3600000));
    to(local(e ? Number(e.endsAt?.seconds) * 1000 : Date.now() + 7200000));
    show(true);
  }
  async function save() {
    const startsAt = time(start),
      endsAt = time(end);
    if (startsAt.seconds >= endsAt.seconds)
      throw Error('End time must follow start time.');
    if (!pollId && !title.trim()) throw Error('Enter an event title.');
    const details = {
      startsAt,
      endsAt,
      title: title.trim(),
      description,
      location,
    };
    if (demo) {
      fill((old) => [
        ...old.filter((e) => e.eventId !== editing),
        {
          ...details,
          eventId: editing || String(Date.now()),
          status: 'SCHEDULED',
        },
      ]);
    } else if (editing) {
      const data = { ...details, eventId: editing };
      await api.write('edit', data, (o) => api.events.editEvent(data, o));
    } else if (pollId) {
      const data = { groupId, pollId: pollId.trim(), startsAt, endsAt };
      await api.write('winner', data, (o) =>
        api.events.createFromPoll(data, o),
      );
    } else {
      const data = { groupId, ...details };
      await api.write('create', data, (o) => api.events.createEvent(data, o));
    }
    show(false);
    await load();
    return 'Event saved.';
  }
  return (
    <>
      <Box kind="between">
        <Label kind="heading">Group calendar</Label>
        {!open && <Button primary label="+ New event" on={() => form()} />}
      </Box>
      {status}
      {open && (
        <Box kind="card">
          <Label kind="heading">
            {editing ? 'Edit event' : 'Plan an event'}
          </Label>
          {!demo && !editing && (
            <Field
              name="Winning poll ID (optional)"
              value={pollId}
              set={poll}
            />
          )}
          {!pollId && (
            <>
              <Field name="Title" value={title} set={name} />
              <Field name="Description" value={description} set={describe} />
              <Field name="Meeting place" value={location} set={locate} />
              {!demo && (
                <>
                  <Box kind="row">
                    <Field name="Latitude" value={lat} set={x} />
                    <Field name="Longitude" value={lon} set={y} />
                  </Box>
                  <Button
                    label="Find places within 5 km"
                    on={() =>
                      run(async () => {
                        if (
                          !lat.trim() ||
                          !lon.trim() ||
                          !(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
                        )
                          throw Error('Enter valid coordinates.');
                        const r = await api.places.nearby(
                          {
                            latitude: +lat,
                            longitude: +lon,
                            radiusMeters: 5000,
                          },
                          api.read,
                        );
                        options(r.places.map((p) => p.name + ', ' + p.address));
                        return r.places.length
                          ? 'Select a meeting place.'
                          : 'No places nearby.';
                      })
                    }
                  />
                  {nearby.map((p, i) => (
                    <Button
                      key={i}
                      label={p}
                      on={() => locate(p)}
                      selected={location === p}
                    />
                  ))}
                </>
              )}
            </>
          )}
          <Box kind="row">
            <Field
              name="Starts · local time"
              type="date"
              value={start}
              set={from}
            />
            <Field name="Ends · local time" type="date" value={end} set={to} />
          </Box>
          <Box kind="row">
            <Button
              primary
              label="Save event"
              selected
              disabled={pending}
              on={() => run(save)}
            />
            <Button label="Discard" on={() => show(false)} />
          </Box>
        </Box>
      )}
      {!items.length && !pending && !open && (
        <Label kind="muted">
          No events loaded. Plan a meetup to get started.
        </Label>
      )}
      <Box kind="grid">
        {items.map((e) => {
          const eventId = e.eventId;
          const start = new Date(Number(e.startsAt?.seconds) * 1000),
            end = new Date(Number(e.endsAt?.seconds) * 1000);
          const date = (d: Date) =>
            d.toLocaleDateString(undefined, {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            });
          const clock = (d: Date) =>
            d.toLocaleTimeString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
            });
          return (
            <Box kind="card" key={eventId}>
              <Box kind="entry">
                <ui.DateBadge
                  day={String(start.getDate())}
                  month={start
                    .toLocaleString(undefined, { month: 'short' })
                    .toUpperCase()}
                />
                <Box kind="body">
                  <Label kind="heading">{e.title}</Label>
                  <Label kind="muted">
                    {date(start)} · {clock(start)} –{' '}
                    {start.toDateString() !== end.toDateString()
                      ? date(end) + ' '
                      : ''}
                    {clock(end)}
                  </Label>
                </Box>
              </Box>
              {!!e.location && <Label>{e.location}</Label>}
              {!!e.description && <Label kind="muted">{e.description}</Label>}
              {e.status === 'CANCELLED' ? (
                <Label kind="error">Cancelled</Label>
              ) : (
                <>
                  <Box kind="row">
                    {['Going', 'Decline', 'Maybe'].map((v, i) => (
                      <Button
                        key={v}
                        label={v}
                        selected={answers[eventId] === i + 1}
                        on={() =>
                          run(async () => {
                            const data = { eventId, response: i + 1 };
                            if (!demo)
                              await api.write('rsvp', data, (o) =>
                                api.events.setRSVP(data, o),
                              );
                            answer({ ...answers, [eventId]: i + 1 });
                            return 'RSVP saved.';
                          })
                        }
                      />
                    ))}
                  </Box>
                  <Box kind="row">
                    {!demo && (
                      <Button
                        label="Start group call"
                        on={() =>
                          run(async () => {
                            const r = await api.write(
                              'call',
                              { eventId },
                              (o) => api.events.startEventCall({ eventId }, o),
                            );
                            return 'Group call started · ' + r.callId;
                          })
                        }
                      />
                    )}
                    <Button label="Edit" on={() => form(e)} />
                    <Button
                      danger
                      label="Cancel event"
                      on={() =>
                        run(async () => {
                          if (
                            !(await ui.confirm(
                              'Cancel ' + e.title + ' for everyone?',
                            ))
                          )
                            return;
                          if (demo)
                            fill(
                              items.map((item) =>
                                item === e
                                  ? { ...e, status: 'CANCELLED' }
                                  : item,
                              ),
                            );
                          else {
                            await api.write('cancel', { eventId }, (o) =>
                              api.events.cancelEvent({ eventId }, o),
                            );
                            await load();
                          }
                          return 'Event cancelled.';
                        })
                      }
                    />
                  </Box>
                </>
              )}
            </Box>
          );
        })}
      </Box>
      {!!cursor && (
        <Button label="Load more" on={() => run(() => load(cursor))} />
      )}
    </>
  );
}
