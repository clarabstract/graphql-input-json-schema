import {
  getNamedType,
  getNullableType,
  GraphQLNonNull,
  isSpecifiedScalarType,
  type GraphQLScalarType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isScalarType,
  type GraphQLField,
  type GraphQLInputField,
  type GraphQLInputObjectType,
  type GraphQLInputType,
} from 'graphql';

export type JsonSchema = { [key: string]: unknown };

export interface Options {
  /** JSON Schema for custom scalars (and overrides for built-in ones), by scalar name. */
  scalars?: Record<string, JsonSchema>;
}

/** Thrown for an input type that contains itself, which can't be written out in full. */
export class RecursiveInputTypeError extends Error {
  /** The input types entered, outermost first, ending with the one that repeats. */
  readonly path: string[];
  constructor(path: string[]) {
    super(`Input type ${path.at(-1)} contains itself (${path.join(' -> ')}), so it can't be written out without references`);
    this.name = 'RecursiveInputTypeError';
    this.path = path;
  }
}

const builtInScalars: Record<string, JsonSchema> = {
  String: { type: 'string' },
  Int: { type: 'integer', minimum: -2147483648, maximum: 2147483647 },
  Float: { type: 'number' },
  Boolean: { type: 'boolean' },
  ID: { type: 'string' },
};

/** Every schema in the output is a copy, so no result shares objects with another or with the caller's map. */
function scalarSchema(type: GraphQLScalarType, options: Options): JsonSchema {
  const schema = options.scalars?.[type.name] ?? builtInScalars[type.name];
  if (!schema) {
    throw new Error(`No JSON Schema for scalar ${type.name}: add it to options.scalars (a misspelt name would also land here)`);
  }
  return structuredClone(schema);
}
type Member = Pick<GraphQLInputField, 'name' | 'type' | 'description' | 'defaultValue' | 'deprecationReason'>;
/** What the walk carries: the options and the input objects currently being written out. */
interface Walk {
  options: Options;
  open: string[];
}

/** The JSON Schema (2020-12) of a field's arguments: an object that takes exactly those arguments. */
export function describeArguments(field: Pick<GraphQLField<unknown, unknown>, 'args'>, options: Options = {}): JsonSchema {
  return describeMembers(field.args, { options, open: [] });
}

/** The JSON Schema (2020-12) of one input type, written out in full. */
export function describeInputType(type: GraphQLInputType, options: Options = {}): JsonSchema {
  return describeType(type, { options, open: [] });
}

function describeMembers(members: readonly Member[], walk: Walk): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const member of members) {
    properties[member.name] = describeMember(member, walk);
    if (isNonNullType(member.type) && member.defaultValue === undefined) required.push(member.name);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

function describeMember(member: Member, walk: Walk): JsonSchema {
  const schema = describeType(member.type, walk);
  const deprecated = member.deprecationReason !== undefined && member.deprecationReason !== null;
  const description = [member.description, deprecated && `Deprecated: ${member.deprecationReason}`]
    .filter(Boolean)
    .join('\n\n');
  return {
    ...schema,
    ...(description ? { description } : {}),
    ...(deprecated ? { deprecated: true } : {}),
    ...(member.defaultValue !== undefined ? { default: wireValue(member.defaultValue, member.type) } : {}),
  };
}

/** The default as it travels on the wire: enums by name, IDs as strings, custom scalars as they serialize. */
function wireValue(value: unknown, type: GraphQLInputType): unknown {
  if (value === null || value === undefined) return null;
  if (isNonNullType(type)) return wireValue(value, type.ofType);
  if (isListType(type)) return (Array.isArray(value) ? value : [value]).map((item) => wireValue(item, type.ofType));
  if (isInputObjectType(type)) {
    const fields = type.getFields();
    return Object.fromEntries(
      Object.entries(value as object).map(([name, item]) => [name, wireValue(item, fields[name]!.type)]),
    );
  }
  return JSON.parse(JSON.stringify(type.serialize(value)));
}
/** A nullable type also accepts null. Whether the member may be left out is describeMembers' business. */
function describeType(type: GraphQLInputType, walk: Walk): JsonSchema {
  const inner = describeNonNull(getNullableType(type) as GraphQLInputType, walk);
  return isNonNullType(type) ? inner : { anyOf: [inner, { type: 'null' }] };
}

function describeNonNull(type: GraphQLInputType, walk: Walk): JsonSchema {
  if (isListType(type)) return { type: 'array', items: describeType(type.ofType, walk) };

  const named = getNamedType(type);
  let schema: JsonSchema;
  if (isScalarType(named)) schema = scalarSchema(named, walk.options);
  else if (isEnumType(named)) schema = { type: 'string', enum: named.getValues().map((value) => value.name) };
  else schema = describeObject(named as GraphQLInputObjectType, walk);
  const documented = named.description && !isSpecifiedScalarType(named);
  return documented && schema.description === undefined ? { ...schema, description: named.description } : schema;
}

function describeObject(type: GraphQLInputObjectType, walk: Walk): JsonSchema {
  if (walk.open.includes(type.name)) throw new RecursiveInputTypeError([...walk.open, type.name]);
  const inside = { ...walk, open: [...walk.open, type.name] };
  const fields = Object.values(type.getFields());
  if (!type.isOneOf) return describeMembers(fields, inside);

  // Exactly one field is given and it is never null: one branch per field.
  const branches = fields.map((field) => {
    return describeMembers([{ ...field, type: new GraphQLNonNull(getNullableType(field.type)) }], inside);
  });
  return { type: 'object', oneOf: branches.map((branch) => ({ ...branch, required: Object.keys(branch.properties as object) })) };
}






