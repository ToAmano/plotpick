import { describe, expect, it } from 'vitest'
import { isProjectFileName, parseProject, ProjectError, serializeProject, type ProjectData } from './project.ts'

const sample: ProjectData = {
  image: { name: 'fig2.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
  panels: [
    {
      id: 'p1',
      name: 'a',
      points: { x1: { x: 10, y: 200 }, x2: { x: 300, y: 200 }, y1: { x: 10, y: 200 } },
      values: { x1: '0', x2: '1.0', y1: '', y2: '1e3' },
      logX: false,
      logY: true,
    },
    { id: 'p2', name: 'b', points: {}, values: { x1: '', x2: '', y1: '', y2: '' }, logX: false, logY: false },
  ],
  activePanelId: 'p2',
  series: [
    { id: 'a', name: 'TO', color: 0, points: [{ x: 1, y: 2 }] },
    { id: 'b', name: 'LA, dashed', color: 3, points: [], panelId: 'p2' },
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
    const text = serializeProject(sample).replace('"version":2', '"version":99')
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

  it('版 1（軸の設定が 1 つ）のファイルは、1 つのパネルとして読む', () => {
    const v1 = {
      app: 'plotpick',
      version: 1,
      image: sample.image,
      calibration: { points: { x1: { x: 1, y: 2 } }, values: { x1: '0', x2: '', y1: '', y2: '' }, logX: true, logY: false },
      series: [{ id: 'a', name: 'S', color: 0, points: [] }],
      activeId: 'a',
      excludes: [],
      restrictToAxes: true,
    }
    const p = parseProject(JSON.stringify(v1))
    expect(p.panels).toHaveLength(1)
    expect(p.panels[0]).toMatchObject({ name: 'a', points: { x1: { x: 1, y: 2 } }, logX: true })
    expect(p.activePanelId).toBe(p.panels[0].id)
  })

  it('拡張子で判定する', () => {
    expect(isProjectFileName('fig.plotpick')).toBe(true)
    expect(isProjectFileName('fig.PLOTPICK')).toBe(true)
    expect(isProjectFileName('fig.png')).toBe(false)
  })
})
