/** The slow line, in ms: a latency over it reads amber. The Overview/Settings agent wires this to the manager's "Slow path above" setting. */
export const useSlowMs = (): number => 300
