export const uid = () => crypto.randomUUID().slice(0, 8)

const OWNERS = [
  { id: 'sales', name: 'Sales / BD', color: '#f59e0b' },
  { id: 'pm', name: 'Project Management', color: '#3b82f6' },
  { id: 'client', name: 'Client', color: '#ec4899' },
  { id: 'legal', name: 'Legal / Finance', color: '#64748b' },
  { id: 'dev', name: 'Development', color: '#10b981' },
  { id: 'qa', name: 'QA / Testing', color: '#8b5cf6' },
  { id: 'ops', name: 'DevOps / Infra', color: '#06b6d4' },
  { id: 'partner', name: 'Partner / 3rd Party', color: '#dc2626' },
]

const CLIENT_STEPS = [
  ['Initial Engagement', 'Lead comes in, intro meetings, discovery of the client need.', 'sales'],
  ['Scoping', 'High-level requirements, solution approach and rough sizing.', 'pm', 'step', ['RFP / TOR', 'document', 'client']],
  ['Proposal & Costing', 'Technical + commercial proposal submitted to the client.', 'sales'],
  ['Negotiation', 'Clarifications, revisions, final pricing and terms.', 'sales'],
  ['Award', 'Client issues the notice of award / notice to proceed.', 'client', 'milestone'],
  ['Contract Signing', 'Contract, SOW and payment terms signed by both parties.', 'legal'],
  ['Kickoff', 'Team introduced, timeline, communication plan and scope aligned.', 'pm', 'milestone', ['Signed Contract', 'document', 'legal']],
  ['Requirements Gathering', 'Workshops, process mapping, detailed specs.', 'pm'],
  ['Design & Architecture', 'UI/UX, system design and technical architecture.', 'dev'],
  ['Design Sign-off', 'Client approves the design and specs before the build.', 'client'],
  ['Development', 'Sprints, demos and progress reports.', 'dev', 'step', ['Client Data & Access', 'input', 'client']],
  ['Internal QA', 'Functional, regression, performance and security testing.', 'qa'],
  ['UAT', 'Client tests against acceptance criteria and signs off.', 'client'],
  ['Deployment', 'Production release and go-live.', 'ops', 'milestone', ['Production Servers', 'resource', 'ops']],
  ['Training & Turnover', 'User training, documentation and handover.', 'pm'],
  ['Warranty & Support', 'Bug fixes and support within the warranty period.', 'dev'],
  ['Project Closeout', 'Final acceptance, final billing, lessons learned.', 'legal', 'goal'],
]

const PARTNER_STEPS = [
  ['Partner Engagement', 'Opportunity identified with or through a partner.', 'sales'],
  ['NDA & Teaming Agreement', 'Roles, exclusivity and confidentiality agreed.', 'legal'],
  ['Joint Solutioning', 'Split of scope, who builds what, integration points.', 'partner', 'step', ['RFP / TOR', 'document', 'client']],
  ['Joint Proposal / Bid', 'Combined technical and commercial offer to the end client.', 'sales'],
  ['Award', 'End client awards the project to the prime contractor.', 'client', 'milestone'],
  ['Subcontract / SOW', 'Back-to-back agreement, deliverables and payment terms.', 'legal'],
  ['Joint Kickoff', 'All parties aligned on plan, governance and escalation path.', 'pm', 'milestone', ['Signed Subcontract', 'document', 'legal']],
  ['Integration Planning', 'Interfaces, environments, access and dependencies.', 'pm'],
  ['Partner Deliverables', 'APIs, credentials, sandbox or components from the partner.', 'partner'],
  ['Development', 'Build our scope against the agreed interfaces.', 'dev', 'step', ['API Specs & Sandbox', 'input', 'partner']],
  ['Integration Testing', 'End-to-end testing across our system and the partner side.', 'qa'],
  ['Partner Certification', 'Partner validates and certifies the integration.', 'partner'],
  ['UAT', 'End client tests the complete solution and signs off.', 'client'],
  ['Deployment', 'Coordinated production release and go-live.', 'ops', 'milestone', ['Production Servers', 'resource', 'ops']],
  ['Turnover', 'Training, documentation and support model handover.', 'pm'],
  ['Billing & Revenue Share', 'Milestone billing and settlement with the partner.', 'legal'],
  ['Project Closeout', 'Final acceptance and lessons learned.', 'legal', 'goal'],
]

// Lay the steps out as a winding path: left-to-right, then drop a row and come back.
// A step may carry one input ([title, shape, owner]) which is placed just above it.
const PHASE_COLORS = ['#f59e0b', '#3b82f6', '#10b981', '#8b5cf6', '#e4572e']

// Each row of the path is one phase, drawn as a box that holds that row's cards.
function snake(steps, phases, perRow = 4, dx = 290, dy = 310) {
  const nodes = steps.map(([title, desc, owner, kind = 'step'], i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const x = (row % 2 === 0 ? col : perRow - 1 - col) * dx
    return { id: uid(), type: 'step', position: { x, y: row * dy }, data: { title, desc, owner, kind } }
  })
  const edges = nodes.slice(1).map((n, k) => {
    const row = Math.floor(k / perRow)
    const drop = (k + 1) % perRow === 0
    const ltr = row % 2 === 0
    return {
      id: uid(),
      source: nodes[k].id,
      target: n.id,
      sourceHandle: drop ? 'b' : ltr ? 'r' : 'l',
      targetHandle: drop ? 't' : ltr ? 'l' : 'r',
    }
  })
  const rowOf = new Map(nodes.map((n, i) => [n.id, Math.floor(i / perRow)]))
  steps.forEach(([, , , , input], i) => {
    if (!input) return
    const [title, kind, owner] = input
    const step = nodes[i]
    const node = {
      id: uid(),
      type: 'step',
      position: { x: step.position.x + 30, y: step.position.y - 90 },
      data: { title, desc: '', owner, kind },
    }
    rowOf.set(node.id, Math.floor(i / perRow))
    nodes.push(node)
    edges.push({ id: uid(), source: node.id, target: step.id, sourceHandle: 'b', targetHandle: 't' })
  })
  const boxes = phases.map((title, row) => {
    const inRow = Math.min(perRow, steps.length - row * perRow)
    return {
      id: uid(),
      type: 'box',
      position: { x: -30, y: row * dy - 125 },
      width: (inRow - 1) * dx + 280,
      height: 275,
      data: { title, color: PHASE_COLORS[row % PHASE_COLORS.length] },
    }
  })
  nodes.forEach((n) => {
    const box = boxes[rowOf.get(n.id)]
    if (!box) return
    n.parentId = box.id
    n.position = { x: n.position.x - box.position.x, y: n.position.y - box.position.y }
  })
  return { nodes: [...boxes, ...nodes], edges }
}

// What a first-time visitor gets: one empty roadmap and the default owner colours.
export function makeEmpty() {
  const id = uid()
  return { version: 1, owners: OWNERS, activeId: id, diagrams: [{ id, name: 'My Roadmap', nodes: [], edges: [] }] }
}

export function makeSeed() {
  const diagrams = [
    { id: uid(), name: 'Direct Client', ...snake(CLIENT_STEPS, ['Pre-Sales', 'Award & Kickoff', 'Build', 'Delivery', 'Closeout']) },
    { id: uid(), name: 'With Partner / 3rd Party', ...snake(PARTNER_STEPS, ['Teaming & Bid', 'Award & Kickoff', 'Build & Integrate', 'Delivery', 'Closeout']) },
  ]
  return { version: 1, owners: OWNERS, activeId: diagrams[0].id, diagrams }
}
