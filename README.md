# graphql-input-json-schema

![AI-DECLARATION: auto](https://img.shields.io/badge/䷼%20AI--DECLARATION-auto-ede9fe?labelColor=ede9fe)

> **Status: vibecoded, not reviewed.** Written by Claude, an AI coding agent,
> in an unattended session from a brief; no human has read the code. It has
> unit tests, but its output hasn't been fed to a JSON Schema validator, an
> MCP client or an OpenAPI tool. Details in [AI-DECLARATION.md](AI-DECLARATION.md).

Describes a GraphQL operation's arguments, or any input type, as a
self-contained JSON Schema. Input types are written out in full: no `$ref`,
no `$defs`, so the result can be dropped straight into an MCP tool's
`inputSchema` or an OpenAPI 3.1 parameter or request body. It targets JSON
Schema draft 2020-12, which both accept (it uses only `type`, `anyOf`,
`oneOf`, `enum`, `properties`, `required`, `items`, `default`, `deprecated`
and `description`).

It takes graphql-js types (`graphql` is a peer dependency, 16.9 or later) and
names nothing above them. It doesn't validate requests and doesn't describe
responses.

## Usage

```ts
import { buildSchema } from 'graphql';
import { describeArguments } from 'graphql-input-json-schema';

const schema = buildSchema(`
  scalar Date
  input Range { from: Date! to: Date }
  type Query { events(range: Range!, limit: Int = 20, tag: String): [String!]! }
`);

const events = schema.getQueryType()!.getFields().events!;
describeArguments(events, { scalars: { Date: { type: 'string', format: 'date' } } });
// {
//   type: 'object',
//   properties: {
//     range: {
//       type: 'object',
//       properties: {
//         from: { type: 'string', format: 'date' },
//         to: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] }
//       },
//       required: ['from'],
//       additionalProperties: false
//     },
//     limit: { type: 'integer', default: 20 },
//     tag: { anyOf: [{ type: 'string' }, { type: 'null' }] }
//   },
//   required: ['range'],
//   additionalProperties: false
// }
```

## Interface

- `describeArguments(field, options?)`: the schema of an operation field's
  arguments, an object that accepts exactly them. `field` is a graphql-js
  field (anything with `args`).
- `describeInputType(type, options?)`: the schema of one input type.
- `options.scalars`: JSON Schema by scalar name, for custom scalars. It can
  also override a built-in scalar.
- `RecursiveInputTypeError` (with `.path`): thrown for recursive input types.

## Choices

- **Optional and null.** An argument or input field is `required` when its
  type is non-null and it has no default. A nullable type is written
  `{ anyOf: [schema, { type: 'null' }] }`, since GraphQL accepts an explicit
  `null` there. A non-null type with a default is optional but not nullable.
- **Scalars.** `String`, `ID` are `string`; `Int` is `integer`; `Float` is
  `number`; `Boolean` is `boolean`. (GraphQL also takes an integer for `ID`
  and an integer for `Float`-like text; this doesn't model that: pass an
  override in `scalars` if you want it.) A custom scalar not in `scalars` is
  `{}`, which accepts any value, because the library can't know its wire form;
  it keeps the scalar's description. Pass every custom scalar you care about.
- **Enums** are `{ type: 'string', enum: [names] }`, deprecated values
  included.
- **Lists** are `array`s; item nullability is kept. GraphQL's coercion of a
  single value to a one-item list isn't modelled: the schema asks for an array.
- **Defaults** are written as they travel on the wire (enums by name, input
  objects as plain objects), as `default`.
- **Descriptions.** A member's own description, or its type's, goes in
  `description`; a custom scalar's, enum's or input object's description is
  used when the member has none. Built-in scalar descriptions are left out. A
  deprecated argument or input field gets `deprecated: true` and its reason
  appended to the description.
- **`@oneOf` input objects** are `{ type: 'object', oneOf: [one branch per
  field] }`, each branch requiring its field and allowing no other.
- **Recursive input types** (an input object that contains itself, directly
  or through others) can't be written without references, so they are
  refused with `RecursiveInputTypeError`, naming the path
  (`Ping -> Pong -> Ping`). The same input type used twice side by side is
  fine.

## Tests

```
npm install
npm test        # build, type-check, tests
```

The plan is `C:\agents\solutions\framework-runtime\spec\solution-spec.yaml`,
component `graphql-input-json-schema`.
