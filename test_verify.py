import asyncio
import os
import sys
import tempfile
import json

sys.path.insert(0, 'packages/backend/src')
from harness.graph.schema import GraphDefinition
from harness.graph.executor import GraphExecutor

async def main():
    root = tempfile.mkdtemp()
    os.makedirs(os.path.join(root, '.harness'), exist_ok=True)
    
    graph_json = {
        "id": "g",
        "name": "g",
        "version": 5,
        "nodes": [
            {"id": "r", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}},
            {
                "id": "v",
                "type": "verification",
                "position": {"x": 1, "y": 0},
                "config": {
                    "question": {
                        "id": "q",
                        "prompt": "ok?",
                        "options": [
                            {"id": "opt-yes", "label": "Yes"},
                            {"id": "opt-no", "label": "No"}
                        ]
                    },
                    "correctOptionId": "opt-yes",
                    "threshold": 0.5,
                    "minConfidence": 0
                },
                "dynamicPorts": {
                    "outputs": [
                        {"id": "opt-yes", "name": "Yes", "type": "any"},
                        {"id": "opt-no", "name": "No", "type": "any"}
                    ]
                }
            },
            {"id": "d", "type": "build-run", "position": {"x": 2, "y": 0}, "config": {"command": "echo hi"}}
        ],
        "edges": [
            {"id": "e1", "source": "r", "target": "v", "sourceHandle": "reasoning", "targetHandle": "context", "condition": "success"},
            {"id": "e2", "source": "v", "target": "d", "sourceHandle": "success", "targetHandle": "command", "condition": "success"}
        ],
        "metadata": {"entryPoints": ["r"]},
        "createdAt": 0,
        "updatedAt": 0
    }
    
    g = GraphDefinition(**graph_json)
    ex = GraphExecutor(root)
    os.makedirs(os.path.join(root, '.harness'), exist_ok=True)
    
    async for m in ex.execute(g, {}, 'run-verify'):
        t = m.type.value if hasattr(m.type, 'value') else m.type
        if t == 'node:completed' and m.payload.get('nodeId') == 'v':
            print('pass', sorted(m.payload.get('outputValues', {}).keys()))
        elif t == 'node:failed' and m.payload.get('nodeId') == 'v':
            print('fail', sorted(m.payload.get('outputValues', {}).keys()))

asyncio.run(main())