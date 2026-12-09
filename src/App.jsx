import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  NodeResizer,
  Handle,
  Panel,
  addEdge,
  ConnectionMode,
  MarkerType,
  useReactFlow,
} from '@xyflow/react'
import { makeEmpty, makeSeed, uid } from './seed.js'
import { saveToDrive, loadFromDrive } from './drive.js'

const KEY = 'project-roadmap-v1'
const CLIENT_ID_KEY = 'project-roadmap-gdrive-client-id'
const INK = '#2b2118'
const KINDS = [
  ['step', 'Step'],
  ['milestone', 'Milestone'],
  ['goal', 'Goal'],
]
// Smaller, differently shaped nodes for the things a step needs before it can happen.
const INPUT_KINDS = [
  ['input', 'Input', '▱'],
  ['document', 'Document', '▤'],
  ['resource', 'Resource', '⬭'],
]
const isInput = (kind) => INPUT_KINDS.some(([k]) => k === kind)
const kindLabel = (kind) => [...KINDS, ...INPUT_KINDS].find(([k]) => k === kind)?.[1] ?? 'Step'

const FIT = { padding: { top: '40px', right: '30px', bottom: '80px', left: '270px' } }
const HANDLES = ['top', 'right', 'bottom', 'left'].map((p) => (
  <Handle key={p} id={p[0]} type="source" position={p} />
))

const Ctx = createContext({ owners: [], focusOwner: null, toggleBox: () => {} })

const isValid = (s) =>
  s &&
  Array.isArray(s.owners) &&
  Array.isArray(s.diagrams) &&
  s.diagrams.length > 0 &&
  s.diagrams.every((d) => d.id && Array.isArray(d.nodes) && Array.isArray(d.edges))

const sizeOf = (n) => ({
  w: n.width ?? n.measured?.width ?? (n.type === 'box' ? 520 : 220),
  h: n.height ?? n.measured?.height ?? (n.type === 'box' ? 300 : 90),
})
// Boxes are only one level deep, so a card's canvas position is its box's position plus its own.
const absPos = (n, byId) => {
  const p = n.parentId && byId.get(n.parentId)
  return p ? { x: p.position.x + n.position.x, y: p.position.y + n.position.y } : n.position
}
// React Flow needs a parent to come before its children in the list.
const boxesFirst = (nodes) => [...nodes.filter((n) => n.type === 'box'), ...nodes.filter((n) => n.type !== 'box')]
// Take the cards out of the given boxes without moving them on the canvas.
const release = (nodes, boxIds) => {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return nodes.map((n) => {
    if (!boxIds.has(n.parentId)) return n
    const { parentId, ...rest } = n
    return { ...rest, position: absPos(n, byId) }
  })
}

// Keep only what we own, so runtime-only fields (selection, measurements) never get saved.
const clean = (s) => {
  const diagrams = s.diagrams.map((d) => ({
    id: d.id,
    name: d.name || 'Untitled',
    nodes: boxesFirst(
      d.nodes.map((n) => {
        const { id, position, data } = n
        if (n.type === 'box') {
          const { w, h } = sizeOf(n)
          return { id, type: 'box', position, data, width: w, height: h }
        }
        const inBox = n.parentId && d.nodes.some((b) => b.id === n.parentId && b.type === 'box')
        return inBox ? { id, type: 'step', position, data, parentId: n.parentId } : { id, type: 'step', position, data }
      }),
    ),
    edges: d.edges.map(({ id, source, target, sourceHandle, targetHandle, label }) => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      label,
    })),
  }))
  const activeId = diagrams.some((d) => d.id === s.activeId) ? s.activeId : diagrams[0].id
  return { version: 1, owners: s.owners, activeId, diagrams }
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    if (isValid(s)) return clean(s)
  } catch {
    /* fall through to an empty roadmap */
  }
  return makeEmpty()
}

function StepNode({ data, selected }) {
  const { owners, focusOwner } = useContext(Ctx)
  const owner = owners.find((o) => o.id === data.owner)
  const dim = focusOwner && focusOwner !== data.owner
  if (isInput(data.kind)) {
    return (
      <div
        className={`inp shape-${data.kind}${selected ? ' sel' : ''}${dim ? ' dim' : ''}`}
        style={{ '--c': owner?.color ?? '#9ca3af' }}
        title={[owner?.name, data.desc].filter(Boolean).join(' — ')}
      >
        {HANDLES}
        <div className="inp-body">
          <div className="inp-kind">{kindLabel(data.kind)}</div>
          <div className="inp-title">{data.title || 'Untitled'}</div>
        </div>
      </div>
    )
  }
  return (
    <div
      className={`step kind-${data.kind || 'step'}${selected ? ' sel' : ''}${dim ? ' dim' : ''}`}
      style={{ '--c': owner?.color ?? '#9ca3af' }}
    >
      {HANDLES}
      {data.kind === 'milestone' && <div className="badge">★ Milestone</div>}
      {data.kind === 'goal' && <div className="badge">⚑ Goal</div>}
      <div className="step-owner">{owner?.name ?? 'Unassigned'}</div>
      <div className="step-title">{data.title || 'Untitled step'}</div>
      {data.desc && <div className="step-desc">{data.desc}</div>}
    </div>
  )
}

function BoxNode({ id, data, selected }) {
  const { owners, toggleBox } = useContext(Ctx)
  const style = { '--c': data.color || '#e4572e' }
  if (data.collapsed) {
    const sum = data.summary ?? { steps: 0, inputs: 0, owners: [], marks: [] }
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
    return (
      <div className={`phase${selected ? ' sel' : ''}`} style={style} onDoubleClick={() => toggleBox(id)}>
        {HANDLES}
        <div className="phase-title">{data.title || 'Untitled group'}</div>
        <div className="phase-body">
          <div className="phase-count">
            {plural(sum.steps, 'step')}
            {sum.inputs > 0 && ` · ${plural(sum.inputs, 'input')}`}
          </div>
          <div className="phase-owners">
            {sum.owners.map((oid) => {
              const o = owners.find((x) => x.id === oid)
              return <i key={oid ?? 'none'} title={o?.name ?? 'Unassigned'} style={{ background: o?.color ?? '#9ca3af' }} />
            })}
          </div>
          {sum.marks.map((m, i) => (
            <div key={i} className="phase-mark">
              ★ {m}
            </div>
          ))}
          <button className="nodrag link" onClick={() => toggleBox(id)}>
            Show details ▸
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className={`box${selected ? ' sel' : ''}`} style={style}>
      <NodeResizer isVisible={selected} minWidth={220} minHeight={140} color={INK} />
      <div className="box-title">
        {data.title || 'Untitled group'}
        <button className="nodrag" onClick={() => toggleBox(id)} title="Collapse to a summary card">
          –
        </button>
      </div>
    </div>
  )
}

const nodeTypes = { step: StepNode, box: BoxNode }

export default function App() {
  const [store, setStore] = useState(load)
  const [sel, setSel] = useState({ node: null, edge: null })
  const [focusOwner, setFocusOwner] = useState(null)
  const [editOwners, setEditOwners] = useState(false)
  const [clientId, setClientId] = useState(() => localStorage.getItem(CLIENT_ID_KEY) || '')
  const [status, setStatus] = useState('')
  const fileRef = useRef(null)
  const rf = useReactFlow()

  const active = store.diagrams.find((d) => d.id === store.activeId) ?? store.diagrams[0]

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(clean(store)))
  }, [store])
  useEffect(() => {
    localStorage.setItem(CLIENT_ID_KEY, clientId)
  }, [clientId])
  useEffect(() => {
    if (!status) return
    const t = setTimeout(() => setStatus(''), 4000)
    return () => clearTimeout(t)
  }, [status])

  const updateActive = useCallback(
    (fn) =>
      setStore((s) => {
        const id = (s.diagrams.find((d) => d.id === s.activeId) ?? s.diagrams[0]).id
        return { ...s, diagrams: s.diagrams.map((d) => (d.id === id ? { ...d, ...fn(d) } : d)) }
      }),
    [],
  )

  const onNodesChange = useCallback((ch) => updateActive((d) => ({ nodes: ch.applyTo(d.nodes) })), [updateActive])
  const onEdgesChange = useCallback((ch) => updateActive((d) => ({ edges: ch.applyTo(d.edges) })), [updateActive])
  const onConnect = useCallback(
    (c) => updateActive((d) => ({ edges: addEdge({ ...c, id: uid() }, d.edges) })),
    [updateActive],
  )
  // Dropping a card on a box puts it in that box; dragging it out releases it again.
  const onNodeDragStop = useCallback(
    (_e, _node, dragged) => {
      const ids = new Set(dragged.filter((n) => n.type !== 'box').map((n) => n.id))
      if (!ids.size) return
      updateActive((d) => {
        const byId = new Map(d.nodes.map((n) => [n.id, n]))
        const boxes = d.nodes.filter((n) => n.type === 'box' && !n.data.collapsed)
        let changed = false
        const nodes = d.nodes.map((n) => {
          if (!ids.has(n.id)) return n
          const abs = absPos(n, byId)
          const { w, h } = sizeOf(n)
          const cx = abs.x + w / 2
          const cy = abs.y + h / 2
          const box = boxes.findLast((b) => {
            const s = sizeOf(b)
            return cx >= b.position.x && cx <= b.position.x + s.w && cy >= b.position.y && cy <= b.position.y + s.h
          })
          if (box?.id === n.parentId) return n
          changed = true
          const { parentId, ...rest } = n
          return box
            ? { ...rest, parentId: box.id, position: { x: abs.x - box.position.x, y: abs.y - box.position.y } }
            : { ...rest, position: abs }
        })
        return changed ? { nodes: boxesFirst(nodes) } : {}
      })
    },
    [updateActive],
  )
  // Deleting a box keeps the cards that were inside it.
  const onBeforeDelete = useCallback(
    async ({ nodes, edges }) => {
      const boxIds = new Set(nodes.filter((n) => n.type === 'box').map((n) => n.id))
      if (!boxIds.size) return true
      const keep = new Set(nodes.filter((n) => boxIds.has(n.parentId)).map((n) => n.id))
      updateActive((d) => ({ nodes: release(d.nodes, boxIds) }))
      return {
        nodes: nodes.filter((n) => !keep.has(n.id)),
        edges: edges.filter((e) => !keep.has(e.source) && !keep.has(e.target)),
      }
    },
    [updateActive],
  )
  const onSelectionChange = useCallback(
    ({ nodes, edges }) => setSel({ node: nodes[0]?.id ?? null, edge: nodes[0] ? null : (edges[0]?.id ?? null) }),
    [],
  )

  // What is drawn: collapsed boxes become summary cards, their cards are hidden and any
  // connection that crosses into one is re-routed to the summary card. The saved data is untouched.
  const { nodes, edges } = useMemo(() => {
    const byId = new Map(active.nodes.map((n) => [n.id, n]))
    const collapsed = new Set(active.nodes.filter((n) => n.type === 'box' && n.data.collapsed).map((n) => n.id))
    // Pure overview (everything folded away): line the summary cards up in reading order.
    // This is display only, so the cards are locked and the detailed layout is not disturbed.
    const lineUp = new Map()
    if (collapsed.size > 0 && active.nodes.every((n) => collapsed.has(n.id) || collapsed.has(n.parentId))) {
      active.nodes
        .filter((n) => n.type === 'box')
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
        .forEach((n, i) => lineUp.set(n.id, { x: i * 330, y: 0 }))
    }
    const nodes = active.nodes.map((n) => {
      if (n.type !== 'box') return collapsed.has(n.parentId) ? { ...n, hidden: true } : n
      if (!collapsed.has(n.id)) return { ...n, zIndex: -1 }
      if (lineUp.has(n.id)) n = { ...n, position: lineUp.get(n.id), draggable: false }
      const kids = active.nodes.filter((k) => k.parentId === n.id)
      const steps = kids.filter((k) => !isInput(k.data.kind))
      const summary = {
        steps: steps.length,
        inputs: kids.length - steps.length,
        owners: [...new Set(steps.map((k) => k.data.owner))],
        marks: steps.filter((k) => k.data.kind === 'milestone' || k.data.kind === 'goal').map((k) => k.data.title),
      }
      const { width, height, ...rest } = n
      return { ...rest, data: { ...n.data, summary } }
    })

    const shown = (id) => (collapsed.has(byId.get(id)?.parentId) ? byId.get(id).parentId : id)
    const center = (id) => {
      const n = byId.get(id)
      if (!n) return { x: 0, y: 0 }
      if (collapsed.has(id)) {
        const p = lineUp.get(id) ?? n.position
        return { x: p.x + 120, y: p.y + 60 }
      }
      const p = absPos(n, byId)
      const { w, h } = sizeOf(n)
      return { x: p.x + w / 2, y: p.y + h / 2 }
    }
    const inputIds = new Set(active.nodes.filter((n) => isInput(n.data.kind)).map((n) => n.id))
    const seen = new Set()
    const edges = active.edges.flatMap((e) => {
      const s = shown(e.source)
      const t = shown(e.target)
      let edge = e
      if (s !== e.source || t !== e.target) {
        if (s === t || seen.has(`${s}>${t}`)) return []
        seen.add(`${s}>${t}`)
        const a = center(s)
        const b = center(t)
        const horiz = Math.abs(b.x - a.x) > Math.abs(b.y - a.y)
        const fwd = horiz ? b.x > a.x : b.y > a.y
        edge = {
          id: `${e.id}~`,
          source: s,
          target: t,
          sourceHandle: horiz ? (fwd ? 'r' : 'l') : fwd ? 'b' : 't',
          targetHandle: horiz ? (fwd ? 'l' : 'r') : fwd ? 't' : 'b',
          selectable: false,
          deletable: false,
        }
      }
      const feed = inputIds.has(edge.source)
      return {
        ...edge,
        type: 'smoothstep',
        animated: !feed,
        markerEnd: { type: MarkerType.ArrowClosed, color: INK, width: 16, height: 16 },
        style: feed
          ? { stroke: INK, strokeWidth: 2.5, strokeDasharray: '1 7', strokeLinecap: 'round' }
          : { stroke: INK, strokeWidth: 2.5 },
        labelStyle: { fontFamily: 'inherit', fontSize: 14, fill: INK },
        labelBgStyle: { fill: '#fff8e6', stroke: INK },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
      }
    })
    return { nodes, edges }
  }, [active.nodes, active.edges])

  const refit = useCallback(() => setTimeout(() => rf.fitView({ ...FIT, duration: 300 }), 120), [rf])
  const toggleBox = useCallback(
    (id) => {
      updateActive((d) => ({
        nodes: d.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n)),
      }))
      refit()
    },
    [updateActive, refit],
  )
  const boxCount = active.nodes.filter((n) => n.type === 'box').length
  const allCollapsed = boxCount > 0 && active.nodes.every((n) => n.type !== 'box' || n.data.collapsed)
  const setAllCollapsed = (collapsed) => {
    updateActive((d) => ({
      nodes: d.nodes.map((n) => (n.type === 'box' ? { ...n, data: { ...n.data, collapsed } } : n)),
    }))
    refit()
  }

  const selNode = active.nodes.find((n) => n.id === sel.node)
  const selEdge = active.edges.find((e) => e.id === sel.edge)

  const patchNode = (id, data) =>
    updateActive((d) => ({ nodes: d.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)) }))
  const patchEdge = (id, patch) =>
    updateActive((d) => ({ edges: d.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) }))
  const removeNode = (id) =>
    updateActive((d) => ({
      nodes: release(d.nodes, new Set([id])).filter((n) => n.id !== id),
      edges: d.edges.filter((e) => e.source !== id && e.target !== id),
    }))
  const removeEdge = (id) => updateActive((d) => ({ edges: d.edges.filter((e) => e.id !== id) }))

  const addStep = (kind = 'step') => {
    const p = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    const node = {
      id: uid(),
      type: 'step',
      position: { x: p.x - 105 + Math.random() * 40, y: p.y - 50 + Math.random() * 40 },
      data: { title: `New ${kindLabel(kind).toLowerCase()}`, desc: '', owner: focusOwner ?? store.owners[0]?.id, kind },
    }
    updateActive((d) => ({ nodes: [...d.nodes, node] }))
  }

  const addBox = () => {
    const p = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    const box = {
      id: uid(),
      type: 'box',
      position: { x: p.x - 260, y: p.y - 150 },
      width: 520,
      height: 300,
      data: { title: 'New milestone', color: '#e4572e' },
    }
    updateActive((d) => ({ nodes: boxesFirst([...d.nodes, box]) }))
  }

  /* ---- diagrams ---- */
  const addDiagram = () => {
    const name = window.prompt('Name of the new roadmap', 'New roadmap')
    if (!name) return
    const d = {
      id: uid(),
      name,
      nodes: [
        {
          id: uid(),
          type: 'step',
          position: { x: 0, y: 0 },
          data: { title: 'Initial Engagement', desc: '', owner: store.owners[0]?.id, kind: 'step' },
        },
      ],
      edges: [],
    }
    setStore((s) => ({ ...s, diagrams: [...s.diagrams, d], activeId: d.id }))
  }
  const renameDiagram = () => {
    const name = window.prompt('Rename roadmap', active.name)
    if (name) updateActive(() => ({ name }))
  }
  const duplicateDiagram = () => {
    const map = new Map(active.nodes.map((n) => [n.id, uid()]))
    const copy = {
      id: uid(),
      name: `${active.name} (copy)`,
      nodes: active.nodes.map((n) => ({ ...n, id: map.get(n.id) })),
      edges: active.edges.map((e) => ({ ...e, id: uid(), source: map.get(e.source), target: map.get(e.target) })),
    }
    setStore((s) => ({ ...s, diagrams: [...s.diagrams, copy], activeId: copy.id }))
  }
  const deleteDiagram = () => {
    if (store.diagrams.length < 2) return setStatus('Keep at least one roadmap')
    if (!window.confirm(`Delete "${active.name}"?`)) return
    setStore((s) => {
      const diagrams = s.diagrams.filter((d) => d.id !== active.id)
      return { ...s, diagrams, activeId: diagrams[0].id }
    })
  }

  /* ---- owners ---- */
  const patchOwner = (id, patch) =>
    setStore((s) => ({ ...s, owners: s.owners.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))
  const addOwner = () =>
    setStore((s) => ({ ...s, owners: [...s.owners, { id: uid(), name: 'New owner', color: '#84cc16' }] }))
  const removeOwner = (id) => {
    setStore((s) => ({ ...s, owners: s.owners.filter((o) => o.id !== id) }))
    if (focusOwner === id) setFocusOwner(null)
  }

  /* ---- import / export ---- */
  const replaceAll = (data, source) => {
    if (!isValid(data)) return setStatus(`${source}: not a roadmap file`)
    if (!window.confirm(`Replace everything with the data from ${source}?`)) return
    setStore(clean(data))
    setStatus(`Loaded from ${source}`)
  }
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(clean(store), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `project-roadmap-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importJson = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      replaceAll(JSON.parse(await file.text()), file.name)
    } catch {
      setStatus(`${file.name}: could not read JSON`)
    }
  }
  const isBlank = store.diagrams.every((d) => d.nodes.length === 0)
  const loadSample = () => {
    if (isBlank || window.confirm('Replace everything with the sample roadmaps?')) setStore(makeSeed())
  }
  const clearAll = () => {
    if (window.confirm('Delete every roadmap and start from an empty one?')) setStore(makeEmpty())
  }

  /* ---- google drive (optional) ---- */
  const drive = async (action) => {
    if (!clientId.trim()) return setStatus('Enter a Google OAuth client ID first')
    try {
      if (action === 'save') {
        setStatus('Saving to Google Drive…')
        await saveToDrive(clientId.trim(), clean(store))
        setStatus('Saved to Google Drive')
      } else {
        setStatus('Loading from Google Drive…')
        replaceAll(await loadFromDrive(clientId.trim()), 'Google Drive')
      }
    } catch (err) {
      setStatus(`Google Drive: ${err.message}`)
    }
  }

  const ctx = useMemo(() => ({ owners: store.owners, focusOwner, toggleBox }), [store.owners, focusOwner, toggleBox])
  const ownerColor = (id) => store.owners.find((o) => o.id === id)?.color ?? '#9ca3af'

  return (
    <div className="app">
      <header className="bar">
        <h1>
          Project <span>Roadmap</span>
        </h1>
        <nav className="tabs">
          {store.diagrams.map((d) => (
            <button
              key={d.id}
              className={d.id === active.id ? 'tab on' : 'tab'}
              onClick={() => setStore((s) => ({ ...s, activeId: d.id }))}
              onDoubleClick={renameDiagram}
              title="Double-click to rename"
            >
              {d.name}
            </button>
          ))}
          <button className="tab add" onClick={addDiagram} title="New roadmap">
            +
          </button>
        </nav>
        <div className="actions">
          {boxCount > 0 && (
            <div className="seg" title="Collapse every group into a summary card, or show all the steps">
              <button className={allCollapsed ? 'on' : ''} onClick={() => setAllCollapsed(true)}>
                Overview
              </button>
              <button className={allCollapsed ? '' : 'on'} onClick={() => setAllCollapsed(false)}>
                Detailed
              </button>
            </div>
          )}
          <button onClick={exportJson}>Export</button>
          <button onClick={() => fileRef.current.click()}>Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importJson} />
          <details className="menu">
            <summary>Google Drive</summary>
            <div className="menu-body">
              <label>
                OAuth client ID
                <input
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  spellCheck={false}
                />
              </label>
              <p>
                Optional. Saves everything as <b>project-roadmap.json</b> in your Drive. Needs a Google Cloud OAuth
                client ID (Web application) with this page's address as an authorised JavaScript origin and the
                Drive API enabled.
              </p>
              <div className="row">
                <button onClick={() => drive('save')}>Save to Drive</button>
                <button onClick={() => drive('load')}>Load from Drive</button>
              </div>
            </div>
          </details>
          <details className="menu">
            <summary>More</summary>
            <div className="menu-body">
              <button onClick={renameDiagram}>Rename this roadmap</button>
              <button onClick={duplicateDiagram}>Duplicate this roadmap</button>
              <button onClick={deleteDiagram}>Delete this roadmap</button>
              <button onClick={loadSample}>Load sample</button>
              <button onClick={clearAll}>Clear everything</button>
            </div>
          </details>
        </div>
      </header>

      <main className="canvas">
        <Ctx.Provider value={ctx}>
          <ReactFlow
            key={active.id}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDragStop={onNodeDragStop}
            onBeforeDelete={onBeforeDelete}
            onSelectionChange={onSelectionChange}
            connectionMode={ConnectionMode.Loose}
            connectionLineStyle={{ stroke: INK, strokeWidth: 2.5 }}
            fitView
            fitViewOptions={FIT}
            minZoom={0.2}
            snapToGrid
            snapGrid={[10, 10]}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="#c9b98f" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={(n) => (n.type === 'box' ? 'transparent' : ownerColor(n.data.owner))} nodeStrokeColor={INK} nodeStrokeWidth={3} />

            <Panel position="top-left" className="card legend">
              <div className="card-head">
                <b>Owners</b>
                <button className="link" onClick={() => setEditOwners((v) => !v)}>
                  {editOwners ? 'Done' : 'Edit'}
                </button>
              </div>
              {store.owners.map((o) =>
                editOwners ? (
                  <div key={o.id} className="owner-edit">
                    <input type="color" value={o.color} onChange={(e) => patchOwner(o.id, { color: e.target.value })} />
                    <input value={o.name} onChange={(e) => patchOwner(o.id, { name: e.target.value })} />
                    <button className="link" onClick={() => removeOwner(o.id)} title="Remove owner">
                      ✕
                    </button>
                  </div>
                ) : (
                  <button
                    key={o.id}
                    className={`owner${focusOwner === o.id ? ' on' : ''}${focusOwner && focusOwner !== o.id ? ' off' : ''}`}
                    onClick={() => setFocusOwner((f) => (f === o.id ? null : o.id))}
                  >
                    <i style={{ background: o.color }} />
                    {o.name}
                  </button>
                ),
              )}
              {editOwners ? (
                <button className="link" onClick={addOwner}>
                  + Add owner
                </button>
              ) : (
                <small>Click an owner to highlight their steps.</small>
              )}
            </Panel>

            <Panel position="bottom-center" className="adders">
              <button className="big" onClick={() => addStep('step')}>
                + Add step
              </button>
              {INPUT_KINDS.map(([k, label, icon]) => (
                <button key={k} className="big alt" onClick={() => addStep(k)} title={`Add ${label.toLowerCase()} shape`}>
                  <span>{icon}</span> {label}
                </button>
              ))}
              <button className="big alt" onClick={addBox} title="Add a box to group cards under a milestone">
                <span>▢</span> Group
              </button>
            </Panel>

            {(selNode || selEdge) && (
              <Panel position="top-right" className="card inspector">
                {selNode?.type === 'box' ? (
                  <>
                    <div className="card-head">
                      <b>Group</b>
                      <button className="link danger" onClick={() => removeNode(selNode.id)}>
                        Delete
                      </button>
                    </div>
                    <label>
                      Milestone / phase name
                      <input value={selNode.data.title} onChange={(e) => patchNode(selNode.id, { title: e.target.value })} />
                    </label>
                    <label className="inline">
                      Colour
                      <input
                        type="color"
                        value={selNode.data.color || '#e4572e'}
                        onChange={(e) => patchNode(selNode.id, { color: e.target.value })}
                      />
                    </label>
                    <button className="link" onClick={() => toggleBox(selNode.id)}>
                      {selNode.data.collapsed ? 'Show details ▸' : 'Collapse to summary card'}
                    </button>
                    <small>Drag cards in or out of the box. Deleting the box keeps its cards.</small>
                  </>
                ) : selNode ? (
                  <>
                    <div className="card-head">
                      <b>{kindLabel(selNode.data.kind)}</b>
                      <button className="link danger" onClick={() => removeNode(selNode.id)}>
                        Delete
                      </button>
                    </div>
                    <label>
                      Title
                      <input value={selNode.data.title} onChange={(e) => patchNode(selNode.id, { title: e.target.value })} />
                    </label>
                    <label>
                      Description
                      <textarea
                        rows={4}
                        value={selNode.data.desc}
                        onChange={(e) => patchNode(selNode.id, { desc: e.target.value })}
                      />
                    </label>
                    <label>
                      Owner
                      <select value={selNode.data.owner ?? ''} onChange={(e) => patchNode(selNode.id, { owner: e.target.value })}>
                        <option value="">Unassigned</option>
                        {store.owners.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Type
                      <select value={selNode.data.kind} onChange={(e) => patchNode(selNode.id, { kind: e.target.value })}>
                        <optgroup label="Process">
                          {KINDS.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Inputs">
                          {INPUT_KINDS.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                  </>
                ) : (
                  <>
                    <div className="card-head">
                      <b>Connection</b>
                      <button className="link danger" onClick={() => removeEdge(selEdge.id)}>
                        Delete
                      </button>
                    </div>
                    <label>
                      Label
                      <input
                        value={selEdge.label ?? ''}
                        placeholder="e.g. if approved"
                        onChange={(e) => patchEdge(selEdge.id, { label: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </Panel>
            )}
          </ReactFlow>
        </Ctx.Provider>
        {active.nodes.length === 0 && (
          <div className="empty">
            <b>Empty roadmap</b>
            Add a step below, or open <i>More → Load sample</i> to see an example.
          </div>
        )}
        {status && <div className="toast">{status}</div>}
      </main>
    </div>
  )
}
