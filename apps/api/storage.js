import { createHash, createHmac } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import sharp from "sharp";
import { fail } from "./policy.js";

const ALLOWED_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

/**
 * Validate MIME type and file magic bytes for supported raster images.
 * @param {Buffer} buffer
 * @param {string} [declaredType]
 * @returns {string}
 */
export function detectImageType(buffer, declaredType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    fail(400, "Upload a valid JPEG, PNG, WebP, or GIF image.");
  }
  let detected = "";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detected = "image/jpeg";
  } else if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detected = "image/png";
  } else if (
    buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
    buffer.subarray(0, 6).toString("ascii") === "GIF89a"
  ) {
    detected = "image/gif";
  } else if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    detected = "image/webp";
  }
  if (!detected) {
    fail(400, "Uploaded file is not a supported image format.");
  }
  if (declaredType && declaredType !== detected) {
    fail(400, "Uploaded image format does not match the reserved type.");
  }
  return detected;
}

export function normalizeContentType(contentType) {
  if (typeof contentType !== "string") {
    fail(400, "Specify a valid image content type.");
  }
  const clean = contentType.trim().toLowerCase();
  if (!ALLOWED_TYPES.has(clean)) {
    fail(400, "Only JPEG, PNG, WebP, and GIF images are supported.");
  }
  return clean;
}

/**
 * Verify image decodability with Sharp and build a bounded WebP thumbnail.
 * @param {Buffer} buffer
 * @param {string} [declaredType]
 */
export async function verifyAndThumbnail(buffer, declaredType) {
  const mime = detectImageType(buffer, declaredType);
  try {
    const meta = await sharp(buffer, { failOn: "error" }).metadata();
    if (!meta.width || !meta.height) {
      fail(400, "Uploaded image has invalid dimensions.");
    }
    const swapped = (meta.orientation || 1) >= 5;
    const width = swapped ? meta.height : meta.width;
    const height = swapped ? meta.width : meta.height;
    const thumbBuffer = await sharp(buffer, { failOn: "error" })
      .rotate()
      .resize({
        width: 480,
        height: 480,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: false });
    return {
      mime,
      width,
      height,
      thumbBuffer,
      thumbType: "image/webp",
    };
  } catch (error) {
    if (error?.statusCode) throw error;
    fail(400, "Uploaded file could not be decoded as an image.");
  }
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key, value) {
  return createHmac("sha256", key).update(value).digest();
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
}

/**
 * Create an S3/MinIO SigV4 storage adapter or a local/memory storage adapter.
 */
export function createMediaStorage(options = {}) {
  const endpoint = options.endpoint ?? process.env.S3_ENDPOINT ?? "";
  const bucket = options.bucket ?? process.env.S3_BUCKET ?? "circleup";
  const region = options.region ?? process.env.S3_REGION ?? "us-east-1";
  const accessKey = options.accessKey ?? process.env.S3_ACCESS_KEY ?? "";
  const secretKey = options.secretKey ?? process.env.S3_SECRET_KEY ?? "";

  if (endpoint && accessKey && secretKey) {
    const base = new URL(endpoint);
    const service = "s3";

    function signUrl(method, key, expiresSec = 900, contentType = "") {
      const now = new Date();
      const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
      const dateStamp = amzDate.slice(0, 8);
      const scope = `${dateStamp}/${region}/${service}/aws4_request`;
      const objectPath =
        (base.pathname === "/" ? "" : base.pathname.replace(/\/$/, "")) +
        "/" +
        [bucket, ...key.split("/")].map(encodeRfc3986).join("/");
      const params = new URLSearchParams({
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": `${accessKey}/${scope}`,
        "X-Amz-Date": amzDate,
        "X-Amz-Expires": String(expiresSec),
        "X-Amz-SignedHeaders": contentType ? "content-type;host" : "host",
      });
      const sortedQuery = [...params.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
        .join("&");
      const canonicalHeaders =
        (contentType ? `content-type:${contentType}\n` : "") +
        `host:${base.host}\n`;
      const signedHeaders = contentType ? "content-type;host" : "host";
      const canonicalRequest = [
        method,
        objectPath,
        sortedQuery,
        canonicalHeaders,
        signedHeaders,
        "UNSIGNED-PAYLOAD",
      ].join("\n");
      const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        scope,
        sha256Hex(canonicalRequest),
      ].join("\n");
      const kDate = hmac("AWS4" + secretKey, dateStamp);
      const kRegion = hmac(kDate, region);
      const kService = hmac(kRegion, service);
      const kSigning = hmac(kService, "aws4_request");
      const signature = createHmac("sha256", kSigning)
        .update(stringToSign)
        .digest("hex");
      return `${base.origin}${objectPath}?${sortedQuery}&X-Amz-Signature=${signature}`;
    }

    return {
      isRemote: true,
      async presignUpload({ key, contentType }) {
        return {
          uploadUrl: signUrl("PUT", key, 900, contentType),
          direct: true,
        };
      },
      async putObject(key, buffer, contentType) {
        const res = await fetch(signUrl("PUT", key, 300, contentType), {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: buffer,
        });
        if (!res.ok) throw new Error("Failed to write object to S3.");
      },
      async getObject(key) {
        const res = await fetch(signUrl("GET", key, 300));
        if (res.status === 404) return null;
        if (!res.ok) throw new Error("Failed to read object from S3.");
        return Buffer.from(await res.arrayBuffer());
      },
      async deleteObject(key) {
        if (!key) return;
        await fetch(signUrl("DELETE", key, 300), { method: "DELETE" }).catch(
          () => {},
        );
      },
    };
  }

  const rootDir =
    options.mediaDir === "memory://"
      ? null
      : resolve(
          options.mediaDir ||
            (process.env.DATA_DIR && process.env.DATA_DIR !== "memory://"
              ? process.env.DATA_DIR + "/media"
              : ".data/media"),
        );
  const memoryStore = new Map();

  function safePath(key) {
    const target = resolve(rootDir, key);
    if (!target.startsWith(rootDir + sep)) {
      fail(400, "Invalid media key.");
    }
    return target;
  }

  return {
    isRemote: false,
    async presignUpload({ gid, reservationId }) {
      return {
        uploadUrl: `/groups/${gid}/photos/upload/${reservationId}`,
        direct: false,
      };
    },
    async putObject(key, buffer) {
      if (!rootDir) {
        memoryStore.set(key, Buffer.from(buffer));
        return;
      }
      const target = safePath(key);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, buffer);
    },
    async getObject(key) {
      if (!rootDir) {
        return memoryStore.get(key) || null;
      }
      try {
        return await readFile(safePath(key));
      } catch (error) {
        if (error?.code === "ENOENT") return null;
        throw error;
      }
    },
    async deleteObject(key) {
      if (!key) return;
      if (!rootDir) {
        memoryStore.delete(key);
        return;
      }
      await rm(safePath(key), { force: true }).catch(() => {});
    },
  };
}
