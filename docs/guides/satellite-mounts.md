# Folder mounts

This version does not configure or walk folder mounts ([ADR-0061](../Archive/adr/0061-remove-folder-mounts.md)).

Index the repo, and any companion units declared in `discovery.json`, as MCP roots, as tool `extraRoots`, or with `stargate-sdd init --extra-roots`. Each companion can have its own `<unit>/.StarGate-SDD/index.sqlite`.

A leftover `<repo>/.StarGate-SDD/mounts.json` is not read and is not deleted. A leftover `units[].mounts` key in `discovery.json` is ignored and does not create a walk.

Static DLL products are ordinary dependencies of the indexed repo. StarGate does not read DLL or IL.

Install and smoke: [`install-from-scratch.md`](./install-from-scratch.md), [`zero-to-operator-test.md`](./zero-to-operator-test.md).
