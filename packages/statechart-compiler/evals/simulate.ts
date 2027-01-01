// Offline eval fixtures and the installed MCP server use one virtual clock
// and one first-divergence comparator.
export {
  simulate,
  type Observation,
  type SimulationStep,
} from "../src/runtime/machine/replay/index.js"
