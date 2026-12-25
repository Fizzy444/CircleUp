import { useEffect, useRef, useState } from 'react';
import { useCircle, useAction } from './ui';
import { safeLink } from './api';
type Picture = {
  assetId: string;
  albumId: string;
  url: string;
  thumbnail: string;
  isCover: boolean;
};
export function Photos() {
  const {
      api,
      ui,
      group: { groupId, myRole },
      demo,
    } = useCircle(),
    { Box, Button, Label, Field, Photo } = ui;
  const { run, pending, status } = useAction(ui);
  const [rows, show] = useState<Picture[]>([]),
    [id, open] = useState(''),
    [albumName, name] = useState(''),
    [albums, save] = useState<Record<string, string>>({});
  const [focus, view] = useState(''),
    [cursor, next] = useState(''),
    [code, type] = useState('');
  const admin = myRole === 1 || myRole === 2;
  const paginated = useRef(false);
  async function load(albumId = '', cursor = '', silent = false) {
    paginated.current = Boolean(cursor);
    const r = await api.media.listPhotos(
      { groupId, albumId: albumId || undefined, cursor },
      api.read,
    );
    const photos = r.photos.map((p) => ({
      ...p,
      url: safeLink(p.url),
      thumbnail: safeLink(p.thumbnail),
    }));
    show((old) => (cursor ? [...old, ...photos] : photos));
    next(r.cursor);
    open(albumId);
    if (!silent) view('');
    save((old) => ({
      ...Object.fromEntries(
        photos
          .filter((p) => p.albumId)
          .map((p) => [p.albumId, 'Album ' + p.albumId.slice(0, 8)]),
      ),
      ...old,
    }));
  }
  useEffect(() => {
    if (!demo) void run(() => load());
  }, []);
  const [retry, setRetry] = useState('');
  async function finish(uploadId: string) {
    const data = { uploadId };
    await api.write('finish', data, (o) => api.media.completeUpload(data, o));
    setRetry('');
    await load(id);
    return 'Photo added.';
  }
  async function upload(camera: boolean) {
    const file = await ui.pick(camera);
    if (!file) return;
    const isImage = ['image/png', 'image/webp', 'image/jpeg'].includes(file.mime);
    const isMedia = ['image/gif', 'video/mp4', 'video/webm', 'video/quicktime'].includes(file.mime);
    if ((!isImage && !isMedia) || !file.size || (isImage ? file.size > 10485760 : file.size > 52428800))
      throw Error('Choose a photo/GIF (up to 10 MB) or MP4/WebM/MOV video (up to 50 MB).');
    const data = {
      groupId,
      filename: file.name,
      sizeBytes: BigInt(file.size),
      contentType: file.mime,
      albumId: id || undefined,
    };
    const r = await api.write('upload', data, (o) =>
      api.media.createUpload(data, o),
    );
    await file.put(safeLink(r.uploadUrl));
    setRetry(r.uploadId);
    return finish(r.uploadId);
  }
  const [manage, toggle] = useState(false);
  useEffect(() => {
    if (demo || focus || manage) return;
    const timer = setInterval(() => {
      if (!paginated.current) void load(id, '', true).catch(() => {});
    }, 15_000);
    return () => clearInterval(timer);
  }, [demo, focus, manage, id, groupId, api]);
  const selected = rows.find((p) => p.assetId === focus);
  if (demo)
    return (
      <Label kind="muted">
        Photos require a connected group and private storage. Preview never
        uploads files.
      </Label>
    );
  return (
    <>
      {status}
      <Box kind="card">
        <Box kind="between">
          <Label kind="heading">Group photos</Label>
          <Button
            label={manage ? 'Done' : 'Albums'}
            selected={manage}
            on={() => toggle(!manage)}
          />
        </Box>
        <Box kind="row">
          <Button
            label="All photos"
            selected={!id}
            disabled={pending}
            on={() => run(() => load())}
          />
          {Object.entries(albums).map(([key, title]) => (
            <Button
              key={key}
              label={title}
              selected={id === key}
              on={() => run(() => load(key))}
            />
          ))}
        </Box>
        {manage && (
          <>
            <Box kind="row">
              <Field name="Shared album ID" value={code} set={type} />
              <Button
                label="Open album"
                disabled={!code.trim()}
                on={() => run(() => load(code.trim()))}
              />
            </Box>
            {admin && (
              <Box kind="row">
                <Field name="New album name" value={albumName} set={name} />
                <Button
                  label="Create album"
                  disabled={!albumName.trim()}
                  on={() =>
                    run(async () => {
                      const data = { groupId, name: albumName.trim() };
                      const r = await api.write('album', data, (o) =>
                        api.media.createAlbum(data, o),
                      );
                      save({ ...albums, [r.albumId]: data.name });
                      name('');
                      await load(r.albumId);
                      return 'Album ID · ' + r.albumId;
                    })
                  }
                />
              </Box>
            )}
            {!!id && <Label kind="muted">{id}</Label>}
          </>
        )}
        <Box kind="row">
          <Button
            primary
            label="Photo / Video"
            selected
            disabled={pending}
            on={() => run(() => upload(false))}
          />
          <Button
            label="Camera"
            disabled={pending}
            on={() => run(() => upload(true))}
          />
        </Box>
        {!!retry && (
          <Button
            label="Retry processing"
            on={() => run(() => finish(retry))}
          />
        )}
      </Box>
      {selected && (
        <Box kind="card">
          <Photo
            full
            url={selected.url}
            label="Full photo · close"
            on={() => view('')}
          />
          <Box kind="row">
            {admin && !!selected.albumId && (
              <Button
                label="Set album cover"
                on={() =>
                  run(async () => {
                    const data = { albumId: selected.albumId, assetId: focus };
                    await api.write('cover', data, (o) =>
                      api.media.setCover(data, o),
                    );
                    await load(id);
                    return 'Cover saved.';
                  })
                }
              />
            )}
            <Button
              danger
              label="Delete photo"
              on={() =>
                run(async () => {
                  if (
                    !(await ui.confirm(
                      'Permanently delete this photo for everyone?',
                    ))
                  )
                    return;
                  await api.write('delete', { assetId: focus }, (o) =>
                    api.media.deletePhoto({ assetId: focus }, o),
                  );
                  await load(id);
                  return 'Photo deleted.';
                })
              }
            />
          </Box>
        </Box>
      )}
      <Box kind="gallery">
        {[...rows]
          .sort((a, b) => Number(b.isCover) - Number(a.isCover))
          .map((p) => (
            <Photo
              key={p.assetId}
              url={p.thumbnail}
              label={p.isCover ? 'Album cover · open' : 'Open photo'}
              on={() => view(p.assetId)}
            />
          ))}
      </Box>
      {!rows.length && !pending && (
        <Label kind="muted">No photos loaded.</Label>
      )}
      {!!cursor && (
        <Button label="More photos" on={() => run(() => load(id, cursor))} />
      )}
    </>
  );
}
