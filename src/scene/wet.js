// @ts-check
import { U } from '../uniforms.js';

/* ================================================================
 * 地面 / 石块潮湿度。无雨雪时直接跳过，保留原始颜色与粗糙度。
 * 必须接在 injectCaustics、injectSurfaceDetail 之后——它们会换成自己的 onBeforeCompile。
 * ================================================================ */

/** @param {any} mat @param {string} key */
export function injectWet(mat, key){
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey = () => `${prevKey}_wet_${key}`;
  mat.onBeforeCompile = (/** @type {any} */ sh, /** @type {any} */ renderer) => {
    prev?.call(mat, sh, renderer);
    sh.uniforms.uWet = U.wet; sh.uniforms.uSnow = U.snow; sh.uniforms.uSnowY = U.snowY;
    sh.fragmentShader = 'uniform float uWet, uSnow, uSnowY;\n'+sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if(uWet > 0.0 || uSnow > 0.001){
          vec3 wetPos = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
          #ifdef FLAT_SHADED
            vec3 wetN = cross(dFdx(wetPos), dFdy(wetPos));
          #else
            vec3 wetN = (vec4(vNormal, 0.0) * viewMatrix).xyz;
          #endif
          float up = wetN.y / max(length(wetN), 1e-6);
          if(uWet > 0.0){
            // 斜投影让竖面也有湿斑。远处只保留坡度造成的积水差。
            vec2 p = (wetPos.xz + wetPos.y * vec2(0.61, -0.83)) * 9.0;
            vec2 i = floor(p), f = smoothstep(vec2(0.0), vec2(1.0), fract(p));
            float patchWet = mix(mix(rand(i), rand(i+vec2(1,0)), f.x),
                                 mix(rand(i+vec2(0,1)), rand(i+vec2(1,1)), f.x), f.y);
            float spots = (patchWet - 0.5) * (1.0 - smoothstep(0.25, 0.85, length(fwidth(p))));
            float pool = smoothstep(0.42, 0.97, up);
            float film = min(uWet, 1.0) * (0.74 + 0.26*pool + 0.20*spots);
            diffuseColor.rgb *= 1.0 - vec3(0.30, 0.26, 0.28) * film;
            roughnessFactor *= 1.0 - (0.42 + 0.09*pool + 0.10*spots) * film;
          }
          #ifndef FLAT_SHADED
          if(uSnow > 0.001){
            float sCover = smoothstep(0.5, 0.88, up) * smoothstep(uSnowY, uSnowY+0.12, wetPos.y) * uSnow;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 1.0), sCover*0.88);
          }
          #endif
        }`);
  };
}
