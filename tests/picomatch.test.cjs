const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const { globSync } = require('tinyglobby')

const fromTinyglobby = createRequire(require.resolve('tinyglobby'))

for (const [version, load] of [
  ['2.3.2', require],
  ['4.0.4', fromTinyglobby],
]) {
  test(`picomatch ${version} resolves and matches TypeScript files`, () => {
    assert.equal(load('picomatch/package.json').version, version)
    const match = load('picomatch')('src/**/*.ts')
    assert.equal(match('src/entities/frame/model/tree.ts'), true)
    assert.equal(match('src/shared/ui/ResizeHandle.tsx'), false)
  })
}

test('tinyglobby discovers a TypeScript file through its picomatch dependency', () => {
  assert(globSync('src/**/*.ts').includes('src/entities/frame/model/tree.ts'))
})
