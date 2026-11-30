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
  uniform float uInputLdr;
  uniform float uFilter;
  varying vec2 vUv;

  vec3 aces( vec3 x ) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp( ( x * ( a * x + b ) ) / ( x * ( c * x + d ) + e ), 0.0, 1.0 );
  }

  vec3 toSrgb( vec3 color ) {
    return mix( color * 12.92, 1.055 * pow( color, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, color ) );
  }

  vec3 ldr( sampler2D tex, vec2 uv ) {
    vec3 color = texture2D( tex, uv ).rgb;
    // Seconda passata: il dato è già LDR, si filtra e basta.
    if ( uInputLdr > 0.5 ) return color;
    // NaN/Inf dai campioni speculari e firefly: senza guardia il denoise li
    // propaga come puntini bianchi/neri, che sono esattamente il difetto visto.
    if ( !( color.r == color.r ) || !( color.g == color.g ) || !( color.b == color.b ) ) return vec3( 0.0 );
    color = min( max( color, vec3( 0.0 ) ), vec3( 2.0 ) );
    return aces( color * exposure );
  }

  vec4 smartDeNoise( sampler2D tex, vec2 uv, float sigma, float kSigma, float threshold ) {
    float radius = round( kSigma * sigma );
    float radQ = radius * radius;
    float invSigmaQx2 = 0.5 / ( sigma * sigma );
    float invThresholdQx2 = 0.5 / ( threshold * threshold );
    // Il confronto avviene dopo il tonemapping: sul radiance HDR il rumore è
    // fuori scala, ogni vicino batteva exp(-huge) e restava il grano del pixel.
    vec3 centerSample = ldr( tex, uv );
    vec3 accum = vec3( 0.0 );
    float weight = 0.0;
    // Cerchio invece del quadrato: ~80 tap a sigma 2.6, gli stessi del 441
    // del kernel quadro ma un quarto delle letture. Limite fisso sul dy (GLSL
    // ES 1.00 vuole cicli con estremi costanti) e scarto dentro il corpo.
    for ( float dx = -radius; dx <= radius; dx += 1.0 ) {
      float dyLimit = floor( sqrt( max( radQ - dx * dx, 0.0 ) ) );
      for ( float dy = -radius; dy <= radius; dy += 1.0 ) {
        if ( abs( dy ) > dyLimit ) continue;
        float distQ = dx * dx + dy * dy;
        vec3 sampleColor = ldr( tex, uv + vec2( dx, dy ) * invResolution );
        vec3 diff = sampleColor - centerSample;
        float w = exp( -distQ * invSigmaQx2 ) * exp( -dot( diff, diff ) * invThresholdQx2 );
        accum += sampleColor * w;
        weight += w;
      }
    }
    return vec4( accum / max( weight, 1e-5 ), 1.0 );
  }

  void main() {
    // uFilter 0: il frame arriva già denoisato da OIDN, serve solo il tonemap.
    vec3 filtered = uFilter > 0.5
      ? smartDeNoise( map, vUv, sigma, kSigma, threshold ).rgb
      : ldr( map, vUv );
    gl_FragColor = vec4( uInputLdr > 0.5 ? filtered : toSrgb( filtered ), 1.0 );
  }
`;

export function createDenoiseQuad() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      invResolution: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      sigma: { value: 5 },
      kSigma: { value: 2.5 },
      // 30% in LDR: media il rumore dei pannelli sui muri, tiene i bordi.
      threshold: { value: 0.3 },
      uInputLdr: { value: 0 },
      // 1 = filtro bilaterale, 0 = frame OIDN già denoisato.
      uFilter: { value: 1 },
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
