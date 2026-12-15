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
  uniform float uHdrClamp;
  uniform float uFilter;
  uniform float uSharpen;
  uniform vec2 uAspect;
  varying vec2 vUv;

  vec3 aces( vec3 x ) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp( ( x * ( a * x + b ) ) / ( x * ( c * x + d ) + e ), 0.0, 1.0 );
  }

  vec3 toSrgb( vec3 color ) {
    return mix( color * 12.92, 1.055 * pow( color, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, color ) );
  }

  // NaN e Inf (firefly speculari, raggi intrappolati) non sono colore: un solo
  // valore non finito diventa un puntino bianco/nero e, con più campioni, una
  // macchia. Il confronto con un limite li intercetta entrambi, NaN compreso.
  bool finiteColor( vec3 color ) {
    const float limit = 1000.0;
    return color.r <= limit && color.g <= limit && color.b <= limit &&
      color.r >= -limit && color.g >= -limit && color.b >= -limit;
  }

  vec3 tone( vec3 color ) {
    if ( !finiteColor( color ) ) return vec3( 0.0 );
    color = min( max( color, vec3( 0.0 ) ), vec3( uHdrClamp ) );
    return aces( color * exposure );
  }

  vec3 ldr( sampler2D tex, vec2 uv ) {
    vec3 color = texture2D( tex, uv ).rgb;
    // Seconda passata: il dato è già LDR, si filtra e basta.
    return uInputLdr > 0.5 ? color : tone( color );
  }

  // Vicino già pronto per il confronto: tonemappato e protetto dai non finiti.
  vec3 neighbour( sampler2D tex, vec2 uv ) {
    vec3 raw = texture2D( tex, uv ).rgb;
    if ( !finiteColor( raw ) ) return vec3( 0.0 );
    return uInputLdr > 0.5 ? raw : tone( raw );
  }

  vec4 smartDeNoise( sampler2D tex, vec2 uv, float sigma, float kSigma, float threshold ) {
    float radius = round( kSigma * sigma );
    float radQ = radius * radius;
    float invSigmaQx2 = 0.5 / ( sigma * sigma );
    float invThresholdQx2 = 0.5 / ( threshold * threshold );
    // Il confronto avviene dopo il tonemapping: sul radiance HDR il rumore è
    // fuori scala, ogni vicino batteva exp(-huge) e restava il grano del pixel.
    vec3 rawCenter = texture2D( tex, uv ).rgb;
    bool centerOk = finiteColor( rawCenter );
    vec3 centerSample = centerOk
      ? ( uInputLdr > 0.5 ? rawCenter : tone( rawCenter ) )
      : vec3( 0.0 );
    vec3 accum = vec3( 0.0 );
    float weight = 0.0;
    // Cerchio invece del quadrato: ~80 tap a sigma 2.6, gli stessi del 441
    // del kernel quadro ma un quarto delle letture. Limite fisso sul dy (GLSL
    // ES 1.00 vuole cicli con estremi costanti) e scarto dentro il corpo.
    for ( float dx = -radius; dx <= radius; dx += 1.0 ) {
      float dyLimit = floor( sqrt( max( radQ - dx * dx, 0.0 ) ) );
      for ( float dy = -radius; dy <= radius; dy += 1.0 ) {
        if ( abs( dy ) > dyLimit ) continue;
        vec3 raw = texture2D( tex, uv + vec2( dx, dy ) * invResolution ).rgb;
        // Un campione non finito non contribuisce: prima veniva tonemappato a
        // nero e trascinava con sé il peso del centro.
        if ( !finiteColor( raw ) ) continue;
        vec3 sampleColor = uInputLdr > 0.5 ? raw : tone( raw );
        float distQ = dx * dx + dy * dy;
        // Centro non finito: si pesa solo per distanza, così il buco si riempie
        // con i vicini invece di restare nero.
        vec3 diff = centerOk ? sampleColor - centerSample : vec3( 0.0 );
        float w = exp( -distQ * invSigmaQx2 ) * ( centerOk ? exp( -dot( diff, diff ) * invThresholdQx2 ) : 1.0 );
        accum += sampleColor * w;
        weight += w;
      }
    }
    return vec4( accum / max( weight, 1e-5 ), 1.0 );
  }

  // Curva a S leggera: stacca pareti e ombre senza bruciare le luci.
  vec3 contrast( vec3 color, float amount ) {
    vec3 shaped = color * color * ( 3.0 - 2.0 * color );
    return clamp( mix( color, shaped, amount ), 0.0, 1.0 );
  }

  // Vignettatura da fotografia: tiene l'occhio sul modello, non sul bordo.
  float vignette( vec2 uv, vec2 aspect, float strength ) {
    vec2 point = ( uv - 0.5 ) * vec2( aspect.x / max( aspect.y, 1.0 ), 1.0 );
    float distance = length( point ) / 0.72;
    return 1.0 - strength * smoothstep( 0.30, 1.25, distance );
  }

  vec3 finish( vec3 color ) {
    // Esposizione appena sotto l'unità: la carta tiene il bianco, il modello
    // acquista peso invece di slavarsi. Le ombre prendono un soffio d'inchiostro,
    // il colore del marchio, senza cambiare i materiali.
    vec3 weighted = contrast( color * 0.97, 0.14 );
    float luma = dot( weighted, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 inked = weighted * mix(
      vec3( 0.985, 0.995, 1.03 ),
      vec3( 1.0 ),
      smoothstep( 0.12, 0.65, luma )
    );
    return inked * vignette( vUv, uAspect, 0.10 );
  }

  void main() {
    // uFilter 0: il frame arriva già denoisato da OIDN, serve solo il tonemap.
    vec3 filtered = uFilter > 0.5
      ? smartDeNoise( map, vUv, sigma, kSigma, threshold ).rgb
      : ldr( map, vUv );
    // OIDN toglie il rumore e con esso il contrasto dei dettagli fini: qui si
    // restituisce solo l'alta frequenza mancante, a raggio 1 px perché il
    // rumore è già stato filtrato e un alone largo darebbe bordi sporchi.
    if ( uSharpen > 0.0 ) {
      vec3 around = neighbour( map, vUv + vec2( invResolution.x, 0.0 ) ) +
        neighbour( map, vUv - vec2( invResolution.x, 0.0 ) ) +
        neighbour( map, vUv + vec2( 0.0, invResolution.y ) ) +
        neighbour( map, vUv - vec2( 0.0, invResolution.y ) );
      filtered += uSharpen * ( filtered - around * 0.25 );
    }
    vec3 mapped = uInputLdr > 0.5 ? filtered : toSrgb( filtered );
    gl_FragColor = vec4( finish( mapped ), 1.0 );
  }
`;

export function createDenoiseQuad(hdrClamp = 8) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      invResolution: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      sigma: { value: 5 },
      kSigma: { value: 2.5 },
      // 30% in LDR: media il rumore dei pannelli sui muri, tiene i bordi.
      threshold: { value: 0.3 },
      uInputLdr: { value: 0 },
      // Clamp HDR del tonemap: 8 nella vista F4 (luci interne), 2 nel
      // dossier (path-capture), come prima dell'aumento F4.
      uHdrClamp: { value: hdrClamp },
      // 1 = filtro bilaterale, 0 = frame OIDN già denoisato.
      uFilter: { value: 1 },
      // 0 durante l'accumulo: si accende solo sul frame fermo.
      uSharpen: { value: 0 },
      uAspect: { value: new THREE.Vector2(16, 9) },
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
