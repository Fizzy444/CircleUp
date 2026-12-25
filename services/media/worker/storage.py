"""Private S3 bucket. Validated images are re-encoded; GIFs and videos are magic-byte checked and stored."""
import json, os, sys
from io import BytesIO
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 25000000
STATIC_IMAGES = {'image/jpeg', 'image/png', 'image/webp'}

def render(raw, mime):
    with Image.open(BytesIO(raw), formats=['JPEG', 'PNG', 'WEBP']) as image:
        if Image.MIME[image.format] != mime or image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError('Invalid photo')
        photo = ImageOps.exif_transpose(image).convert('RGB')
        photo.info.clear()
        for width in (4096, 384):
            photo.thumbnail((width, width))
            buffer = BytesIO()
            photo.save(buffer, format='JPEG', quality=85)
            yield buffer.getvalue()

def validate_passthrough(raw, mime):
    if mime == 'image/gif':
        if not (raw[:6] in (b'GIF87a', b'GIF89a')):
            raise ValueError('Invalid GIF')
    elif mime in ('video/mp4', 'video/quicktime'):
        if len(raw) < 12 or raw[4:8] != b'ftyp':
            raise ValueError('Invalid video')
    elif mime == 'video/webm':
        if not raw.startswith(b'\x1a\x45\xdf\xa3'):
            raise ValueError('Invalid video')
    else:
        raise ValueError('Unsupported media type')

def run(req):
    import boto3
    from botocore.config import Config
    s3 = boto3.client(
        's3',
        endpoint_url=os.getenv('S3_ENDPOINT') or None,
        config=Config(
            s3={'addressing_style': 'path'} if os.getenv('S3_ENDPOINT') else {},
            request_checksum_calculation='when_required',
            signature_version='s3v4',
            retries={'max_attempts': 2},
        ),
    )
    bucket = os.environ['MEDIA_BUCKET']
    key, op = req['key'], req['op']
    params = dict(Bucket=bucket, Key=key)
    if op == 'put':
        params.update(ContentType=req['mime'], ContentLength=req['size'])
        return s3.generate_presigned_url('put_object', Params=params, ExpiresIn=600)
    if op == 'get':
        return s3.generate_presigned_url('get_object', Params=params, ExpiresIn=180)
    if op == 'delete':
        for suffix in ('', '.thumb'):
            s3.delete_object(Bucket=bucket, Key=key + suffix)
        return True
    obj = s3.get_object(**params)
    if obj['ContentLength'] != req['size'] or obj['ContentType'] != req['mime']:
        raise ValueError('Unexpected upload')
    raw = obj['Body'].read(req['size'] + 1)
    if len(raw) > req['size']:
        raise ValueError('Unexpected upload')
    mime = req['mime']
    if mime in STATIC_IMAGES:
        full, thumb = render(raw, mime)
        for suffix, body in [('', full), ('.thumb', thumb)]:
            s3.put_object(Bucket=bucket, Key=req['target'] + suffix, Body=body, ContentType='image/jpeg')
        return len(full) + len(thumb)
    validate_passthrough(raw, mime)
    s3.put_object(Bucket=bucket, Key=req['target'], Body=raw, ContentType=mime)
    return len(raw)

if __name__ == '__main__':
    print(json.dumps(run(json.loads(sys.argv[1]))))
