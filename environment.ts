import * as THREE from 'three';
import { Weather } from './config';
import { cloudNoise } from './textures';
import { clamp, lerp, smoothstep } from './terrain';

const WPARAM: Record<Weather, { cloud: number; rain: number; snow: number; fog: number; dark: number }> = {
  clear: { cloud: 0.12, rain: 0, snow: 0, fog: 0.00042, dark: 0 },
  cloudy: { cloud: 0.7, rain: 0, snow: 0, fog: 0.00075, dark: 0.3 },
  rain: { cloud: 0.9, rain: 0.75, snow: 0, fog: 0.0015, dark: 0.5 },
  storm: { cloud: 1, rain: 1, snow: 0, fog: 0.0022, dark: 0.7 },
  snow: { cloud: 0.85, rain: 0, snow: 1, fog: 0.0022, dark: 0.3 },
  fog: { cloud: 0.6, rain: 0, snow: 0, fog: 0.0052, dark: 0.35 },
};

const SKY_VS = `varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.99999; }`;
const SKY_FS = `varying vec3 vDir;
uniform vec3 uSun; uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uGround; uniform vec3 uCloudCol;
uniform float uNight; uniform float uCloud; uniform float uTime; uniform float uFlash; uniform sampler2D uNoise;
float hash(vec3 p){ p = fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(uHor, uTop, pow(clamp(h,0.0,1.0),0.45));
  col = mix(col, uGround, smoothstep(0.0,-0.12,h));
  float sd = max(dot(d,uSun),0.0);
  float clear = 1.0 - uCloud*0.75;
  col += vec3(1.0,0.75,0.45)*pow(sd,6.0)*0.35*(1.0-uNight)*clear;
  col += vec3(1.0,0.95,0.85)*smoothstep(0.9992,0.9997,sd)*6.0*(1.0-uNight)*clear;
  float md = dot(d,-uSun);
  col += vec3(0.8,0.85,1.0)*smoothstep(0.9993,0.9997,md)*2.5*uNight*clear;
  col += vec3(0.5,0.6,0.9)*pow(max(md,0.0),12.0)*0.12*uNight*clear;
  float st = step(0.9972, hash(floor(d*260.0)));
  col += vec3(st)*uNight*clear*smoothstep(0.02,0.25,h);
  if(h>0.0){
    vec2 uv = d.xz/(h+0.28)*0.55 + vec2(uTime*0.004, uTime*0.0015);
    float n = texture2D(uNoise,uv).r*0.6 + texture2D(uNoise,uv*2.7+0.3).r*0.4;
    float th = mix(0.6,0.25,uCloud);
    float c = smoothstep(th, th+0.22, n)*smoothstep(0.0,0.14,h);
    col = mix(col, uCloudCol, c*(0.5+0.45*uCloud));
  }
  col += vec3(uFlash)*0.8;
  gl_FragColor = vec4(col,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const PART_VS = `uniform float uTime; uniform vec3 uCam; uniform vec3 uVel; uniform float uBox; uniform float uAmt; uniform float uSize; uniform float uSnow;
attribute float aTip; attribute float aSeed; varying float vA;
void main(){
  vec3 p = position*uBox + uVel*uTime;
  vec3 rel = mod(p - uCam, uBox) - uBox*0.5;
  vec3 wp = uCam + rel;
  if(uSnow>0.5){ wp.x += sin(uTime*0.9 + aSeed*40.0)*0.6; wp.z += cos(uTime*0.7 + aSeed*31.0)*0.6; }
  else { wp -= uVel*0.022*aTip; }
  vA = step(aSeed, uAmt) * (1.0 - smoothstep(uBox*0.35, uBox*0.5, length(rel)));
  vec4 mv = viewMatrix*vec4(wp,1.0);
  gl_Position = projectionMatrix*mv;
  gl_PointSize = uSize*(300.0/ -mv.z);
}`;
const PART_FS = `varying float vA; uniform vec3 uCol; uniform float uSnow; uniform float uAlpha;
void main(){
  if(vA<0.01) discard;
  float a = vA*uAlpha;
  if(uSnow>0.5){ vec2 q = gl_PointCoord-0.5; float r = length(q); if(r>0.5) discard; a *= smoothstep(0.5,0.1,r); }
  gl_FragColor = vec4(uCol, a);
}`;

export class Environment {
  scene: THREE.Scene;
  hour = 17.3;
  weather: Weather = 'clear';
  night = 0; wet = 0; snowAmt = 0; rain = 0; snow = 0; cloud = 0.1; dark = 0; fogD = 0.0004;
  sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight;
  sunDir = new THREE.Vector3(0, 1, 0);
  skyMat: THREE.ShaderMaterial;
  dome: THREE.Mesh; envScene = new THREE.Scene(); envDome: THREE.Mesh;
  pmrem: THREE.PMREMGenerator; envTarget: THREE.WebGLRenderTarget | null = null;
  lastEnvHour = -99; lastEnvW = ''; lastEnvT = 0; lastFlash = 0;
  flash = 0; flashT = 5; onThunder?: (d: number) => void;
  rainMat: THREE.ShaderMaterial; snowMat: THREE.ShaderMaterial; rainMesh: THREE.LineSegments; snowMesh: THREE.Points;
  time = 0; fogColor = new THREE.Color();
  speedHour = 24 / 900; // full day in 15 minutes
  freeze = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, quality: string) {
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 500;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.35;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x88aaff, 0x334422, 0.6); scene.add(this.hemi);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VS, fragmentShader: SKY_FS, depthWrite: false, side: THREE.BackSide,
      uniforms: {
        uSun: { value: new THREE.Vector3(0, 1, 0) }, uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uCloudCol: { value: new THREE.Color() }, uNight: { value: 0 }, uCloud: { value: 0.1 }, uTime: { value: 0 }, uFlash: { value: 0 }, uNoise: { value: cloudNoise() },
      },
    });
    const sg = new THREE.SphereGeometry(1, 24, 14);
    this.dome = new THREE.Mesh(sg, this.skyMat); this.dome.scale.setScalar(3000); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    this.envDome = new THREE.Mesh(sg, this.skyMat); this.envDome.scale.setScalar(50); this.envScene.add(this.envDome);
    scene.fog = new THREE.FogExp2(0x9bb8d8, 0.0004);
    scene.environment = null;

    const mk = (n: number, tips: boolean) => {
      const pos: number[] = [], tip: number[] = [], seed: number[] = [];
      for (let i = 0; i < n; i++) {
        const x = Math.random(), y = Math.random(), z = Math.random(), s = Math.random();
        if (tips) { pos.push(x, y, z, x, y, z); tip.push(0, 1); seed.push(s, s); } else { pos.push(x, y, z); tip.push(0); seed.push(s); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
      return g;
    };
    const k = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1;
    const um = (vel: THREE.Vector3, box: number, snow: number, size: number, col: number, alpha: number) => ({
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: vel }, uBox: { value: box }, uAmt: { value: 0 }, uSize: { value: size }, uSnow: { value: snow },
      uCol: { value: new THREE.Color(col) }, uAlpha: { value: alpha },
    });
    this.rainMat = new THREE.ShaderMaterial({ vertexShader: PART_VS, fragmentShader: PART_FS, transparent: true, depthWrite: false, uniforms: um(new THREE.Vector3(-4, -38, -2), 36, 0, 1, 0xbfd0e0, 0.55) });
    this.snowMat = new THREE.ShaderMaterial({ vertexShader: PART_VS, fragmentShader: PART_FS, transparent: true, depthWrite: false, uniforms: um(new THREE.Vector3(-1, -3.2, 0.5), 50, 1, 0.045, 0xffffff, 0.95) });
    this.rainMesh = new THREE.LineSegments(mk(Math.floor(4500 * k), true), this.rainMat); this.rainMesh.frustumCulled = false; this.rainMesh.visible = false;
    this.snowMesh = new THREE.Points(mk(Math.floor(3500 * k), false), this.snowMat); this.snowMesh.frustumCulled = false; this.snowMesh.visible = false;
    scene.add(this.rainMesh, this.snowMesh);
    this.apply(0, true);
  }

  setWeather(w: Weather) { this.weather = w; }
  setHour(h: number) { this.hour = ((h % 24) + 24) % 24; }

  private apply(dt: number, force = false) {
    const wp = WPARAM[this.weather];
    const k = force ? 1 : Math.min(1, dt * 0.35);
    this.cloud = lerp(this.cloud, wp.cloud, k); this.rain = lerp(this.rain, wp.rain, k); this.snow = lerp(this.snow, wp.snow, k);
    this.dark = lerp(this.dark, wp.dark, k); this.fogD = lerp(this.fogD, wp.fog, k);
    const wetT = this.rain > 0.15 ? 1 : this.snow > 0.2 ? 0.55 : 0;
    this.wet = lerp(this.wet, wetT, force ? 1 : dt * (wetT > this.wet ? 0.25 : 0.03));
    const sT = this.snow > 0.2 ? 1 : 0;
    this.snowAmt = clamp(this.snowAmt + (sT > 0.5 ? dt * 0.05 : -dt * 0.012), 0, 1);
    if (force) this.snowAmt = this.weather === 'snow' ? 1 : 0;

    const ang = ((this.hour - 6) / 24) * Math.PI * 2;
    this.sunDir.set(Math.cos(ang) * 0.82, Math.sin(ang), Math.cos(ang) * 0.4 + 0.2).normalize();
    const e = this.sunDir.y;
    const df = smoothstep(-0.08, 0.32, e);
    this.night = 1 - smoothstep(-0.22, 0.04, e);
    const dusk = (1 - smoothstep(0, 0.4, Math.abs(e))) * (1 - this.cloud * 0.5);
    const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
    const top = C(0.004, 0.008, 0.03).lerp(C(0.06, 0.2, 0.62), df).lerp(C(0.12, 0.14, 0.32), dusk * 0.55);
    const hor = C(0.02, 0.035, 0.08).lerp(C(0.45, 0.62, 0.88), df).lerp(C(1.0, 0.42, 0.18), dusk * 0.85);
    const gray = C(0.5, 0.53, 0.58).multiplyScalar(0.12 + 0.88 * df).multiplyScalar(1 - this.dark * 0.45);
    const ov = clamp(this.cloud * 0.85, 0, 0.9);
    top.lerp(gray, ov); hor.lerp(gray.clone().multiplyScalar(1.15), ov);
    const u = this.skyMat.uniforms;
    u.uTop.value.copy(top); u.uHor.value.copy(hor); u.uGround.value.copy(hor).multiplyScalar(0.55);
    u.uSun.value.copy(this.sunDir); u.uNight.value = this.night; u.uCloud.value = this.cloud;
    const cc = C(0.04, 0.045, 0.07).lerp(C(1, 1, 1), df).lerp(C(1, 0.62, 0.42), dusk * 0.6).multiplyScalar(1 - this.dark * 0.55);
    u.uCloudCol.value.copy(cc);
    this.fogColor.copy(hor).lerp(gray, 0.2);
    (this.scene.fog as THREE.FogExp2).color.copy(this.fogColor);
    (this.scene.fog as THREE.FogExp2).density = this.fogD * (1 + this.night * 0.35);

    // lights
    const moon = e < 0.02;
    const sunInt = 3.4 * smoothstep(-0.03, 0.22, e) * (1 - this.dark * 0.8);
    const moonInt = 0.55 * (1 - smoothstep(0.02, -0.18, e) * 0) * smoothstep(0.06, -0.18, e) * (1 - this.dark * 0.5);
    if (moon) { this.sun.color.setRGB(0.55, 0.65, 1); this.sun.intensity = moonInt; } else {
      this.sun.color.setRGB(1, 0.58, 0.32).lerp(C(1, 0.96, 0.9), smoothstep(0.02, 0.45, e)); this.sun.intensity = sunInt;
    }
    this.hemi.color.copy(top).lerp(C(1, 1, 1), 0.35); this.hemi.groundColor.setRGB(0.2, 0.22, 0.18).multiplyScalar(0.3 + df * 0.7);
    this.hemi.intensity = (0.18 + 0.75 * df) * (1 - this.dark * 0.15) + this.night * 0.22 + this.flash * 3;
    this.scene.environmentIntensity = (0.1 + 0.95 * df) * (1 - this.dark * 0.5);

    const wcol = this.weather === 'snow' ? 0xffffff : 0xbfd0e0;
    this.rainMat.uniforms.uCol.value.setHex(wcol);
    const lit = 0.25 + df * 0.75;
    this.rainMat.uniforms.uCol.value.multiplyScalar(lit);
    this.snowMat.uniforms.uCol.value.setRGB(lit, lit, lit);
    this.rainMat.uniforms.uAmt.value = this.rain; this.snowMat.uniforms.uAmt.value = this.snow;
    this.rainMesh.visible = this.rain > 0.02; this.snowMesh.visible = this.snow > 0.02;
  }

  update(dt: number, cam: THREE.Camera, target: THREE.Vector3) {
    this.time += dt;
    if (!this.freeze) this.hour = (this.hour + dt * this.speedHour) % 24;
    // lightning
    if (this.weather === 'storm') {
      this.flashT -= dt;
      if (this.flashT < 0) { this.flash = 1; this.flashT = 4 + Math.random() * 9; this.onThunder?.(0.3 + Math.random() * 2.2); }
    }
    this.flash = Math.max(0, this.flash - dt * 4.5);
    this.skyMat.uniforms.uFlash.value = this.flash * 0.6;
    this.skyMat.uniforms.uTime.value = this.time;
    this.apply(dt);
    this.dome.position.copy(cam.position);
    // sun shadow follow
    const snap = 4;
    const tx = Math.round(target.x / snap) * snap, tz = Math.round(target.z / snap) * snap;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * 200 * (this.sunDir.y > 0.02 ? 1 : -1), Math.abs(this.sunDir.y) * 200 + 20, tz + this.sunDir.z * 200 * (this.sunDir.y > 0.02 ? 1 : -1));
    this.sun.target.updateMatrixWorld();
    for (const m of [this.rainMat, this.snowMat]) { m.uniforms.uTime.value = this.time; m.uniforms.uCam.value.copy(cam.position); }
    // reflections refresh
    this.lastEnvT -= dt;
    let dh = Math.abs(this.hour - this.lastEnvHour); dh = Math.min(dh, 24 - dh);
    if (!this.envTarget || (this.lastEnvT <= 0 && (dh > 0.2 || this.lastEnvW !== this.weather || this.flash > 0.5 !== this.lastFlash > 0.5))) {
      this.refreshEnv();
    }
  }

  refreshEnv() {
    const old = this.envTarget;
    this.envDome.position.set(0, 0, 0);
    this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 128 } as never);
    this.scene.environment = this.envTarget.texture;
    old?.dispose();
    this.lastEnvHour = this.hour; this.lastEnvW = this.weather; this.lastEnvT = 2.5; this.lastFlash = this.flash;
  }

  clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
