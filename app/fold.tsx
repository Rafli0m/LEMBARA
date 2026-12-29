import { memo, type Ref } from 'react'
import type { Leaf } from '@/lib/reader'

export const Paper = memo(function Paper({
  leaf,
  font,
  line,
  family,
  simple = false,
  selectable = false,
}: {
  leaf?: Leaf
  font: number
  line: number
  family?: string
  simple?: boolean
  selectable?: boolean
}) {
  if (!leaf) return null
  if (leaf.image && !simple)
    return (
      <>
        <img
          className={leaf.textOnly ? 'pdf-page pdf-text-page' : 'pdf-page'}
          src={leaf.image}
          alt=""
          draggable={false}
          decoding="async"
        />
        {selectable && leaf.words?.length && leaf.ratio ? (
          <div
            className="words"
            style={{
              width: Math.min(100, leaf.ratio * 144.5) + '%',
              height: Math.min(100, 100 / (leaf.ratio * 1.445)) + '%',
            }}
          >
            {leaf.words.map(([x, y, w, h, text], i) => (
              <span
                key={i}
                style={{
                  top: y * 100 + '%',
                  left: x * 100 + '%',
                  width: w * 100 + '%',
                  height: h * 100 + '%',
                  fontSize: h * 76 + 'cqh',
                }}
              >
                {text + ' '}
              </span>
            ))}
          </div>
        ) : (
          <span className="sr-only">{leaf.text || 'Halaman pindai'}</span>
        )}
      </>
    )
  return (
    <div
      className="prose-page"
      style={{ fontSize: font, lineHeight: line, fontFamily: family || undefined }}
    >
      {leaf.text || <img className="pdf-page" src={leaf.image} alt="Halaman pindai tanpa teks" />}
    </div>
  )
})

// Satu lembar 3D murni GPU (2 sisi depan & belakang) tanpa re-render per frame.
export const TurnLeaf = memo(function TurnLeaf({
  leafRef,
  front,
  back,
  direction,
  single,
  font,
  line,
  family,
}: {
  leafRef?: Ref<HTMLDivElement>
  front: Leaf
  back?: Leaf
  direction: 1 | -1
  single: boolean
  font: number
  line: number
  family?: string
}) {
  return (
    <div
      ref={leafRef}
      className={'turn-leaf ' + (direction > 0 ? 'fwd ' : 'bwd ') + (single ? 'single' : 'dual')}
      aria-hidden="true"
    >
      <div className="turn-face turn-front">
        <div className="turn-inner">
          <Paper leaf={front} font={font} line={line} family={family} />
          <div className="turn-shade front-shade" />
          <div className="turn-sheen" />
        </div>
      </div>
      <div className="turn-face turn-back">
        <div className="turn-inner">
          {back ? (
            <Paper leaf={back} font={font} line={line} family={family} />
          ) : (
            <div className="turn-blank" />
          )}
          <div className="turn-shade back-shade" />
        </div>
      </div>
    </div>
  )
})
