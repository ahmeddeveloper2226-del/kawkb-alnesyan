import * as THREE from 'three';

// Older Safari ignores the flip option of createImageBitmap, so it keeps the classic path.
const canDecodeOffThread =
  typeof createImageBitmap === 'function' &&
  !/^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

/**
 * Like TextureLoader.load, but the picture is unpacked in the background. A plain <img> is unpacked
 * on the main thread at upload time, which froze the opening for a moment per picture.
 */
export function loadTexture(url: string, onLoad?: (t: THREE.Texture) => void): THREE.Texture {
  const classic = () => {
    new THREE.ImageLoader().load(url, (img) => {
      tex.image = img;
      tex.needsUpdate = true;
      onLoad?.(tex);
    });
  };
  const tex = new THREE.Texture();
  if (!canDecodeOffThread) {
    classic();
    return tex;
  }
  fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.blob();
    })
    .then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .then(
      (bmp) => {
        tex.flipY = false; // already flipped while unpacking
        tex.image = bmp;
        tex.needsUpdate = true;
        onLoad?.(tex);
      },
      classic
    );
  return tex;
}
