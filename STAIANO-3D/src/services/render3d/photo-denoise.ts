import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/**
 * Filtro di denoise del path tracer: smorzamento edge-aware dei campioni più
 * tonemapping ACES e sRGB, così a 20-40 campioni l'immagine è già leggibile.
 * È lo stesso schema di D5: prima si accumula, poi si ripulisce il rumore.
 */
const FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  uniform float sigma;
  uniform float kSigma;
  uniform float threshold;
  uniform float exposure;
  varying vec2 vUv;

  vec4 smartDeNoise( sampler2D tex, vec2 uv, float sigma, float kSigma, float threshold ) {
    float radius = round( kSigma * sigma );
    float radQ = radius * radius;
    float invSigmaQx2 = 0.5 / ( sigma * sigma );
    float invThresholdQx2 = 0.5 / ( threshold * threshold );
    vec4 centerSample = texture2D( tex, uv );
    vec3 accum = vec3( 0.0 );
    float weight = 0.0;
    for ( float dx = -radius; dx <= radius; dx += 1.0 ) {
      for ( float dy = -radius; dy <= radius; dy += 1.0 ) {
        float distQ = dx * dx + dy * dy;
        if ( distQ > radQ ) continue;
        vec4 sampleColor = texture2D( tex, uv + vec2( dx, dy ) * invResolution );
        vec3 diff = sampleColor.rgb - centerSample.rgb;
        float w = exp( -distQ * invSigmaQx2 ) * exp( -dot( diff, diff ) * invThresholdQx2 );
        accum += sampleColor.rgb * w;
        weight += w;
      }
    }
    return vec4( accum / max( weight, 1e-5 ), centerSample.a );
  }

  vec3 aces( vec3 x ) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp( ( x * ( a * x + b ) ) / ( x * ( c * x + d ) + e ), 0.0, 1.0 );
  }

  vec3 toSrgb( vec3 color ) {
    return mix( color * 12.92, 1.055 * pow( color, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, color ) );
  }

  void main() {
    vec4 filtered = smartDeNoise( map, vUv, sigma, kSigma, threshold );
    gl_FragColor = vec4( toSrgb( aces( filtered.rgb * exposure ) ), 1.0 );
  }
`;

export function createDenoiseQuad() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      invResolution: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      sigma: { value: 4 },
      kSigma: { value: 2.5 },
      threshold: { value: 0.02 },
      exposure: { value: 1.05 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4( position.xy, 0.0, 1.0 );
      }`,
    fragmentShader: FRAGMENT.replace(
      "varying vec2 vUv;",
      "varying vec2 vUv;\n  uniform vec2 invResolution;",
    ),
    depthTest: false,
    depthWrite: false,
  });
  return new FullScreenQuad(material);
}
