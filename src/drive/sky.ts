import * as T from "three";

// Draw at the far plane, so streets and buildings occlude the sky even
// when the camera is inside a carriage. The clouds use one small noise tile.
export function makeSky(horizon: T.Color, sun: T.Vector3, darkness: { value: number }) {
  const values = new Uint8Array(128 * 128);
  let seed = 375;
  for (let i = 0; i < values.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    values[i] = seed >>> 24;
  }
  const noise = new T.DataTexture(values, 128, 128, T.RedFormat);
  noise.magFilter = noise.minFilter = T.LinearFilter;
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.needsUpdate = true;

  const material = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { horizon: { value: horizon }, sun: { value: sun }, darkness, noiseTile: { value: noise } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 horizon, sun;
      uniform float darkness;
      uniform sampler2D noiseTile;
      void main() {
        vec3 dir = normalize(ray);
        float up = max(dir.y, 0.);
        float alignment = max(dot(dir, sun), 0.);
        float sunset = 1. - smoothstep(.01,.28,abs(sun.y));
        vec3 blue = mix(vec3(.086,.355,.72),vec3(.006,.013,.046),darkness);
        vec3 sky = mix(horizon,blue,1.-exp(-up*4.3));
        sky += vec3(1.,.36,.1)*sunset*pow(alignment,6.)*.55;
        vec2 uv = dir.xz * vec2(.021,.036) / (up+.085);
        float n = texture2D(noiseTile,uv).r*.52 + texture2D(noiseTile,uv*2.15).r*.28
          + texture2D(noiseTile,uv*4.3).r*.14 + texture2D(noiseTile,uv*9.).r*.06;
        float mist = smoothstep(.42,.71,n)*smoothstep(.015,.22,up);
        vec3 cloud = mix(vec3(.98,.96,.90),vec3(.046,.068,.11),darkness);
        sky = mix(sky,cloud,mist*.79);
        sky += vec3(1.,.86,.63)*(pow(alignment,52.)*.46 + smoothstep(.99988,.99995,alignment))
          *(1.-darkness)*(1.-mist*.66);
        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new T.Mesh(new T.BoxGeometry(2, 2, 2), material);
  sky.frustumCulled = false;
  sky.renderOrder = 20;
  return sky;
}
