import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { NODE_PORTS } from '@graphiteweaver/shared';
import { BaseNode } from '../src/components/nodes/BaseNode';
import {
  formatPortAccessibleLabel,
  formatPortDetail,
  formatPortLabel,
} from '../src/utils/port-labels';

describe('typed port labels (FR-045, SC-014, T091/T092)', () => {
  it('formats a label as Name · type', () => {
    expect(formatPortLabel({ name: 'Task', type: 'string' })).toBe('Task · string');
    expect(formatPortLabel({ name: 'Plan', type: 'object' })).toBe('Plan · object');
  });

  it('keeps the full type and description available for hover/focus', () => {
    const detail = formatPortDetail({
      name: 'Task',
      type: 'string',
      description: 'Clarified task description',
      required: true,
    });
    expect(detail).toContain('Task · string');
    expect(detail).toContain('required');
    expect(detail).toContain('Clarified task description');

    const accessible = formatPortAccessibleLabel(
      { name: 'Task', type: 'string', description: 'Clarified task description' },
      'input'
    );
    expect(accessible).toContain('Task · string');
    expect(accessible).toContain('input port');
    expect(accessible).toContain('Clarified task description');
  });

  it('renders the name and type on every input and output row', () => {
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <BaseNode id="reasoner-1" type="reasoner" data={{ label: 'Reasoner' }} />
      </ReactFlowProvider>
    );
    expect(html).toContain('Task · string');
    expect(html).toContain('Context · string');
    expect(html).toContain('Reasoning · string');
    // The full detail is available through title/aria-label, not only visually.
    expect(html).toContain('Analysis output');
    expect(html).toContain('Task · string — required');
  });

  it('derives _success/_failure/_always variants only for failing types', () => {
    const reasoner = NODE_PORTS.reasoner.outputs.map(port => port.id);
    expect(reasoner).toContain('reasoning_success');
    expect(reasoner).toContain('reasoning_failure');
    expect(reasoner).toContain('reasoning_always');
    expect(
      NODE_PORTS.reasoner.outputs.find(port => port.id === 'reasoning_failure')?.type
    ).toBe('error');

    // FR-049: non-failing types expose only their data ports.
    expect(NODE_PORTS['text-append'].outputs.map(port => port.id)).toEqual(['text']);
    expect(NODE_PORTS['object-to-array'].outputs.map(port => port.id)).toEqual(['output']);
  });

  it('uses the explicit trio for aggregate/routing nodes', () => {
    const fanoutOutputs = NODE_PORTS['array-fanout'].outputs.map(port => port.id);
    expect(fanoutOutputs).toEqual(
      expect.arrayContaining(['item', 'index', 'success', 'failure', 'always'])
    );
    expect(fanoutOutputs.some(id => id.endsWith('_success'))).toBe(false);

    const verificationOutputs = NODE_PORTS.verification.outputs.map(port => port.id);
    expect(verificationOutputs).toEqual(
      expect.arrayContaining(['success', 'failure', 'always', 'confidence', 'error'])
    );
    expect(verificationOutputs.some(id => id.endsWith('_success'))).toBe(false);
  });
});
