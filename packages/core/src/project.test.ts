import { describe, expect, it } from 'vitest'
import { isProjectFileName, parseProject, ProjectError, serializeProject, type ProjectData } from './project.ts'

const sample: ProjectData = {
  image: { name: 'fig2.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
  calibration: {
    points: { x1: { x: 10, y: 200 }, x2: { x: 300, y: 200 }, y1: { x: 10, y: 200 } },
    values: { x1: '0', x2: '1.0', y1: '', y2: '1e3' },
    logX: false,
    logY: true,
  },
  series: [
    { id: 'a', name: 'TO', color: 0, points: [{ x: 1, y: 2 }] },
    { id: 'b', name: 'LA, dashed', color: 3, points: [] },
  ],
  activeId: 'b',
  excludes: [{ x0: 1, y0: 2, x1: 30, y1: 40 }],
  restrictToAxes: false,
}

const errorCode = (f: () => unknown) => {
  try {
    f()
  } catch (e) {
    return e instanceof ProjectError ? e.code : 'other'
  }
  return null
}

describe('project', () => {
  it('保存して読み込むと同じ状態に戻る', () => {
    expect(parseProject(serializeProject(sample))).toEqual(sample)
  })

  it('PlotPick のファイルでなければ notProject', () => {
    expect(errorCode(() => parseProject('not json'))).toBe('notProject')
    expect(errorCode(() => parseProject('{"foo":1}'))).toBe('notProject')
  })

  it('新しいバージョンの形式は newerVersion', () => {
    const text = serializeProject(sample).replace('"version":1', '"version":99')
    expect(errorCode(() => parseProject(text))).toBe('newerVersion')
  })

  it('中身が壊れていれば invalid', () => {
    const broken = JSON.parse(serializeProject(sample))
    broken.series[0].points = [{ x: 'a' }]
    expect(errorCode(() => parseProject(JSON.stringify(broken)))).toBe('invalid')
    const noImage = JSON.parse(serializeProject(sample))
    noImage.image.dataUrl = 'javascript:alert(1)'
    expect(errorCode(() => parseProject(JSON.stringify(noImage)))).toBe('invalid')
  })

  it('選択中の系列が見つからなければ先頭の系列にする', () => {
    const text = serializeProject({ ...sample, activeId: 'zzz' })
    expect(parseProject(text).activeId).toBe('a')
  })

  it('拡張子で判定する', () => {
    expect(isProjectFileName('fig.plotpick')).toBe(true)
    expect(isProjectFileName('fig.PLOTPICK')).toBe(true)
    expect(isProjectFileName('fig.png')).toBe(false)
  })
})
