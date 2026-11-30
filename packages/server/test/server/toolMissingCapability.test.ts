import { MissingRequiredClientCapabilityError, ProtocolErrorCode } from '@modelcontextprotocol/core-internal';
import { describe, expect, it } from 'vitest';

import { call, newServer } from '../ext/skills/harness';

describe('tools/call and MissingRequiredClientCapability', () => {
    it('returns -32021 thrown by a tool as a protocol error, not an isError result', async () => {
        const mcp = newServer();
        mcp.registerTool('needs-ext', { description: 'x' }, async () => {
            throw new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { 'example.com/ext': {} } } });
        });
        const reply = await call(mcp, 'tools/call', { name: 'needs-ext', arguments: {} });
        expect(reply.result).toBeUndefined();
        expect(reply.error?.code).toBe(ProtocolErrorCode.MissingRequiredClientCapability);
        expect(reply.error?.data).toEqual({ requiredCapabilities: { extensions: { 'example.com/ext': {} } } });
    });

    it('still wraps other tool errors in an isError result', async () => {
        const mcp = newServer();
        mcp.registerTool('fails', { description: 'x' }, async () => {
            throw new Error('boom');
        });
        const reply = await call(mcp, 'tools/call', { name: 'fails', arguments: {} });
        expect(reply.result).toMatchObject({ isError: true });
    });
});
