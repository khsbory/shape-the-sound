import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// The game never uses CatmullRomCurve3. Keep its adapted interpolation code
// out of the distributed build without patching the installed package.
const coreHash = 'd1b39908842386771ba74ea324af1e0e9778f9c3667a95fb2e4bef07038519a7'
const begin = 'function CubicPoly() {'
const end = '/**\n * Interpolations contains spline and Bézier functions internally used by concrete curve classes.'

function cutOnce(source, literal) {
  const at = source.indexOf(literal)
  if (at < 0 || at !== source.lastIndexOf(literal)) {
    throw new Error('The pinned Three.js export or curve registry changed; review the release exclusion.')
  }
  return source.slice(0, at) + source.slice(at + literal.length)
}

export default defineConfig(() => {
  const rewritten = new Set()
  return { plugins: [{
    name: 'exclude-unused-three-curve',
    apply: 'build',
    enforce: 'pre',
    transform(source, id) {
      const path = id.replaceAll('\\', '/').split('?')[0]
      if (!/\/node_modules\/three\/build\/three\.(core|module)\.js$/.test(path)) return
      let code = source.replaceAll('\r\n', '\n')
      if (path.endsWith('/three.core.js')) {
        if (createHash('sha256').update(code).digest('hex') !== coreHash) {
          this.error('Three.js core no longer matches 0.188.0; re-audit the unused-curve exclusion before building.')
        }
        const first = code.indexOf(begin), last = code.indexOf(end)
        if (first < 0 || last <= first || !code.slice(first, last).includes('class CatmullRomCurve3 extends Curve')) {
          this.error('Pinned Three.js curve implementation not found; refusing to build.')
        }
        code = code.slice(0, first) + code.slice(last)
        code = cutOnce(code, '\tCatmullRomCurve3: CatmullRomCurve3,\n')
      }
      code = cutOnce(code, 'CatmullRomCurve3, ')
      rewritten.add(path.endsWith('/three.core.js') ? 'core' : 'module')
      return { code, map: null }
    },
    generateBundle(_options, bundle) {
      if (!rewritten.has('core') || !rewritten.has('module')) this.error('Pinned Three.js build inputs missing; refusing to build.')
      this.emitFile({type: 'asset', fileName: 'LICENSE', source: readFileSync(new URL('./LICENSE', import.meta.url))})
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' && /\b(?:CubicPoly|centripetal|chordal)\b/.test(chunk.code)) {
          this.error(`Unused Three.js curve implementation is still present in ${chunk.fileName}.`)
        }
      }
    },
  }] }
})
