import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSchema, GraphQLNonNull, type GraphQLField, type GraphQLInputObjectType, type GraphQLInputType } from 'graphql';
import { describeArguments, describeInputType, RecursiveInputTypeError } from '../src/index.ts';

const schema = buildSchema(`
  scalar Decimal
  scalar Anything
  """How urgent."""
  enum Priority { LOW HIGH }
  input Point { x: Int! y: Int! }
  input Pick @oneOf { id: ID name: String }
  input Loop { next: Loop }
  input Ping { pong: Pong }
  input Pong { ping: Ping }
  type Query {
    scalars(s: String, i: Int!, f: Float, b: Boolean, id: ID!): Int
    custom(price: Decimal!, other: Anything): Int
    enums(p: Priority!, q: Priority): Int
    lists(a: [Int!]!, b: [Int], c: [[String!]]): Int
    nested(at: Point!, maybe: Point): Int
    defaults(n: Int! = 3, p: Priority = HIGH, at: Point = { x: 1, y: 2 }, s: String = "a", z: Int): Int
    docs("Who." who: String!, old: Int @deprecated(reason: "use who"), gone: Int @deprecated): Int
    either(pick: Pick!): Int
    loop(l: Loop): Int
    ping(p: Ping): Int
    none: Int
  }
`);
const query = schema.getQueryType()!.getFields();
const field = (name: string): GraphQLField<unknown, unknown> => query[name]!;
const args = (name: string, options = {}) => describeArguments(field(name), options) as any;
const nullable = (inner: object) => ({ anyOf: [inner, { type: 'null' }] });

test('built-in scalars map to JSON types; nullable ones also accept null', () => {
  assert.deepEqual(args('scalars'), {
    type: 'object',
    properties: {
      s: nullable({ type: 'string' }),
      i: { type: 'integer' },
      f: nullable({ type: 'number' }),
      b: nullable({ type: 'boolean' }),
      id: { type: 'string' },
    },
    required: ['i', 'id'],
    additionalProperties: false,
  });
});

test('a field with no arguments is an empty closed object', () => {
  assert.deepEqual(args('none'), { type: 'object', properties: {}, additionalProperties: false });
});

test('custom scalars come from the caller\'s map; unknown ones accept any value', () => {
  const out = args('custom', { scalars: { Decimal: { type: 'string', pattern: '^-?[0-9]+(\\.[0-9]+)?$' } } });
  assert.deepEqual(out.properties.price, { type: 'string', pattern: '^-?[0-9]+(\\.[0-9]+)?$' });
  assert.deepEqual(out.properties.other, nullable({}));
  assert.deepEqual(args('custom').properties.price, {});
});

test('the scalar map can override a built-in scalar', () => {
  const out = args('scalars', { scalars: { ID: { type: 'string', pattern: '^[0-9a-z]{26}$' } } });
  assert.deepEqual(out.properties.id, { type: 'string', pattern: '^[0-9a-z]{26}$' });
});

test('enums list their values; the type description carries over', () => {
  const out = args('enums');
  assert.deepEqual(out.properties.p, { type: 'string', enum: ['LOW', 'HIGH'], description: 'How urgent.' });
  assert.deepEqual(out.properties.q.anyOf[0], out.properties.p);
});

test('lists nest, and item nullability is kept', () => {
  const out = args('lists');
  assert.deepEqual(out.properties.a, { type: 'array', items: { type: 'integer' } });
  assert.deepEqual(out.properties.b, nullable({ type: 'array', items: nullable({ type: 'integer' }) }));
  assert.deepEqual(out.properties.c.anyOf[0].items.anyOf[0].items, { type: 'string' });
  assert.deepEqual(out.required, ['a']);
});

test('input objects nest in full, with required fields and no references', () => {
  const out = args('nested');
  const point = {
    type: 'object',
    properties: { x: { type: 'integer' }, y: { type: 'integer' } },
    required: ['x', 'y'],
    additionalProperties: false,
  };
  assert.deepEqual(out.properties.at, point);
  assert.deepEqual(out.properties.maybe, nullable(point));
  assert.ok(!/\$ref|\$defs/.test(JSON.stringify(out)));
});

test('defaults are written in wire form and make a non-null argument optional', () => {
  const out = args('defaults');
  assert.equal(out.properties.n.default, 3);
  assert.equal(out.properties.p.anyOf[0].enum.includes('HIGH'), true);
  assert.equal(out.properties.p.default, 'HIGH');
  assert.deepEqual(out.properties.at.default, { x: 1, y: 2 });
  assert.equal(out.properties.s.default, 'a');
  assert.ok(!('default' in out.properties.z));
  assert.equal(out.required, undefined);
});

test('descriptions and deprecation are carried', () => {
  const out = args('docs');
  assert.equal(out.properties.who.description, 'Who.');
  assert.equal(out.properties.old.deprecated, true);
  assert.match(out.properties.old.description, /Deprecated: use who/);
  assert.equal(out.properties.gone.deprecated, true);
  assert.ok(!('deprecated' in out.properties.who));
  assert.deepEqual(out.required, ['who']);
});

test('@oneOf input objects accept exactly one field', () => {
  const pick = args('either').properties.pick;
  assert.equal(pick.type, 'object');
  assert.deepEqual(pick.oneOf, [
    { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
  ]);
});

test('a recursive input type is refused, naming the path', () => {
  assert.throws(() => args('loop'), (e: unknown) => e instanceof RecursiveInputTypeError && e.path.join() === 'Loop,Loop');
  assert.throws(() => args('ping'), /Ping -> Pong -> Ping/);
});

test('describeInputType describes a single type', () => {
  const point = schema.getType('Point') as GraphQLInputObjectType;
  assert.deepEqual(describeInputType(new GraphQLNonNull(point)).required, ['x', 'y']);
  assert.throws(() => describeInputType(schema.getType('Loop') as GraphQLInputType), RecursiveInputTypeError);
});

test('the result is plain JSON', () => {
  const out = args('defaults');
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
});

