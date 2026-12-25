import * as THREE from 'three';

/**
 * First-visit smoothness: GPU programs and texture uploads are normally created the first time
 * something is drawn — in the middle of the animation. Browsers cache compiled shaders, which
 * is why a second visit felt smooth. This builds everything up front instead:
 *  - every material in the scene, INCLUDING objects that are currently hidden (ship, flames,
 *    page-flip sheet…), is compiled with KHR_parallel_shader_compile (non-blocking);
 *  - textures are uploaded to the GPU one per frame so no single frame stalls.
 */
export async function warmUpScene(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): Promise<void> {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  let pending: Promise<unknown>;
  try {
    // compileAsync starts all compiles synchronously, then waits for them in parallel.
    pending = renderer.compileAsync(scene, camera);
  } catch {
    renderer.compile(scene, camera);
    pending = Promise.resolve();
  } finally {
    // Restore immediately (before the next frame): hidden objects never flash on screen.
    hidden.forEach((o) => {
      o.visible = false;
    });
  }
  await pending.catch(() => {});
  await readPrograms(renderer);
  await uploadTextures(renderer, collectTextures(scene));
}

/** Look up each program's inputs now, a few per frame, instead of when it is first drawn. */
async function readPrograms(renderer: THREE.WebGLRenderer): Promise<void> {
  const programs = [...(renderer.info.programs ?? [])] as unknown as {
    getUniforms: () => unknown;
    getAttributes: () => unknown;
  }[];
  for (let i = 0; i < programs.length; i++) {
    programs[i].getUniforms();
    programs[i].getAttributes();
    if (i % 2) await new Promise((r) => requestAnimationFrame(r));
  }
}

function collectTextures(scene: THREE.Scene): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  scene.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      for (const value of Object.values(m)) {
        if (value && (value as THREE.Texture).isTexture) seen.add(value as THREE.Texture);
      }
      const uniforms = (m as THREE.ShaderMaterial).uniforms;
      if (uniforms) {
        for (const u of Object.values(uniforms)) {
          if (u?.value && (u.value as THREE.Texture).isTexture) seen.add(u.value as THREE.Texture);
        }
      }
    }
  });
  return [...seen];
}

/** One texture per animation frame: spreads the upload cost instead of one long freeze. */
export function uploadTextures(renderer: THREE.WebGLRenderer, textures: THREE.Texture[]): Promise<void> {
  return new Promise((resolve) => {
    let i = 0;
    const step = () => {
      const t = textures[i++];
      if (!t) return resolve();
      const img = t.image as { width?: number } | undefined;
      if (!(t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture && img && (img.width ?? 0) > 0) {
        try {
          renderer.initTexture(t);
        } catch {
          // ignore: it will upload on first use
        }
      }
      requestAnimationFrame(step);
    };
    step();
  });
}
