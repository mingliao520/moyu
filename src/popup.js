// Shared by the config reader and the renderer, including legacy and imported desktops.
const popupStyles = (() => {
  const names = { liquid: '液态玻璃', frosted: '磨砂玻璃', clear: '纯透明', dark: '经典深色' };
  const limits = {
    transparency: { label: '玻璃透明度', min: 0, max: 90, unit: '%' },
    blur: { label: '玻璃模糊', min: 0, max: 48, unit: 'px' },
    dim: { label: '桌面压暗', min: 0, max: 85, unit: '%' },
  };
  const presets = {
    liquid: { transparency: 68, blur: 20 },
    frosted: { transparency: 36, blur: 36 },
    clear: { dim: 62 },
    dark: {},
  };

  function normalize({ popupStyle, popupEffects } = {}) {
    const effects = {};
    for (const [style, preset] of Object.entries(presets)) {
      effects[style] = {};
      for (const [key, fallback] of Object.entries(preset)) {
        const value = popupEffects?.[style]?.[key];
        const { min, max } = limits[key];
        effects[style][key] = Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
      }
    }
    return {
      popupStyle: typeof popupStyle === 'string' && Object.hasOwn(names, popupStyle) ? popupStyle : 'liquid',
      popupEffects: effects,
    };
  }
  return { names, limits, presets, normalize };
})();

if (typeof module !== 'undefined') module.exports = popupStyles;
