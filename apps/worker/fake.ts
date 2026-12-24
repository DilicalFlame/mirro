/* AI_FAKE=1: fixed answers for tests and work without a network. Never on in the judged deployment. */
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const THEMES: [string, RegExp][] = [['Slow and unstable tooling', /\bci\b|staging|flaky|test|build|deploy|slow|cache|broken|install/i], ['Unclear ownership and scope', /owner|spec|scope|doc|who|sprint|freeze/i], ['What to keep doing', /good|well|works|love|keep|on time|pairing|great|ship/i]]

export async function fake(name: string, input: any, onLength: (n: number) => void): Promise<unknown> {
  const pace = +(process.env.AI_FAKE_MS ?? 1500)
  for (let i = 1; i <= 6; i++) { await wait(pace / 6); onLength(i * 120) }
  if (JSON.stringify(input).includes('FAIL_PLEASE')) throw Object.assign(new Error('fake failure'), {})
  if (name === 'cluster') {
    const bins = new Map<string, string[]>()
    for (const n of input.notes) { const t = THEMES.find(([, r]) => r.test(n.text))?.[0] ?? 'Other'; bins.set(t, [...(bins.get(t) ?? []), n.id]) }
    if (bins.size === 1 && input.notes.length > 5) { const ids = input.notes.map((n: any) => n.id), h = Math.ceil(ids.length / 2); return { themes: [{ title: 'First ideas', note_ids: ids.slice(0, h) }, { title: 'Further ideas', note_ids: ids.slice(h) }] } }
    return { themes: [...bins].map(([title, note_ids]) => ({ title, note_ids })) }
  }
  if (name === 'merge') return { themes: [...new Map((input.themes as any[]).map(t => [t.title, t])).keys()].map(title => ({ title, from: input.themes.filter((t: any) => t.title === title).map((t: any) => t.id) })) }
  if (name === 'diagram') return {
    title: 'URL shortener', direction: 'right', groups: [],
    nodes: [['a', 'Browser', 'client'], ['b', 'Load balancer', 'service'], ['c', 'Shorten API', 'service'], ['d', 'Redirect API', 'service'], ['e', 'Key generator', 'service'], ['f', 'Redis cache', 'store'], ['g', 'Postgres', 'store']].map(([id, label, kind]) => ({ id, label, kind, group: null })),
    edges: [['a', 'b'], ['b', 'c'], ['b', 'd'], ['c', 'e'], ['d', 'f', 'lookup'], ['d', 'g']].map(([from, to, label]) => ({ from, to, label: label ?? null })),
  }
  if (name === 'change') return { add_nodes: [{ id: 'x1', label: 'Click queue', kind: 'queue' }], rename: [], remove: [], add_edges: [{ from: input.nodes[0]?.id ?? 'x1', to: 'x1', label: null }] }
  if (name === 'summary') {
    const notes = input.items.filter((i: any) => i.text), act = notes.filter((i: any) => /cache|freeze|name|fix|add|write|need|no owner/i.test(i.text)).slice(0, 3)
    return { headline: 'The team ships well, and slow tooling costs the most time.', points: notes.slice(0, 3).map((n: any) => n.text.slice(0, 80)), actions: act.map((n: any) => ({ text: n.text.slice(0, 80), owner: /\b(Ana|Ben|Meera|Tariq)\b/.exec(n.text)?.[0] ?? null, due: /\b(Mon|Tues|Wednes|Thurs|Fri)day\b/.exec(n.text)?.[0] ?? null, source_ids: [n.id] })) }
  }
  if (name === 'critique') return { findings: input.items.filter((i: any) => i.text).slice(0, 3).map((i: any, k: number) => ({ object_id: i.id, category: (['single_point_of_failure', 'missing', 'consistency'] as const)[k], text: ['One instance is a single point of failure. How does a second one take over?', 'Nothing here says what happens on failure. Should there be a retry?', 'Two requests could arrive at once. How are collisions caught?'][k] })) }
  throw new Error('no fixed answer for ' + name)
}
