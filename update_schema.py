import json

with open('packages/shared/src/schemas/graph-schema.json') as f:
    data = json.load(f)

edge_def = data['definitions']['edge']
edge_def['properties']['contextMode'] = {
    'type': 'string',
    'enum': ['full', 'lastMessage', 'none', 'custom'],
    'description': 'Controls what execution context flows through this edge'
}
edge_def['properties']['contextKeys'] = {
    'type': 'array',
    'items': {'type': 'string'},
    'description': 'Keys to include when contextMode is custom'
}
edge_def['properties']['includeLastMessage'] = {
    'type': 'boolean',
    'description': 'Whether to include the last execution log message'
}

with open('packages/shared/src/schemas/graph-schema.json', 'w') as f:
    json.dump(data, f, indent=2)