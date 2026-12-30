// En los tests (Node) no existe el módulo `cloudflare:workers`: esto imita lo poco que se usa.
export class WorkerEntrypoint<Env = unknown> {
  constructor(
    readonly ctx: unknown,
    readonly env: Env,
  ) {}
}
