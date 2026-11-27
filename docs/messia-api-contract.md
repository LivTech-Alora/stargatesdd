# messIA API contract (permanently deprecated)

**Status:** Retired. [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md).

messIA is not the future answer or LLM backend of StarGate-SDD. Do not implement a messIA client. The dormant base URL name is `STARGATE_LLM_BASE_URL` (`llmBaseUrl`); this cut does not call it.

The dormant generation scaffold is a **generic LLM API port** for version 2 (any HTTP provider). It is documented in [`llm-provider-port.md`](./llm-provider-port.md). It is not wired to a live provider. `stargate_answer` stays unlisted.

Historical messIA HTTP shapes are not a roadmap and are not an install requirement. Operator install stays [`guides/install-from-scratch.md`](./guides/install-from-scratch.md).
