import * as THREE from 'three';
import { U, ADD } from './materials.js';

// Rain streaks fill a box around the camera target and wrap inside it, so a
// fixed set of lines covers an endless map.
export class Rain {
  constructor(scene, n = 1500) {
    const g = new THREE.BufferGeometry(), a = new Float32Array(n * 8); for (let i = 0; i < n; i++) { const r = [Math.random(), Math.random(), Math.random()]; a.set([...r, 0, ...r, 1], i * 8); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('aD', new THREE.BufferAttribute(a, 4));
    this.u = { uTime: U.uTime, uRain: U.uRain, uAt: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(90, 34, 90) } };
    this.m = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, ...ADD,
      vertexShader: `attribute vec4 aD; varying float v; uniform vec3 uAt, uBox; uniform float uTime;
        void main(){ vec3 p = aD.xyz * uBox + vec3(9.0, -58.0, 4.0) * uTime * (0.85 + 0.3 * aD.x); p = mod(p - uAt, uBox) - uBox * vec3(0.5, 0.06, 0.5) + uAt; p -= vec3(9.0, -58.0, 4.0) * 0.03 * aD.w; v = 1.0 - aD.w; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'varying float v; uniform float uRain; void main(){ gl_FragColor = vec4(vec3(0.42,0.52,0.72) * v * uRain * 0.62, 1.0); }' }));
    this.m.frustumCulled = false; this.m.renderOrder = 8; this.m.visible = false; this.on = true; scene.add(this.m);
  }
  update(at, span) { this.m.visible = this.on && U.uRain.value > 0.01; this.u.uAt.value.copy(at); this.u.uBox.value.set(span * 1.9, 34, span * 1.9); }
}
