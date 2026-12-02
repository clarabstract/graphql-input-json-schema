import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { buildSchema, GraphQLNonNull, type GraphQLField, type GraphQLInputObjectType, type GraphQLInputType } from 'graphql';
import { describeArguments, describeInputType, RecursiveInputTypeError } from '../src/index.ts';

const schema = buildSchema(`
  scalar Decimal
  scalar JSON
  """How urgent."""
  enum Priority { LOW HIGH }
  input Point { x: Int! y: Int! }
  input Pick @oneOf { id: ID name: String }
  input Loop { next: Loop }
  input Ping { pong: Pong }
  input Pong { ping: Ping }
  type Query {
    scalars(s: String, i: Int!, f: Float, b: Boolean, id: ID!): Int
    custom(price: Decimal!, other: JSON): Int
    jsonDefault(j: JSON = { a: [1] }): Int
    idDefault(id: ID = "123", ids: [ID!] = ["1"]): Int
    listDefault(l: [Int] = 7, e: [Priority] = HIGH): Int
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
const noScalars = { scalars: { Decimal: {}, JSON: {} } };
const args = (name: string, options: object = noScalars) => describeArguments(field(name), options) as any;
const int = { minimum: -2147483648, maximum: 2147483647 };
const nullable = (inner: object) => ({ anyOf: [inner, { type: 'null' }] });

test('built-in scalars map to JSON types; nullable ones also accept null', () => {
  assert.deepEqual(args('scalars'), {
    type: 'object',
    properties: {
      s: nullable({ type: 'string' }),
      i: { type: 'integer', minimum: -2147483648, maximum: 2147483647 },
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

test('custom scalars come from the caller\'s map; one that is missing is an error naming it', () => {
  const scalars = { Decimal: { type: 'string', pattern: '^-?[0-9]+(\\.[0-9]+)?$' }, JSON: {} };
  const out = args('custom', { scalars });
  assert.deepEqual(out.properties.price, scalars.Decimal);
  assert.deepEqual(out.properties.other, nullable({}));
  assert.throws(() => describeArguments(field('custom')), /scalar Decimal/);
  assert.throws(() => args('custom', { scalars: { Decimal: {}, Json: {} } }), /scalar JSON/);
});

test('results share nothing with each other or with the scalars map', () => {
  const scalars = { Decimal: { type: 'string' }, JSON: {} };
  const first = args('custom', { scalars });
  first.properties.price.type = 'changed';
  first.properties.other.anyOf[0].extra = true;
  assert.deepEqual(scalars, { Decimal: { type: 'string' }, JSON: {} });
  assert.deepEqual(args('custom', { scalars }).properties.price, { type: 'string' });
  args('scalars').properties.i.maximum = 1;
  assert.equal(args('scalars').properties.i.maximum, 2147483647);
});

test('Int is bounded to 32 bits', () => {
  assert.equal(args('scalars').properties.i.minimum, -2147483648);
  assert.equal(args('scalars').properties.i.maximum, 2147483647);
});

test('an object default for a custom scalar is carried as is', () => {
  assert.deepEqual(args('jsonDefault', { scalars: { JSON: {} } }).properties.j.default, { a: [1] });
});

test('an ID default is a string, in lists too', () => {
  const out = args('idDefault');
  assert.strictEqual(out.properties.id.default, '123');
  assert.deepEqual(out.properties.ids.default, ['1']);
});

test('a list default written as one value is a list', () => {
  const out = args('listDefault');
  assert.deepEqual(out.properties.l.default, [7]);
  assert.deepEqual(out.properties.e.default, ['HIGH']);
});

test('the output compiles in a strict 2020-12 validator and accepts and refuses what GraphQL does', () => {
  const out = args('nested');
  const all = { type: 'object', properties: { ...out.properties, ...args('either').properties, ...args('lists').properties, ...args('enums').properties }, required: ['at', 'pick', 'a', 'p'] };
  const validate = new Ajv2020({ strict: true }).compile(all);
  const good = { at: { x: 1, y: 2 }, maybe: null, pick: { id: 'a' }, a: [1], b: [null], p: 'LOW' };
  assert.equal(validate(good), true);
  assert.equal(validate({ ...good, at: { x: 1 } }), false); // x and y are required
  assert.equal(validate({ ...good, at: { x: 1, y: 2, z: 3 } }), false); // no extra fields
  assert.equal(validate({ ...good, pick: { id: 'a', name: 'b' } }), false); // exactly one
  assert.equal(validate({ ...good, pick: { id: null } }), false); // never null
  assert.equal(validate({ ...good, a: [null] }), false); // non-null items
  assert.equal(validate({ ...good, a: [2147483648] }), false); // beyond Int
  assert.equal(validate({ ...good, p: 'MID' }), false);
  assert.equal(validate({ ...good, p: undefined }), false);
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
  assert.deepEqual(out.properties.a, { type: 'array', items: { type: 'integer', ...int } });
  assert.deepEqual(out.properties.b, nullable({ type: 'array', items: nullable({ type: 'integer', ...int }) }));
  assert.deepEqual(out.properties.c.anyOf[0].items.anyOf[0].items, { type: 'string' });
  assert.deepEqual(out.required, ['a']);
});

test('input objects nest in full, with required fields and no references', () => {
  const out = args('nested');
  const point = {
    type: 'object',
    properties: { x: { type: 'integer', ...int }, y: { type: 'integer', ...int } },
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



