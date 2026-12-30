const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, presets } = require('../src/popup');

test('legacy desktops get independent copies of the glass presets', () => {
  const first = normalize({ username: '小鱼' });
  assert.equal(first.popupStyle, 'liquid');
  assert.deepEqual(first.popupEffects, presets);
  first.popupEffects.liquid.blur = 0;
  assert.equal(normalize().popupEffects.liquid.blur, 20);
});

test('saved zero values and separate adjustments round trip for all four styles', () => {
  const popupEffects = {
    liquid: { blur: 0, transparency: 90 },
    frosted: { blur: 31, transparency: 0 },
    clear: { dim: 0 },
    dark: {},
  };
  for (const popupStyle of Object.keys(presets)) {
    const value = { popupStyle, popupEffects };
    assert.deepEqual(normalize(JSON.parse(JSON.stringify(value))), value);
  }
});

test('malformed and partial imported settings are bounded and fall back per property', () => {
  for (const popupStyle of ['__proto__', 'other', ['clear'], null]) {
    assert.equal(normalize({ popupStyle, popupEffects: null }).popupStyle, 'liquid');
  }
  const { popupEffects } = normalize({
    popupEffects: {
      liquid: { blur: 800, transparency: -10, extra: 1 },
      frosted: { blur: '4px', transparency: 36.8 },
      clear: { dim: NaN },
    },
  });
  assert.deepEqual(popupEffects.liquid, { blur: 48, transparency: 0 });
  assert.deepEqual(popupEffects.frosted, { blur: presets.frosted.blur, transparency: 37 });
  assert.deepEqual(popupEffects.clear, presets.clear);
});
