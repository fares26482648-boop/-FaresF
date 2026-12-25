import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Eliminates `THREE.GLTFLoader: Couldn't load texture blob:...` errors across
 * all embedded GLB textures (cars, city buildings, props, monsters, terrain).
 *
 * Root cause: Three.js's built-in GLTFLoader extracts embedded GLB images to
 * `blob:` URLs and passes them through `fetch(blobUrl)` / ImageBitmapLoader,
 * which can fail in sandboxed iframes, strict WebViews, or when decoding
 * 1-bit palette / grayscale PNGs and progressive JPEGs concurrently.
 *
 * This plugin decodes embedded `bufferView` images directly in memory via
 * `createImageBitmap(blob)` (no `blob:` URL fetch), falls back to an
 * in-memory `data:` URL `HTMLImageElement` if needed, and finally degrades to
 * a clean 1x1 neutral texture instead of breaking or spamming console errors.
 */

const WEBGL_TO_THREE_WRAP: Record<number, THREE.Wrapping> = {
  33071: THREE.ClampToEdgeWrapping,
  33648: THREE.MirroredRepeatWrapping,
  10497: THREE.RepeatWrapping,
};

const WEBGL_TO_THREE_MAG_FILTER: Record<number, THREE.MagnificationTextureFilter> = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
};

const WEBGL_TO_THREE_MIN_FILTER: Record<number, THREE.MinificationTextureFilter> = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
  9984: THREE.NearestMipmapNearestFilter,
  9985: THREE.LinearMipmapNearestFilter,
  9986: THREE.NearestMipmapLinearFilter,
  9987: THREE.LinearMipmapLinearFilter,
};

interface GltfTextureDef {
  source?: number;
  sampler?: number;
  name?: string;
}

interface GltfImageDef {
  bufferView?: number;
  mimeType?: string;
  uri?: string;
  name?: string;
}

interface GltfSamplerDef {
  magFilter?: number;
  minFilter?: number;
  wrapS?: number;
  wrapT?: number;
}

interface GltfParserLike {
  json: {
    textures?: GltfTextureDef[];
    images?: GltfImageDef[];
    samplers?: GltfSamplerDef[];
  };
  getDependency: (type: string, index: number) => Promise<unknown>;
  associations?: Map<object, Record<string, unknown>>;
}

function sniffMimeType(bytes: Uint8Array, declared?: string): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return declared || 'image/png';
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, slice as unknown as number[]));
  }
  return btoa(parts.join(''));
}

function decodeViaDataUrl(bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        img.onload = null;
        img.onerror = null;
        resolve(img);
      };
      img.onerror = () => {
        img.onload = null;
        img.onerror = null;
        resolve(null);
      };
      img.src = `data:${mimeType};base64,${bytesToBase64(bytes)}`;
    } catch {
      resolve(null);
    }
  });
}

async function decodeEmbeddedImage(bytes: Uint8Array, mimeType: string): Promise<ImageBitmap | HTMLImageElement | null> {
  // Primary path: decode directly from in-memory Blob (zero blob: URL fetch)
  if (typeof createImageBitmap === 'function') {
    const arrayBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([arrayBuf], { type: mimeType });
    try {
      return await createImageBitmap(blob, {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
        imageOrientation: 'none',
      });
    } catch {
      try {
        return await createImageBitmap(blob);
      } catch {
        // Fall through to HTMLImageElement data URL decoder
      }
    }
  }
  // Fallback path: handles 1-bit palette/grayscale PNGs & older WebViews cleanly
  return decodeViaDataUrl(bytes, mimeType);
}

function createFallbackTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export function configureSafeGltfTextures(loader: GLTFLoader): GLTFLoader {
  loader.register((rawParser) => {
    const parser = rawParser as unknown as GltfParserLike;
    const decodedSourceCache = new Map<number, Promise<ImageBitmap | HTMLImageElement | null>>();
    const textureCache = new Map<number, Promise<THREE.Texture>>();

    const getDecodedSource = (sourceIndex: number, imageDef: GltfImageDef): Promise<ImageBitmap | HTMLImageElement | null> => {
      let cached = decodedSourceCache.get(sourceIndex);
      if (!cached) {
        cached = (async () => {
          try {
            const rawBuf = (await parser.getDependency('bufferView', imageDef.bufferView!)) as ArrayBuffer;
            if (!rawBuf || rawBuf.byteLength < 12) return null;
            const bytes = new Uint8Array(rawBuf);
            const mime = sniffMimeType(bytes, imageDef.mimeType);
            return await decodeEmbeddedImage(bytes, mime);
          } catch {
            return null;
          }
        })();
        decodedSourceCache.set(sourceIndex, cached);
      }
      return cached;
    };

    return {
      name: 'SAFE_EMBEDDED_TEXTURE_DECODER',
      loadTexture: (textureIndex: number): Promise<THREE.Texture> | null => {
        const textures = parser.json.textures;
        const images = parser.json.images;
        if (!textures || !images) return null;
        const textureDef = textures[textureIndex];
        if (!textureDef || textureDef.source === undefined) return null;
        const imageDef = images[textureDef.source];
        // Only intercept embedded bufferView images (the exact path that emits blob: URL errors)
        if (!imageDef || imageDef.bufferView === undefined) return null;

        let pending = textureCache.get(textureIndex);
        if (!pending) {
          const sourceIndex = textureDef.source;
          pending = getDecodedSource(sourceIndex, imageDef).then((decoded) => {
            const texture = decoded ? new THREE.Texture(decoded) : createFallbackTexture();
            texture.flipY = false;
            if (textureDef.name || imageDef.name) {
              texture.name = textureDef.name || imageDef.name || '';
            }
            const samplers = parser.json.samplers || [];
            const sampler = textureDef.sampler !== undefined ? samplers[textureDef.sampler] : undefined;
            texture.magFilter = (sampler?.magFilter && WEBGL_TO_THREE_MAG_FILTER[sampler.magFilter]) || THREE.LinearFilter;
            texture.minFilter = (sampler?.minFilter && WEBGL_TO_THREE_MIN_FILTER[sampler.minFilter]) || THREE.LinearMipmapLinearFilter;
            texture.wrapS = (sampler?.wrapS && WEBGL_TO_THREE_WRAP[sampler.wrapS]) || THREE.RepeatWrapping;
            texture.wrapT = (sampler?.wrapT && WEBGL_TO_THREE_WRAP[sampler.wrapT]) || THREE.RepeatWrapping;
            texture.needsUpdate = true;
            parser.associations?.set(texture, { textures: textureIndex });
            return texture;
          });
          textureCache.set(textureIndex, pending);
        }
        return pending;
      },
    };
  });

  return loader;
}
