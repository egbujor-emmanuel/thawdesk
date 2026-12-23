import * as THREE from 'three';

const vertex = /* glsl */ `
  attribute float frost;
  varying vec3 vPlace;
  varying vec3 vFacing;
  varying float vFrost;
  void main() {
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    vFacing = normal;
    vFrost = frost;
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D under;
  uniform vec2 size;
  uniform vec3 light;
  uniform vec3 tint;
  uniform float tinted;
  varying vec3 vPlace;
  varying vec3 vFacing;
  varying float vFrost;

  const vec3 SKY = vec3(0.60, 0.86, 0.94);
  const vec3 DEPTHS = vec3(0.03, 0.26, 0.36);

  void main() {
    vec3 n = normalize(vFacing);
    // Each facet shifts what is beneath it, and splits its colours a little.
    vec2 at = vPlace.xy / size;
    vec2 bend = n.xy * size.x * 0.0052 / size;
    vec3 seen = vec3(
      texture2D(under, at - bend * 1.05).r,
      texture2D(under, at - bend).g,
      texture2D(under, at - bend * 0.95).b
    );
    seen = mix(seen, tint, tinted);

    vec3 toLight = normalize(light - vPlace);
    float lit = max(dot(n, toLight), 0.0);
    float glint = pow(max(dot(n, normalize(toLight + vec3(0.0, 0.0, 1.0))), 0.0), 70.0);
    float slope = 1.0 - n.z;
    vec3 sky = mix(DEPTHS, SKY, clamp(n.y * 0.9 + n.x * -0.35 + 0.5, 0.0, 1.0));

    vec3 colour = seen * (0.72 + 0.42 * lit);
    colour = mix(colour, sky, clamp(slope * 1.3 + vFrost * 0.09, 0.0, 0.66) * mix(1.0, 0.35, tinted));
    colour += glint * 0.55;
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Cut ice over `under`. A tint makes it solid, as the disputed part is. */
export function iceMaterial(tint: string | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    uniforms: {
      under: { value: null },
      size: { value: new THREE.Vector2(1, 1) },
      light: { value: new THREE.Vector3(-300, 420, 600) },
      tint: { value: new THREE.Color(tint ?? '#ffffff') },
      tinted: { value: tint ? 0.94 : 0 },
    },
  });
}
