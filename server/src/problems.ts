// A family defines a finite grid of inputs. Only render the problems a match needs.
type Problem = [prompt: string, answer: number, working: string, step?: number, maximum?: number]
export type Level = 'E' | 'M' | 'H'
export type Family = {
  key: string
  category: 'maths' | 'logic'
  level: Level
  size: number
  render: (index: number) => Problem
}

function family(
  key: string,
  category: Family['category'],
  level: Level,
  width: number,
  height: number,
  make: (i: number, j: number) => Problem,
): Family {
  return { key, category, level, size: width * height, render: (n) => make(n % width, Math.floor(n / width)) }
}

export const families = [
  family('bus', 'maths', 'E', 46, 9, (i, j) => {
    const fare = i + 5,
      riders = j + 2
    return [
      `A bus ride costs ₹${fare} each. How much for ${riders} people?`,
      fare * riders,
      `${fare} × ${riders}`,
    ]
  }),
  family('change', 'maths', 'E', 80, 10, (i, j) => {
    const cash = (j + 1) * 100,
      cost = cash - i - 10
    return [
      `You pay ₹${cash} for a ₹${cost} ticket. How much change do you get?`,
      cash - cost,
      `${cash} − ${cost}`,
    ]
  }),
  family('overs', 'maths', 'E', 16, 18, (i, j) => {
    const a = i + 2,
      b = j + 2
    return [
      `A batter hits ${a} fours and ${b} sixes. How many runs from these shots?`,
      4 * a + 6 * b,
      `4 × ${a} + 6 × ${b}`,
      2,
    ]
  }),
  family('crowd', 'maths', 'E', 85, 31, (i, j) => {
    const a = 15 + i,
      b = 12 + j
    return [`${a} fans arrive by train and ${b} by bus. How many fans arrive in total?`, a + b, `${a} + ${b}`]
  }),
  family('share', 'maths', 'E', 30, 9, (i, j) => {
    const people = j + 2,
      pieces = i + 6
    return [
      `${pieces * people} sweets are shared equally among ${people} people. How many per person?`,
      pieces,
      `${pieces * people} ÷ ${people}`,
    ]
  }),
  family('off', 'maths', 'M', 48, 9, (i, j) => {
    const price = (i + 3) * 20,
      pct = (j + 1) * 5,
      discount = (i + 3) * (j + 1)
    return [
      `A ₹${price} shirt is ${pct}% off. What is the sale price in rupees?`,
      price - discount,
      `${price} − ${discount}`,
      5,
    ]
  }),
  family('speed', 'maths', 'M', 65, 8, (i, j) => {
    const v = i + 25,
      t = j + 2
    return [
      `A train covers ${v * t} km in ${t} hours. What is its average speed in km/h?`,
      v,
      `${v * t} ÷ ${t}`,
      5,
    ]
  }),
  family('area', 'maths', 'M', 36, 14, (i, j) => {
    const a = i + 15,
      b = j + 2
    return [
      `A rectangular field is ${a} m long and ${b} m wide. What is its area in m²?`,
      a * b,
      `${a} × ${b}`,
      b,
    ]
  }),
  family('runs', 'maths', 'M', 33, 17, (i, j) => {
    const avg = i + 21,
      gap = j + 2
    return [
      `Find the mean of these scores: ${avg - gap}, ${avg + gap + 3}, ${avg - 3}.`,
      avg,
      `${avg * 3} ÷ 3`,
    ]
  }),
  family('fraction', 'maths', 'M', 44, 9, (i, j) => {
    const d = j + 3,
      n = i + 5
    return [
      `A tank holds ${n * d} L. How many litres fill ${d - 1}/${d} of it?`,
      n * (d - 1),
      `${n} × ${d - 1}`,
      d - 1,
    ]
  }),
  family('target', 'maths', 'M', 70, 21, (i, j) => {
    const target = 130 + i,
      need = j + 9
    return [
      `A team needs ${target} runs to win. It has ${target - need} runs. How many more for a tie?`,
      need - 1,
      `${target - 1} − ${target - need}`,
    ]
  }),
  family('ratio', 'maths', 'H', 45, 8, (i, j) => {
    const unit = (i + 2) * 5,
      k = j + 2
    return [
      `Split ₹${unit * (2 * k + 1)} in the ratio ${k} to ${k + 1}. What is the larger share in rupees?`,
      unit * (k + 1),
      `${unit} per part × ${k + 1}`,
      5,
    ]
  }),
  family('coins', 'maths', 'H', 35, 20, (i, j) => {
    const tens = i + 4,
      total = tens + j + 3,
      sum = 5 * (total + tens)
    return [
      `${total} coins of ₹5 and ₹10 are worth ₹${sum}. How many ₹10 coins are there?`,
      tens,
      `(${sum} − 5 × ${total}) ÷ 5`,
    ]
  }),
  family('perimeter', 'maths', 'H', 39, 15, (i, j) => {
    const a = i + 17,
      b = j + 3
    return [
      `A rectangle has perimeter ${2 * (a + b)} cm and width ${b} cm. Find its area in cm².`,
      a * b,
      `(${a + b} − ${b}) × ${b}`,
      b,
    ]
  }),
  family('interest', 'maths', 'H', 60, 10, (i, j) => {
    const n = i + 5,
      rate = j + 3
    return [
      `At ${rate}% simple interest per year, how much interest does ₹${n * 100} earn in 2 years?`,
      n * rate * 2,
      `${n} × ${rate} × 2`,
      rate,
    ]
  }),
  family('equation', 'maths', 'H', 50, 18, (i, j) => {
    const x = i + 7,
      a = j + 3,
      b = j + 12
    return [`Solve for x: ${a} × (x + ${b}) = ${a * (x + b)}.`, x, `${a * (x + b)} ÷ ${a} − ${b}`]
  }),
  family('gap', 'logic', 'E', 50, 14, (i, j) => {
    const a = i + 1,
      b = j + 2
    return [
      `Fill the gap using equal steps: ${a}, ${a + b}, ?, ${a + 3 * b}, ${a + 4 * b}.`,
      a + 2 * b,
      `Add ${b} each time. ${a + b} + ${b}`,
    ]
  }),
  family('line', 'logic', 'E', 33, 23, (i, j) => {
    const left = i + 3,
      right = j + 3
    return [
      `Mira is in a line with ${left} people ahead and ${right} behind. How many people in all?`,
      left + right + 1,
      `Include Mira. ${left} + 1 + ${right}`,
    ]
  }),
  family('mirror', 'logic', 'E', 28, 19, (i, j) => {
    const a = i + 4,
      b = a + j + 2
    return [
      `A pattern repeats every 3 terms. What follows ${a}, ${b}, ${b + 3}, ${a}, ${b}?`,
      b + 3,
      `Repeat the third term. ${b} + 3`,
    ]
  }),
  family('zigzag', 'logic', 'M', 54, 14, (i, j) => {
    const a = i + 3,
      b = j + 4
    return [
      `Two steps alternate. What follows ${a}, ${a + b}, ${a + b - 2}, ${a + 2 * b - 2}, ${a + 2 * b - 4}?`,
      a + 3 * b - 4,
      `Alternate +${b} and −2. ${a + 2 * b - 4} + ${b}`,
    ]
  }),
  family('lift', 'logic', 'M', 30, 23, (i, j) => {
    const floor = i + 4,
      up = j + 7
    return [
      `A lift goes up ${up} floors, then down 5, ending on floor ${floor + up - 5}. Where did it start?`,
      floor,
      `Reverse both moves. ${floor + up - 5} + 5 − ${up}`,
    ]
  }),
  family('seats', 'logic', 'M', 37, 18, (i, j) => {
    const n = i + 22,
      seats = j + 2
    return [
      `Chairs are numbered 1 to ${n}. Count ${seats} chairs from the end. Which number is that?`,
      n - seats + 1,
      `The last chair counts as one. ${n} − ${seats} + 1`,
    ]
  }),
  family('growing', 'logic', 'H', 42, 13, (i, j) => {
    const a = i + 2,
      b = j + 2
    return [
      `The gaps grow by 2. What follows ${a}, ${a + b}, ${a + 2 * b + 2}, ${a + 3 * b + 6}?`,
      a + 4 * b + 12,
      `The next gap is ${b + 6}. ${a + 3 * b + 6} + ${b + 6}`,
      2,
    ]
  }),
  family('cycle', 'logic', 'H', 21, 22, (i, j) => {
    const size = i + 5,
      steps = j + 24
    return [
      `Seats 1 to ${size} go clockwise in a circle. Move ${steps} seats clockwise from 1. Where do you land?`,
      1 + (steps % size),
      `Remove full laps. 1 + (${steps} mod ${size})`,
      1,
      size,
    ]
  }),
  family('ages', 'logic', 'H', 36, 17, (i, j) => {
    const a = i + 7,
      b = j + 2
    return [
      `In ${b} years Ali will be twice as old as Tara. Tara is ${a} now. How old is Ali now?`,
      2 * a + b,
      `2 × (${a} + ${b}) − ${b}`,
    ]
  }),
]
