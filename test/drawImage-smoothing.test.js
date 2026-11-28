/* eslint-env mocha */

'use strict'

/**
 * Regression tests for smoothed drawImage of a sub-rectangle ("window").
 *
 * A 4x1 strip [red, green, blue, yellow] is drawn through a 2-cell wide window
 * enlarged to 6 pixels. The resampler must only blend colours that belong to the
 * window: edge pixels must not be mixed with the neighbouring cell outside the
 * window (which used to happen because the temp surface used CAIRO_EXTEND_REFLECT
 * while cutting and scaling in one pass).
 */

const assert = require('assert')
const { createCanvas, loadImage } = require('../')

const RED = [0xff, 0x00, 0x00]
const GREEN = [0x00, 0xff, 0x00]
const BLUE = [0x00, 0x00, 0xff]
const YELLOW = [0xff, 0xff, 0x00]

// expected smoothed rows, RGB per column (columns are 0-based)
const EXPECTED = {
  RG: [RED, RED, [0xab, 0x53, 0x00], [0x55, 0xa9, 0x00], GREEN, GREEN],
  GB: [GREEN, GREEN, [0x00, 0xab, 0x53], [0x00, 0x55, 0xa9], BLUE, BLUE],
  BY: [BLUE, BLUE, [0x53, 0x53, 0xab], [0xa9, 0xa9, 0x55], YELLOW, YELLOW]
}

// smoothing disabled: three solid cells of each colour
const EXPECTED_HARD = {
  RG: [RED, RED, RED, GREEN, GREEN, GREEN],
  GB: [GREEN, GREEN, GREEN, BLUE, BLUE, BLUE],
  BY: [BLUE, BLUE, BLUE, YELLOW, YELLOW, YELLOW]
}

function makeStrip () {
  const strip = createCanvas(4, 1)
  const sctx = strip.getContext('2d')
  ;[RED, GREEN, BLUE, YELLOW].forEach(([r, g, b], i) => {
    sctx.fillStyle = `rgb(${r},${g},${b})`
    sctx.fillRect(i, 0, 1, 1)
  })
  return strip
}

// render one window through one of the three routes onto a fresh 6x1 canvas
function render (source, sx, route, smoothing) {
  const out = createCanvas(6, 1)
  const ctx = out.getContext('2d')
  ctx.imageSmoothingEnabled = smoothing

  if (route === 'lens') {
    // camera already pulled back 2x: target width is written as 3, still 6 device px
    ctx.scale(2, 2)
    ctx.drawImage(source, sx, 0, 2, 1, 0, 0, 3, 1)
  } else {
    ctx.drawImage(source, sx, 0, 2, 1, 0, 0, 6, 1)
  }
  return out
}

function rowRGB (canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, 6, 1)
  const row = []
  for (let x = 0; x < 6; x++) {
    const i = x * 4
    row.push([data[i], data[i + 1], data[i + 2]])
    // every one of the six pixels must have all four channels written, alpha full
    assert.strictEqual(data[i + 3], 255, `column ${x} alpha must be 255`)
  }
  return row
}

function assertRow (actual, expected, label) {
  for (let x = 0; x < 6; x++) {
    assert.deepStrictEqual(actual[x], expected[x],
      `${label}: column ${x} expected #${expected[x].map(v => v.toString(16).padStart(2, '0')).join('')} ` +
      `got #${actual[x].map(v => v.toString(16).padStart(2, '0')).join('')}`)
  }
}

describe('Context2d#drawImage() smoothed window does not blend outside pixels', function () {
  let strip
  let stripImage

  before(async function () {
    strip = makeStrip()
    // export the strip to an image file, then lift the same two cells from the image
    stripImage = await loadImage(strip.toBuffer('image/png'))
  })

  const windows = [
    ['RG', 0],
    ['GB', 1],
    ['BY', 2]
  ]
  const routes = [
    ['canvas', () => strip],
    ['image', () => stripImage],
    ['lens', () => strip]
  ]

  for (const [name, sx] of windows) {
    for (const [routeName, getSource] of routes) {
      it(`${name} window via ${routeName} route keeps the blend inside the window`, function () {
        const canvas = render(getSource(), sx, routeName, true)
        assertRow(rowRGB(canvas), EXPECTED[name], `${name}/${routeName}`)
      })
    }
  }

  it('smoothing disabled still gives three solid cells per colour', function () {
    for (const [name, sx] of windows) {
      const canvas = render(strip, sx, 'canvas', false)
      assertRow(rowRGB(canvas), EXPECTED_HARD[name], `${name}/hard`)
    }
  })

  it('leftmost and rightmost pixel of the green-blue window are pure green and pure blue', function () {
    const canvas = render(strip, 1, 'canvas', true)
    const row = rowRGB(canvas)
    assert.deepStrictEqual(row[0], GREEN)
    assert.deepStrictEqual(row[5], BLUE)
  })
})
