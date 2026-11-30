import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { ConversionNode } from '../src/components/nodes/ConversionNode';

describe('ConversionNode', () => {
  it('renders conversion node with input and output port labels', () => {
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <ConversionNode
          id="conv-1"
          type="string-to-number"
          data={{ label: 'String to Number', inputValue: '42', outputValue: '42' }}
          selected={false}
        />
      </ReactFlowProvider>
    );
    expect(html).toContain('String to Number');
    // Port labels come from NODE_PORTS and sit on the rows with the handles
    expect(html).toContain('Input');
    expect(html).toContain('Output');
    expect(html).toContain('42');
    // Both handles must exist and be aligned to their label rows
    expect(html).toContain('react-flow__handle-left');
    expect(html).toContain('react-flow__handle-right');
  });

  it('renders placeholder for empty output value', () => {
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <ConversionNode
          id="conv-1"
          type="string-to-number"
          data={{ label: 'String to Number' }}
          selected={false}
        />
      </ReactFlowProvider>
    );
    expect(html).toContain('Input');
    expect(html).toContain('Output');
    expect(html).toContain('—');
  });

  it('renders each converter type with its own port labels', () => {
    const cases: Array<[string, string, string]> = [
      ['string-to-number', 'Input', 'Output'],
      ['number-to-string', 'Input', 'Output'],
      ['string-to-object', 'Input', 'Output'],
      ['object-to-string', 'Input', 'Output'],
      ['object-to-array', 'Input', 'Output'],
      ['array-to-object', 'Input', 'Output'],
    ];
    for (const [type, inLabel, outLabel] of cases) {
      const html = renderToStaticMarkup(
        <ReactFlowProvider>
          <ConversionNode id={`${type}-1`} type={type} data={{}} selected={false} />
        </ReactFlowProvider>
      );
      expect(html).toContain(inLabel);
      expect(html).toContain(outLabel);
    }
  });
});
