# Generic LLM provider port (version 2, deferred)

**Status:** Dormant scaffold. [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md). Not an install requirement.

**Architect: DEFER — generic LLM API port is v2; messIA is permanently deprecated; lexical product cut stays the operator surface.**

## Product cut

StarGate-SDD’s operator surface is **lexical search/grep + code-graph neighbors** (six MCP tools: discover, index, search, grep, neighbors, status). `stargate_answer` stays **unlisted**. CallTool returns the ADR-0025 product-cut error and does not generate.

## What is wired

`GenericLlmGenerationPort` (`src/infrastructure/providers/generic-llm-generation-port.ts`) implements `GenerationProvider`. Composition constructs it and `AnswerUseCase` still accepts it. `generate` and `healthCheck` fail closed. They do not call HTTP.

The dormant base URL field is `llmBaseUrl`. The only env name is `STARGATE_LLM_BASE_URL`. This cut stores the value and does not call it.

Version 2 owns the real client: one provider-agnostic HTTP API that can target Anthropic, OpenAI, or another HTTP LLM API. This repository does not choose a vendor, does not store a provider key, and does not ship provider tests.

## What is retired

messIA is permanently deprecated. It is not a target of this port. Do not set `STARGATE_LLM_BASE_URL` for the product cut. Historical messIA HTTP shapes are not a roadmap.

## Operator non-goals

- Do not expect `stargate_answer` in MCP `tools/list`.
- Do not set `STARGATE_LLM_BASE_URL` for the product cut. The port does not call it.
- Do not treat this stub as permission to call a provider from StarGate-SDD.
