"""Private S3 bucket. Only validated, re-encoded objects get download URLs."""
import json, os, sys
from io import BytesIO
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 25000000

def render(raw, mime):
    with Image.open(BytesIO(raw), formats=['JPEG','PNG','WEBP']) as image:
        if Image.MIME[image.format] != mime or image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError('Invalid photo')
        photo = ImageOps.exif_transpose(image).convert('RGB')
        photo.info.clear()
        for width in (4096, 384):
            photo.thumbnail((width, width))
            buffer = BytesIO()
            photo.save(buffer, format='JPEG', quality=85)
            yield buffer.getvalue()

def run(req):
    import boto3
    from botocore.config import Config
    s3 = boto3.client('s3', endpoint_url=os.getenv('S3_ENDPOINT') or None,
                      config=Config(s3={'addressing_style': 'path'} if os.getenv('S3_ENDPOINT') else {},
                                    request_checksum_calculation='when_required', signature_version='s3v4', retries={'max_attempts': 2}))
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
            s3.delete_object(Bucket=bucket, Key=key+suffix)
        return True
    obj = s3.get_object(**params)
    if obj['ContentLength'] != req['size'] or obj['ContentType'] != req['mime']:
        raise ValueError('Unexpected upload')
    full, thumb = render(obj['Body'].read(req['size']+1), req['mime'])
    for suffix, body in [('',full),('.thumb',thumb)]:
        s3.put_object(Bucket=bucket,Key=req['target']+suffix,Body=body,ContentType='image/jpeg')
    return len(full)+len(thumb)

if __name__ == '__main__':
    print(json.dumps(run(json.loads(sys.argv[1]))))
