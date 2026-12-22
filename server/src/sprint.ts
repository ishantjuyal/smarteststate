import type { Family, Level } from './problems.js'

// Render a problem from its operand indexes. Generate equations backwards
// from an exact integer or half-integer solution, without rounding.
type Operands = (a: number, b: number, c: number) => ReturnType<Family['render']>
function pattern(key: string, level: Level, a: number, b: number, c: number, render: Operands): Family {
  return {
    key: 'sprint-' + key,
    category: 'maths',
    level,
    size: a * b * c,
    render: (n) => render(n % a, Math.floor(n / a) % b, Math.floor(n / (a * b))),
  }
}
function product(a: number, b: number, c: number): ReturnType<Family['render']> {
  const expr = `${a} × ${b} ${c < 0 ? '−' : '+'} ${Math.abs(c)}`
  return [expr + ' = ?', a * b + c, expr, a >= 10 ? b : 1]
}
function equation(a: number, b: number, x: number): ReturnType<Family['render']> {
  const total = a * x + b
  return [`${a}x + ${b} = ${total}. Find x.`, x, `(${total} − ${b}) ÷ ${a}`]
}

export const sprintPatterns = [
  pattern('small', 'E', 8, 8, 18, (i, j, k) => product(i + 2, j + 2, k + 1)),
  pattern('sum', 'E', 80, 40, 9, (i, j, k) => {
    const expr = `${i + 12} + ${j + 8} − ${k + 1}`
    return [expr + ' = ?', i + j + 19 - k, expr]
  }),
  pattern('times', 'M', 80, 8, 20, (i, j, k) => product(i + 10, j + 2, k + 1)),
  pattern('divide', 'M', 40, 8, 19, (i, j, k) => {
    const expr = `${(i + 4) * (j + 2)} ÷ ${j + 2} + ${k + 2}`
    return [expr + ' = ?', i + k + 6, expr]
  }),
  pattern('integer', 'M', 8, 24, 32, (i, j, k) => equation(i + 2, j + 1, k + 2)),
  pattern('subtract', 'H', 80, 7, 20, (i, j, k) => product(i + 12, j + 3, -(k + 1))),
  pattern('half', 'H', 4, 24, 28, (i, j, k) => equation(2 * (i + 1), j + 1, k + 2.5)),
  pattern('brackets', 'H', 45, 16, 8, (i, j, k) => {
    const expr = `(${i + 12} + ${j + 3}) × ${k + 2}`
    return [expr + ' = ?', (i + j + 15) * (k + 2), expr, k + 2]
  }),
]
