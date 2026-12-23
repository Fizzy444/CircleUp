import { useEffect, useState } from 'react';
import { local, time } from './api';
import { useCircle, useAction } from './ui';
type Result = {
  question: string;
  options: string[];
  counts: number[];
  tie: boolean;
  winner: string;
  closed: boolean;
};
export function Polls() {
  const {
      api,
      ui,
      demo,
      group: { groupId },
    } = useCircle(),
    { Box, Label, Button, Field } = ui;
  const { run, pending, status } = useAction(ui);
  const [question, ask] = useState(''),
    [options, set] = useState(['', '']),
    [end, until] = useState(local(Date.now() + 86400000));
  const [creating, createMode] = useState(false);
  const [pollId, select] = useState(demo ? 'sample' : ''),
    [code, type] = useState(''),
    [rows, show] = useState<Record<string, Result>>(
      demo
        ? {
            sample: {
              question: 'Where should we go on Sunday?',
              options: ['Ooty', 'Coonoor', 'Valparai'],
              counts: [1, 1, 0],
              winner: '',
              closed: false,
              tie: false,
            },
          }
        : {},
    );
  const [votes, vote] = useState<Record<string, number>>({}),
    [error, fail] = useState('');
  const current = rows[pollId];
  async function read(id: string) {
    const r = await api.polls.getResults({ pollId: id }, api.read);
    show((old) => ({ ...old, [id]: r }));
    select(id);
  }
  useEffect(() => {
    fail('');
    if (!pollId || demo || current?.closed) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function watch() {
      try {
        const r = await api.polls.getResults(
          { pollId },
          { ...api.read, signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          show((old) => ({ ...old, [pollId]: r }));
          fail('');
          if (!r.closed) timer = setTimeout(watch, 4000);
        }
      } catch {
        if (!controller.signal.aborted) {
          fail('Live results temporarily unavailable. Retrying…');
          timer = setTimeout(watch, 12000);
        }
      }
    }
    timer = setTimeout(watch, 4000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pollId, demo, current?.closed, api]);
  async function create() {
    const choices = options.map((v) => v.trim()),
      closesAt = new Date(Number(time(end).seconds) * 1000);
    if (
      closesAt.getTime() <= Date.now() ||
      !question.trim() ||
      choices.some((v) => !v) ||
      new Set(choices).size !== choices.length
    )
      throw Error(
        'Enter a question, different choices and a future closing time.',
      );
    const data = {
      groupId,
      question: question.trim(),
      options: choices,
      closesAt: closesAt.toISOString(),
    };
    const id = demo
      ? String(Date.now())
      : (await api.write('poll', data, (o) => api.polls.createPoll(data, o)))
          .pollId;
    show((old) => ({
      ...old,
      [id]: {
        ...data,
        closed: false,
        counts: choices.map(() => 0),
        winner: '',
        tie: false,
      },
    }));
    select(id);
    createMode(false);
    ask('');
    set(['', '']);
    return 'Poll created.';
  }
  const total = current?.counts.reduce((a, b) => a + b, 0) || 0;
  return (
    <>
      {status}
      <Box kind="between">
        <Label kind="heading">Group polls</Label>
        <Button
          primary
          label={creating ? 'Discard' : '+ New poll'}
          on={() => createMode(!creating)}
        />
      </Box>
      {creating ? (
        <Box kind="card">
          <Label kind="heading">New poll</Label>
          <Field name="Question" value={question} set={ask} />
          {options.map((v, i) => (
            <Box key={i} kind="row">
              <Field
                name={'Option ' + (i + 1)}
                value={v}
                set={(x) => set(options.map((y, j) => (i === j ? x : y)))}
              />
              {options.length > 2 && (
                <Button
                  label="Remove"
                  on={() => set(options.filter((_, j) => i !== j))}
                />
              )}
            </Box>
          ))}
          {options.length < 20 && (
            <Button label="Add option" on={() => set([...options, ''])} />
          )}
          <Field
            name="Closes · local time"
            value={end}
            set={until}
            type="date"
          />
          <Button
            label="Create poll"
            selected
            disabled={pending}
            on={() => run(create)}
          />
        </Box>
      ) : (
        <Box kind="grid">
          <Box kind="list">
            <Label kind="muted">Opened this session</Label>
            {!demo && (
              <>
                <Field
                  name="Open a shared poll by ID"
                  value={code}
                  set={type}
                />
                <Button
                  label="Open poll"
                  disabled={!code.trim()}
                  on={() => run(() => read(code.trim()))}
                />
              </>
            )}
            {Object.entries(rows).map(([id, r]) => (
              <Button
                key={id}
                label={r.question}
                on={() => select(id)}
                selected={id === pollId}
              />
            ))}
          </Box>
          {current && (
            <Box kind="card">
              <>
                <Label kind="heading">{current.question}</Label>
                <Label kind="muted">
                  {total} votes · {current.closed ? 'Closed' : 'Open'}
                </Label>
                {!demo && <Label kind="muted">Poll ID · {pollId}</Label>}
                {current.options.map((label, option) => (
                  <ui.Choice
                    key={option}
                    label={label}
                    count={current.counts[option]}
                    checked={votes[pollId] === option}
                    disabled={pending || current.closed}
                    percent={
                      total
                        ? Math.round((current.counts[option] * 100) / total)
                        : 0
                    }
                    on={() =>
                      run(async () => {
                        if (demo)
                          show({
                            ...rows,
                            [pollId]: {
                              ...current,
                              counts: current.options.map(
                                (_, i) =>
                                  current.counts[i] +
                                  Number(i === option) -
                                  Number(i === votes[pollId]),
                              ),
                            },
                          });
                        else {
                          const data = { pollId, option };
                          await api.write('vote', data, (o) =>
                            api.polls.vote(data, o),
                          );
                          await read(pollId);
                        }
                        vote({ ...votes, [pollId]: option });
                      })
                    }
                  />
                ))}
                {!!error && <Label kind="error">{error}</Label>}
                {!demo && (
                  <Button
                    label="Refresh results"
                    on={() => run(() => read(pollId))}
                  />
                )}
                {current.closed ? (
                  <Label kind="good">
                    {current.tie
                      ? 'Tie'
                      : current.winner
                        ? 'Winner · ' + current.winner
                        : 'No votes'}
                  </Label>
                ) : (
                  <Button
                    danger
                    label="Close poll"
                    on={() =>
                      run(async () => {
                        if (!(await ui.confirm('End voting now?'))) return;
                        if (demo)
                          show({
                            ...rows,
                            [pollId]: {
                              ...current,
                              closed: true,
                              winner:
                                current.options.filter(
                                  (_, i) =>
                                    current.counts[i] ===
                                    Math.max(...current.counts),
                                ).length === 1 && total
                                  ? current.options[
                                      current.counts.indexOf(
                                        Math.max(...current.counts),
                                      )
                                    ]
                                  : '',
                              tie:
                                total > 0 &&
                                current.counts.filter(
                                  (c) => c === Math.max(...current.counts),
                                ).length > 1,
                            },
                          });
                        else {
                          await api.write('close', { pollId }, (o) =>
                            api.polls.closePoll({ pollId }, o),
                          );
                          await read(pollId);
                        }
                      })
                    }
                  />
                )}
              </>
            </Box>
          )}
        </Box>
      )}
    </>
  );
}
