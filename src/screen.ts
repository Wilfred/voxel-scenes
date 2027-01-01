// A screen reports its size in whole CSS pixels. With a fractional device
// pixel ratio, such as 2.625 on many Android phones, the browser has rounded
// each side, so multiplying back can miss the panel by a pixel or two: a
// 1080 × 2424 panel reports 412 × 924 CSS pixels, or 1081.5 × 2425.5. Panels
// are nearly always a multiple of eight pixels a side, so take the side within
// a CSS pixel of the estimate with the most factors of two, up to eight.
function devicePixels(cssPixels: number, ratio: number): number {
  const estimate = cssPixels * ratio;
  if (Number.isInteger(ratio)) return Math.round(estimate);
  function twos(side: number) {
    return Math.min(3, 31 - Math.clz32(side & -side));
  }
  let best = Math.round(estimate);
  for (let side = Math.ceil(estimate - ratio); side <= estimate + ratio; side++) {
    const closer = Math.abs(side - estimate) < Math.abs(best - estimate);
    if (twos(side) > twos(best) || (twos(side) === twos(best) && closer)) best = side;
  }
  return best;
}

// The screen's width and height in CSS pixels, the way it is held. An iPhone
// reports its upright size even on its side, so order the sides by the
// orientation. Safari before 16.4 has no orientation to read.
export function screenSides(): number[] {
  const sides = [screen.width, screen.height];
  const orientation = (screen as Partial<Screen>).orientation?.type;
  if (!orientation) return sides;
  sides.sort((a, b) => a - b);
  return orientation.startsWith("landscape") ? sides.reverse() : sides;
}

// The screen's size in device pixels.
export function screenSize(): number[] {
  return screenSides().map(side => devicePixels(side, devicePixelRatio));
}
