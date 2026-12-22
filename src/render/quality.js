// Graphics presets. `auto` starts from what the device looks like and steps
// down only if it cannot hold the frame rate.
export const PRESETS = {
  low: { res: 0.7, shadows: 0, reflect: false, shade: false, bloom: false, lens: false, rain: false, particles: 0.35 },
  medium: { res: 0.85, shadows: 1, reflect: false, shade: false, bloom: true, lens: true, rain: true, particles: 0.7 },
  high: { res: 1, shadows: 2, reflect: true, shade: true, bloom: true, lens: true, rain: true, particles: 1 },
  ultra: { res: 1.3, shadows: 3, reflect: true, shade: true, bloom: true, lens: true, rain: true, particles: 1 },
};
export const KEYS = Object.keys(PRESETS.high);
const H = PRESETS.high, M = PRESETS.medium, L = PRESETS.low;
const STEPS = [H, { ...H, res: 0.88 }, { ...H, res: 0.76 }, { ...H, res: 0.76, shade: false, shadows: 1 }, { ...M, res: 0.8 }, { ...M, res: 0.66, shadows: 0 }, L, { ...L, res: 0.5 }];
export const AUTO_LAST = STEPS.length - 1;

export function autoStart(renderer) {
  const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), name = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|basic render/i.test(name)) return 6;
  if (matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4) return 4;
  if (/intel|uhd graphics|iris|adreno|mali|radeon\(tm\) (vega|graphics)/i.test(name)) return 2;
  return 0;
}
export const resolve = (set, step) => (set.gfx === 'auto' ? STEPS[step] : set.gfx === 'custom' ? { ...PRESETS.high, ...set.custom } : PRESETS[set.gfx] || PRESETS.high);
