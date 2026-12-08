// Keep-out zones panel: boxes no part of the arm may enter. Add, rename,
// enable, delete; the picked zone gets numeric fields here and a gizmo in the
// 3D view (move or resize). The moves themselves are checked in lib/safety.ts.

import { poseCollisions, zoneHitsBase } from '@shared/collision'
import type { Vec3 } from '@shared/kinematics'
import { armView } from '../lib/arm3d'
import { $, emit, esc, on, pref, seg, setPref, statusDegrees } from '../lib/core'
import { confirmDialog, promptText } from '../lib/dialog'
import { addZone, findZone, lib, removeZone, updateZone } from '../lib/library'

let selected: string | null = null

const num = (v: number) => String(Math.round(v))

export function initZones() {
  $('zone-add').addEventListener('click', (e) => {
    e.preventDefault() // a button in the card's head: don't fold the card
    const card = $('zone-card') as HTMLDetailsElement
    card.open = true
    select(addZone().id)
  })

  const tool = pref<'translate' | 'scale'>('zonetool', 'translate')
  seg<'translate' | 'scale'>(
    $('seg-zonetool'),
    [
      ['translate', 'Move'],
      ['scale', 'Resize']
    ],
    tool,
    (v) => {
      setPref('zonetool', v)
      armView().setZoneTool(v)
    }
  )
  armView().setZoneTool(tool)

  $('zlist').addEventListener('click', async (e) => {
    const t = e.target as HTMLElement
    const row = t.closest<HTMLElement>('.zrow')
    const z = row && findZone(row.dataset.id!)
    if (!z) return
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act
    if (act === 'enable') return updateZone(z.id, { enabled: (t as HTMLInputElement).checked })
    if (act === 'rename') {
      const name = await promptText('Rename zone', z.name, 'Rename')
      if (name) updateZone(z.id, { name })
      return
    }
    if (act === 'del') {
      if (await confirmDialog(`Delete the keep-out zone "${z.name}"?`, 'Delete', true)) removeZone(z.id)
      return
    }
    select(selected === z.id ? null : z.id)
  })

  $('zone-edit').addEventListener('change', (e) => {
    const inp = e.target as HTMLInputElement
    const z = selected ? findZone(selected) : null
    const v = Number(inp.value)
    if (!z || inp.value === '' || !Number.isFinite(v)) return render()
    if (inp.dataset.zc) {
      const center = z.center.slice() as Vec3
      center[+inp.dataset.zc] = Math.round(v)
      updateZone(z.id, { center })
    } else if (inp.dataset.zs) {
      const size = z.size.slice() as Vec3
      size[+inp.dataset.zs] = Math.max(5, Math.round(v))
      updateZone(z.id, { size })
    }
  })

  // A folded panel lets go of the zone, so its gizmo doesn't linger in the view
  $('zone-card').addEventListener('toggle', () => {
    if (!($('zone-card') as HTMLDetailsElement).open && selected) select(null)
  })

  on('library', render)
  on('zone', (id) => {
    selected = id
    render()
  })
  on('zoneEdit', render)
  on('status', renderWarning)
  render()
}

function select(id: string | null) {
  selected = id
  armView().selectZone(id)
  emit('zone', id)
}

function render() {
  if (selected && !findZone(selected)) selected = null
  $('zlist').innerHTML = lib.zones
    .map((z) => {
      const dims = `${z.center.map(num).join(', ')} · ${z.size.map(num).join('×')}`
      const base = zoneHitsBase(z)
      return `
      <div class="zrow${z.id === selected ? ' sel' : ''}${z.enabled ? '' : ' off'}" data-id="${z.id}">
        <input type="checkbox" data-act="enable" ${z.enabled ? 'checked' : ''}
          title="${z.enabled ? 'Enabled: moves into it are refused' : 'Disabled: not checked'}" aria-label="Enable ${esc(z.name)}"/>
        <button type="button" class="pname" data-act="rename" title="Rename">${esc(z.name)}</button>
        <span class="zdims" title="Centre X, Y, Z · size, mm">${dims}</span>
        ${base ? '<span class="badge warn" title="It overlaps the robot&rsquo;s base or column">! base</span>' : ''}
        <button type="button" class="btn sm ghost danger-ink" data-act="del" title="Delete">&times;</button>
      </div>`
    })
    .join('')

  const z = selected ? findZone(selected) : null
  $('zone-edit').hidden = !z
  if (z) {
    for (const inp of $('zone-edit').querySelectorAll<HTMLInputElement>('input[data-zc], input[data-zs]')) {
      if (document.activeElement === inp) continue
      inp.value = num(inp.dataset.zc ? z.center[+inp.dataset.zc] : z.size[+inp.dataset.zs!])
    }
  }
  renderWarning()
}

/** Zones the arm can't keep out of: on its base, or around it right now */
function renderWarning() {
  const out: string[] = []
  const on = lib.zones.filter((z) => z.enabled)
  const onBase = on.filter(zoneHitsBase)
  if (onBase.length)
    out.push(
      `${onBase.map((z) => `<b>${esc(z.name)}</b>`).join(', ')} overlaps the robot&rsquo;s base: ` +
        'move it clear, or the arm may not be able to move.'
    )
  const deg = statusDegrees()
  const inside = deg ? poseCollisions(deg, on) : []
  if (inside.length) {
    const names = inside.map((h) => `<b>${esc(findZone(h.zoneId)?.name || '')}</b>`).join(', ')
    out.push(`The arm is inside ${names}: it can only move out of it.`)
  }
  const el = $('zone-warn')
  el.hidden = !out.length
  el.innerHTML = out.join('<br>')
}
