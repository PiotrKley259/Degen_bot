// Local memory of spawns in flight. ERC-8004 has no lookup by owner, so the
// agent id is kept here between the bot's register() and the record writes,
// in case the service stops in between. Everything else is read from chain.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_PATH = fileURLToPath(new URL('../.data/state.json', import.meta.url))

export type AgentEntry = { agentId: string; tx: string }
type State = { agents: Record<string, AgentEntry> }

export class StateFile {
  constructor(private readonly path = process.env.ENS_STATE_PATH ?? DEFAULT_PATH) {}

  private load(): State {
    if (!existsSync(this.path)) return { agents: {} }
    try {
      const s = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<State>
      return { agents: s.agents ?? {} }
    } catch {
      return { agents: {} }
    }
  }

  /** Agent registered by bot key N, if this service saw it. */
  agent(index: number): AgentEntry | undefined {
    return this.load().agents[String(index)]
  }

  saveAgent(index: number, entry: AgentEntry) {
    const s = this.load()
    s.agents[String(index)] = entry
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(s, null, 2))
    renameSync(tmp, this.path)
  }
}
