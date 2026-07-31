# Offline DB catalog (ADR-0035 Phase 6)

Export FK graphs **outside** StarGate (e.g. `Invoke-Sqlcmd` → JSON), then place the file at:

```text
<repo>/.StarGate-SDD/db-catalog.json
```

StarGate **only ingests** that JSON during `db` collect — it never opens SQL Server.

Shape (English keys):

```json
{
  "nodes": ["dbo.ClaimFile"],
  "edges": [
    {
      "fromTable": "dbo.AbilityTransmissions",
      "fromColumn": "ECFNum",
      "toTable": "dbo.ClaimFile",
      "toColumn": "ECFNum"
    }
  ]
}
```

Fixture used by unit tests: [`fixtures/ability-claim-fk.json`](./fixtures/ability-claim-fk.json).
