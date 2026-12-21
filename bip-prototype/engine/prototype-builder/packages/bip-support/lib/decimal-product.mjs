// A standalone arithmetic primitive. The production plan contract remains closed
// to formulas until the complete generation and storage paths use this safely.
const MAX_INTEGER_DIGITS = 12;
const MAX_INPUT_SCALE = 12;
const MAX_RESULT_SCALE = 12;

function parseDecimal(value) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw new TypeError('请输入有效的十进制数字');
  }
  const negative = value.startsWith('-');
  const [integer, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  if (integer.length > MAX_INTEGER_DIGITS || fraction.length > MAX_INPUT_SCALE) {
    throw new RangeError('输入数值超出支持范围');
  }
  return { coefficient: BigInt(integer + fraction) * (negative ? -1n : 1n), scale: fraction.length };
}

// Accept only exact bounded input; never round or coerce a stored decimal string.
export function validNonnegativeDecimalString(value, scale) {
  if (typeof value !== 'string' || !Number.isInteger(scale) || scale < 0 || scale > MAX_INPUT_SCALE) return false;
  if (value.length > 1 + MAX_INTEGER_DIGITS + (scale ? 1 + scale : 0)) return false;
  try { const decimal = parseDecimal(value); return decimal.coefficient >= 0n && decimal.scale <= scale; }
  catch { return false; }
}

// Returns a fixed-scale decimal string, or rejects when rounding would be needed.
// It never evaluates a formula expression or converts decimal data to Number.
export function exactDecimalProduct(left, right, resultScale) {
  if (!Number.isInteger(resultScale) || resultScale < 0 || resultScale > MAX_RESULT_SCALE) {
    throw new RangeError('小数位数不受支持');
  }
  const a = parseDecimal(left), b = parseDecimal(right);
  let coefficient = a.coefficient * b.coefficient;
  const shift = resultScale - a.scale - b.scale;
  if (shift >= 0) coefficient *= 10n ** BigInt(shift);
  else {
    const divisor = 10n ** BigInt(-shift);
    if (coefficient % divisor !== 0n) throw new RangeError('结果超出精度要求');
    coefficient /= divisor;
  }
  const negative = coefficient < 0n;
  const digits = (negative ? -coefficient : coefficient).toString().padStart(resultScale + 1, '0');
  const integer = resultScale ? digits.slice(0, -resultScale) : digits;
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return `${negative ? '-' : ''}${integer}${resultScale ? '.' + digits.slice(-resultScale) : ''}`;
}

// Experimental nonnegative monetary product: decimal half-up to exactly 2 dp.
export function roundedNonnegativeProduct(left, right) {
  const a = parseDecimal(left), b = parseDecimal(right);
  if (a.coefficient < 0n || b.coefficient < 0n) throw new RangeError('数量和单价不能为负数');
  let result = a.coefficient * b.coefficient;
  const shift = 2 - a.scale - b.scale;
  if (shift >= 0) result *= 10n ** BigInt(shift);
  else { const divisor = 10n ** BigInt(-shift); result = (result + divisor / 2n) / divisor; }
  const digits = result.toString().padStart(3, '0'), integer = digits.slice(0, -2);
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return integer + '.' + digits.slice(-2);
}

// Decimal addition rounds once, after summing aligned integer coefficients.
// Negative half ties are rounded away from zero, the signed half-up convention.
export function roundedDecimalSum(values, resultScale) {
  if (!Array.isArray(values) || !Number.isInteger(resultScale) || resultScale < 0 || resultScale > MAX_RESULT_SCALE) throw new TypeError('求和需要十进制数组及 0–12 位精度');
  const parts = values.map(parseDecimal), scale = Math.max(resultScale, ...parts.map(part => part.scale));
  let total = parts.reduce((sum, part) => sum + part.coefficient * 10n ** BigInt(scale - part.scale), 0n);
  const sign = total < 0n ? -1n : 1n;
  total *= sign;
  if (scale > resultScale) { const divisor = 10n ** BigInt(scale - resultScale); total = (total + divisor / 2n) / divisor; }
  const digits = total.toString().padStart(resultScale + 1, '0'), integer = resultScale ? digits.slice(0, -resultScale) : digits;
  if (integer.length > MAX_INTEGER_DIGITS) throw new RangeError('计算结果超出支持范围');
  return `${sign < 0n && total !== 0n ? '-' : ''}${integer}${resultScale ? '.' + digits.slice(-resultScale) : ''}`;
}
