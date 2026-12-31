/** Coarse contact occlusion for cushion seams, trim and surface props.
 * A uniform sample pair on opposite sides cancels the slope of a flat plane.
 * Distances are reconstructed in metres, so details keep their size on resize.
 * No normal prepass, temporal history or extra colour target. */
export const contactFilter = `
  uniform sampler2D loftDepth;
  uniform vec4 loftLens;
  uniform bool loftCorners;
  float loftZ(vec2 uv) {
    return loftLens.x/(loftLens.y-texture2D(loftDepth,uv).r);
  }
  float loftHorizon(vec2 uv, float eye, float radius) {
    float z=eye-loftZ(uv);
    // A depth step larger than this pair's radius usually crosses a silhouette.
    // Reject far samples before they draw a dark copy of the object on the wall.
    float weight=1.-smoothstep(.61*radius,1.94*radius,abs(z));
    return z*inversesqrt(radius*radius+z*z)*weight;
  }
  float loftPair(vec2 offset, float eye, float radius) {
    vec2 d=offset*loftLens.zw*radius/eye;
    float horizon=loftHorizon(coord+d,eye,radius)+loftHorizon(coord-d,eye,radius);
    return clamp(horizon-.064,0.,1.);
  }
  float loftCreases(){
    float eye=loftZ(coord);
    if(eye>11.||eye<.11)return 1.;
    // Stable sub-pixel pattern instead of four equally spaced offset contours.
    float phase=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float spread=.54+.53*phase;
    float sum=loftPair(vec2(.956,.292),eye,.021*spread)+loftPair(vec2(-.292,.956),eye,.029*spread)
      +loftPair(vec2(.847,-.531),eye,.044*spread)+loftPair(vec2(.531,.847),eye,.057*spread);
    return 1.-min(.34,sum*.141);
  }
`
