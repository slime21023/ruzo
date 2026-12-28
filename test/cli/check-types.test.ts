import { expect, it } from 'vitest'
import { parseTypeErrors } from '../../src/cli/dev/check-types.ts'

it('finds nothing in the output of a successful check', () => {
  expect(parseTypeErrors('')).toEqual([])
})

it('reads the location and message of each error, with either line ending', () => {
  expect(parseTypeErrors("a (1).ts(2,3): error TS2304: Cannot find name 'x'.\r\nsrc/b.ts(4,5): error TS1109: Expression expected.\r\n")).toEqual([
    { title: 'TS2304', summary: "Cannot find name 'x'.", location: { file: 'a (1).ts', line: 2, column: 3 } },
    { title: 'TS1109', summary: 'Expression expected.', location: { file: 'src/b.ts', line: 4, column: 5 } },
  ])
})

it('puts the deepest reason first, with the properties that lead to it', () => {
  const lines = [
    "Type 'A' is not assignable to type 'B'.",
    "  Types of property 'show' are incompatible.",
    "    Types of property 'id' are incompatible.",
    "      Type 'number' is not assignable to type 'string'.",
  ]
  expect(parseTypeErrors(`app.ts(9,18): error TS2322: ${lines.join('\n')}\n`)).toEqual([{
    title: 'TS2322',
    summary: "show › id: Type 'number' is not assignable to type 'string'.",
    details: lines.join('\n'),
    location: { file: 'app.ts', line: 9, column: 18 },
  }])
})

it('keeps errors that belong to no file', () => {
  expect(parseTypeErrors("error TS18003: No inputs were found in config file 'tsconfig.json'.")).toEqual([
    { title: 'TS18003', summary: "No inputs were found in config file 'tsconfig.json'." },
  ])
})
