/**
 * Standard circuit symbols for the Electricity symbol cards, drawn on a 160 x 80 grid
 * with the wire along y = 40. Keys match SYMBOLS in scripts/lib/flashcards_cards.py.
 */
import type { ReactElement } from "react"

const wire = (x1: number, x2: number) => <line x1={x1} y1={40} x2={x2} y2={40} />

function arrow(x1: number, y1: number, x2: number, y2: number): ReactElement {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const h = 9
  const p1 = `${x2 - h * Math.cos(a - 0.45)},${y2 - h * Math.sin(a - 0.45)}`
  const p2 = `${x2 - h * Math.cos(a + 0.45)},${y2 - h * Math.sin(a + 0.45)}`
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <polygon className="fill" points={`${x2},${y2} ${p1} ${p2}`} />
    </g>
  )
}

const resistor = <rect x={52} y={30} width={56} height={20} />
const cellPlates = (x: number) => (
  <g>
    <line x1={x} y1={18} x2={x} y2={62} />
    <line x1={x + 12} y1={29} x2={x + 12} y2={51} strokeWidth={7} />
  </g>
)
const meter = (letter: string) => (
  <g>
    {wire(10, 62)}<circle cx={80} cy={40} r={18} />
    <text x={80} y={47} textAnchor="middle">{letter}</text>{wire(98, 150)}
  </g>
)
const diode = (
  <g>
    {wire(10, 66)}<polygon points="66,24 66,56 94,40" />
    <line x1={94} y1={22} x2={94} y2={58} />{wire(94, 150)}
  </g>
)

const SYMBOLS: Record<string, ReactElement> = {
  cell: <g>{wire(10, 72)}{cellPlates(72)}{wire(84, 150)}</g>,
  battery: <g>{wire(10, 50)}{cellPlates(50)}{wire(62, 98)}{cellPlates(98)}{wire(110, 150)}</g>,
  switch: (
    <g>
      {wire(10, 55)}<circle className="fill" cx={55} cy={40} r={3.5} />
      <line x1={55} y1={40} x2={102} y2={20} /><circle className="fill" cx={105} cy={40} r={3.5} />{wire(105, 150)}
    </g>
  ),
  lamp: (
    <g>
      {wire(10, 62)}<circle cx={80} cy={40} r={18} />
      <line x1={67.3} y1={27.3} x2={92.7} y2={52.7} /><line x1={92.7} y1={27.3} x2={67.3} y2={52.7} />{wire(98, 150)}
    </g>
  ),
  resistor: <g>{wire(10, 52)}{resistor}{wire(108, 150)}</g>,
  variable_resistor: <g>{wire(10, 52)}{resistor}{wire(108, 150)}{arrow(48, 64, 114, 16)}</g>,
  ldr: (
    <g>
      {wire(10, 52)}{resistor}{wire(108, 150)}<circle cx={80} cy={40} r={34} />
      {arrow(28, 2, 56, 20)}{arrow(44, -4, 72, 14)}
    </g>
  ),
  thermistor: <g>{wire(10, 52)}{resistor}{wire(108, 150)}<polyline points="38,62 50,62 112,16" /></g>,
  diode,
  led: <g>{diode}{arrow(84, 18, 104, -2)}{arrow(96, 24, 116, 4)}</g>,
  ammeter: meter("A"),
  voltmeter: meter("V"),
  fuse: <g>{wire(10, 52)}<rect x={52} y={32} width={56} height={16} />{wire(52, 108)}{wire(108, 150)}</g>,
  ac_supply: (
    <g>
      {wire(10, 58)}<circle cx={80} cy={40} r={22} />
      <path d="M66 40 C 70 26, 76 26, 80 40 S 90 54, 94 40" />{wire(102, 150)}
    </g>
  ),
}

export default function CircuitSymbol({ name, small = false }: { name: string; small?: boolean }) {
  const symbol = SYMBOLS[name]
  if (!symbol) return null
  return (
    <svg className={`gm-fc-sym${small ? " small" : ""}`} viewBox="0 -8 160 88" role="img" aria-label="circuit symbol">
      {symbol}
    </svg>
  )
}
