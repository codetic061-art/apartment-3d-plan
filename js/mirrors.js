import * as THREE from 'three';
import { ROOMS } from './plan.js';

// Each vanity has one vertical plane in world space. Frame the virtual
// camera exactly at its edges instead of rendering the entire viewport.
export function createMirrors(renderer, scene, camera) {
  const surfaces = [];
  const virtual = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const offset = new THREE.Vector3();
  const lastEye = new THREE.Vector3();
  let active = null;
  let lastRevision = -1, lastRoof;
  let target, reflection;

  function add(mesh, roomKey) {
    const geometry = mesh.geometry;
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    const normal = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, 0);
    const right = new THREE.Vector3().crossVectors(camera.up, normal);
    const room = ROOMS.find(r => r.key === roomKey);
    surfaces.push({ mesh, fallback: mesh.material, center, normal, right, room,
      halfW: Math.hypot(size.x, size.z) / 2, halfH: size.y / 2 });
  }

  function visibleMirror() {
    const eye = camera.position;
    if (eye.y > 2.9) return null;
    for (const m of surfaces) {
      const r = m.room;
      if (eye.x < r.x0 || eye.x > r.x1 || -eye.z < r.n0 || -eye.z > r.n1) continue;
      offset.subVectors(eye, m.center);
      if (offset.dot(m.normal) < 0.08 || offset.lengthSq() > 6.25) continue;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (frustum.intersectsBox(m.mesh.geometry.boundingBox)) return m;
    }
    return null;
  }

  function update(enabled, revision, roof) {
    const m = enabled ? visibleMirror() : null;
    if (active && active !== m) active.mesh.material = active.fallback;
    if (!m) { active = null; return; }
    // Looking around a fixed eye doesn't change the image in the mirror.
    if (active === m && lastEye.distanceToSquared(camera.position) < 0.000025 && revision === lastRevision && roof === lastRoof) return;
    if (!target) {
      const size = renderer.domElement.clientWidth < 640 ? 192 : 320;
      target = new THREE.WebGLRenderTarget(Math.round(size * 0.68), size, {
        type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      });
      target.texture.repeat.x = -1;
      target.texture.offset.x = 1;
      reflection = new THREE.MeshBasicMaterial({ map: target.texture, color: 0xe9f0ef });
    }

    const d = offset.dot(m.normal);
    const x = offset.dot(m.right);
    const y = offset.y;
    virtual.position.copy(camera.position).addScaledVector(m.normal, -2 * d);
    virtual.lookAt(offset.copy(virtual.position).add(m.normal));
    virtual.near = d;
    virtual.far = d + 18;
    virtual.projectionMatrix.makePerspective(x - m.halfW, x + m.halfW, m.halfH - y, -m.halfH - y, virtual.near, virtual.far);
    virtual.projectionMatrixInverse.copy(virtual.projectionMatrix).invert();

    const previous = renderer.getRenderTarget();
    const shadowPending = renderer.shadowMap.needsUpdate;
    m.mesh.visible = false;
    try {
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, virtual);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.needsUpdate = shadowPending;
      m.mesh.visible = true;
    }
    m.mesh.material = reflection;
    active = m;
    lastEye.copy(camera.position);
    lastRevision = revision;
    lastRoof = roof;
  }
  return { add, update };
}
