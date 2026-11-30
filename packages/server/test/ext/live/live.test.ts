import type { JSONRPCRequest } from '@modelcontextprotocol/core-internal';
import {
    CLIENT_CAPABILITIES_META_KEY,
    CLIENT_INFO_META_KEY,
    PROTOCOL_VERSION_META_KEY,
    ProtocolErrorCode,
    setNegotiatedProtocolVersion
} from '@modelcontextprotocol/core-internal';
import { describe, expect, it } from 'vitest';

import type { LiveSessionSpec, LiveTrackCapability } from '../../../src/ext/live/index';
import { chooseLiveTransports, grantLiveTracks, LIVE_EXTENSION_ID, LiveExtension } from '../../../src/ext/live/index';
import { invoke } from '../../../src/server/invoke';
import { McpServer } from '../../../src/server/mcp';

const MODERN = '2026-07-28';
let nextId = 1;

async function call(mcp: McpServer, method: string, params: Record<string, unknown>, extensions: Record<string, unknown> = {}) {
    const meta = {
        [PROTOCOL_VERSION_META_KEY]: MODERN,
        [CLIENT_INFO_META_KEY]: { name: 'live-test-client', version: '1.0.0' },
        [CLIENT_CAPABILITIES_META_KEY]: { extensions },
        ...(params['_meta'] as Record<string, unknown> | undefined)
    };
    const message = { jsonrpc: '2.0', id: nextId++, method, params: { ...params, _meta: meta } } as JSONRPCRequest;
    setNegotiatedProtocolVersion(mcp.server, MODERN);
    const response = await invoke(mcp, message, { classification: { era: 'modern', revision: MODERN } });
    return (await response.json()) as { result?: Record<string, unknown>; error?: { code: number; data?: unknown } };
}

const tracks: LiveTrackCapability[] = [
    { id: 'screen', kind: 'video', direction: 'receive', source: 'screen', max: { maxFps: 30, maxWidth: 1920, maxHeight: 1080 } },
    { id: 'log', kind: 'text', direction: 'receive', reliable: true, source: 'log' }
];

function setup() {
    const opened: LiveSessionSpec[] = [];
    const live = new LiveExtension({
        backend: {
            async open(spec) {
                opened.push(spec);
                return {
                    sessionId: 's1',
                    expiresAt: '2026-12-01T10:00:00Z',
                    tracks: spec.bindings.map(b => b.track),
                    transports: spec.transports.map(type => ({
                        type,
                        url: `https://media.example.com/${type}/s1`,
                        credentials: 'omit' as const
                    }))
                };
            }
        }
    });
    const mcp = new McpServer({ name: 'live-test', version: '1.0.0' });
    live.registerLiveTool(mcp, 'watch_screen', { description: 'Show the screen.', summary: 'the screen', tracks });
    live.attach(mcp);
    return { mcp, opened };
}

const declared = { [LIVE_EXTENSION_ID]: { transports: ['whep'] } };

describe('LiveExtension', () => {
    it('declares the extension and annotates live tools', async () => {
        const { mcp } = setup();
        expect(mcp.server.getCapabilities().extensions).toEqual({ [LIVE_EXTENSION_ID]: { transports: ['whep', 'whip'], maxSessions: 4 } });
        const list = await call(mcp, 'tools/list', {}, declared);
        const tool = (list.result?.['tools'] as Array<Record<string, unknown>>)[0];
        expect(tool?.['_meta']).toEqual({
            [LIVE_EXTENSION_ID]: {
                tracks: [
                    { kind: 'video', direction: 'receive' },
                    { kind: 'text', direction: 'receive' }
                ],
                only: true
            }
        });
    });

    it('answers -32021 when the request did not declare the extension', async () => {
        const { mcp, opened } = setup();
        const reply = await call(mcp, 'tools/call', { name: 'watch_screen', arguments: {} });
        expect(reply.error?.code).toBe(ProtocolErrorCode.MissingRequiredClientCapability);
        expect(reply.error?.data).toEqual({ requiredCapabilities: { extensions: { [LIVE_EXTENSION_ID]: {} } } });
        expect(opened).toHaveLength(0);
    });

    it('grants within the live request and returns the live target in _meta only', async () => {
        const { mcp, opened } = setup();
        const reply = await call(
            mcp,
            'tools/call',
            {
                name: 'watch_screen',
                arguments: {},
                _meta: {
                    [LIVE_EXTENSION_ID]: { request: { tracks: [{ kind: 'video', maxFps: 10, maxWidth: 1281 }], maxDurationMs: 5000 } }
                }
            },
            declared
        );
        expect(opened[0]?.ttlMs).toBe(5000);
        expect(opened[0]?.transports).toEqual(['whep']);
        const meta = reply.result?.['_meta'] as Record<string, { sessions: Array<{ tracks: unknown[] }> }> | undefined;
        expect(meta?.[LIVE_EXTENSION_ID]?.sessions[0]?.tracks).toEqual([
            { id: 'screen', kind: 'video', direction: 'receive', reliable: false, granted: { maxFps: 10, maxWidth: 1280, maxHeight: 1080 } }
        ]);
        expect(JSON.stringify(reply.result?.['content'])).not.toContain('media.example.com');
    });

    it('returns isError when no transport fits', async () => {
        const { mcp } = setup();
        const reply = await call(
            mcp,
            'tools/call',
            { name: 'watch_screen', arguments: {} },
            { [LIVE_EXTENSION_ID]: { transports: ['moq'] } }
        );
        expect(reply.result).toMatchObject({ isError: true });
    });
});

describe('negotiation', () => {
    it('respects declared kinds and directions', () => {
        expect(grantLiveTracks(tracks, { transports: [], directions: ['receive'], kinds: ['text'] }).map(t => t.id)).toEqual(['log']);
    });

    it('chooses WHEP for receive-only sessions and WHIP with send tracks', () => {
        expect(chooseLiveTransports(['whep', 'whip'], { transports: ['whep', 'whip'] }, undefined, false)).toEqual(['whep']);
        expect(chooseLiveTransports(['whep', 'whip'], { transports: ['whep', 'whip'] }, undefined, true)).toEqual(['whip']);
    });
});
