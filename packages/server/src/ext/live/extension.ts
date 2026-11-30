import type { ServerContext } from '@modelcontextprotocol/core-internal';
import { CLIENT_CAPABILITIES_META_KEY, MissingRequiredClientCapabilityError } from '@modelcontextprotocol/core-internal';

import type { McpServer } from '../../server/mcp';
import type {
    LiveClientSettings,
    LiveExtensionOptions,
    LiveRequest,
    LiveTarget,
    LiveToolConfig,
    LiveTrack,
    LiveTrackCapability
} from './types';
import { LIVE_EXTENSION_ID } from './types';

const PARAMS = new Set(['maxFps', 'maxWidth', 'maxHeight', 'maxBitrate', 'sampleRate', 'channels']);

/** Reads the client's settings for the extension from a request's capabilities envelope. */
export function liveClientSettings(envelope: Record<string, unknown> | undefined): LiveClientSettings | undefined {
    const caps = envelope?.[CLIENT_CAPABILITIES_META_KEY] as { extensions?: Record<string, unknown> } | undefined;
    const raw = caps?.extensions?.[LIVE_EXTENSION_ID] as Partial<LiveClientSettings> | undefined;
    if (raw === undefined || raw === null || typeof raw !== 'object') return undefined;
    return {
        transports: Array.isArray(raw.transports) ? raw.transports : [],
        directions: Array.isArray(raw.directions) && raw.directions.length > 0 ? raw.directions : ['receive'],
        kinds: Array.isArray(raw.kinds) ? raw.kinds : undefined
    };
}

/** Grants the tracks the client can handle and asked for, each parameter at the smaller ceiling. */
export function grantLiveTracks(caps: LiveTrackCapability[], client: LiveClientSettings, request?: LiveRequest): LiveTrack[] {
    const wanted = request?.tracks ?? [];
    const used = wanted.map(() => false);
    const out: LiveTrack[] = [];
    for (const cap of caps) {
        if (client.kinds && !client.kinds.includes(cap.kind)) continue;
        if (!(client.directions ?? ['receive']).includes(cap.direction)) continue;
        let match: Record<string, unknown> | undefined;
        if (wanted.length > 0) {
            const i = wanted.findIndex((w, j) => !used[j] && w.kind === cap.kind && (w.direction ?? 'receive') === cap.direction);
            if (i === -1) continue;
            used[i] = true;
            match = wanted[i] as unknown as Record<string, unknown>;
        }
        const granted: Record<string, number> = {};
        for (const [name, max] of Object.entries(cap.max ?? {})) {
            const want = match !== undefined && PARAMS.has(name) ? match[name] : undefined;
            granted[name] = typeof want === 'number' && want > 0 && want < max ? want : max;
        }
        out.push({
            id: cap.id,
            kind: cap.kind,
            direction: cap.direction,
            reliable: cap.reliable ?? false,
            ...(cap.label === undefined ? {} : { label: cap.label }),
            ...(Object.keys(granted).length > 0 ? { granted } : {})
        });
    }
    return out;
}

/** Transport types to offer: WHEP for receive-only sessions, WHIP when the client sends a track. */
export function chooseLiveTransports(
    server: string[],
    client: LiveClientSettings,
    request: LiveRequest | undefined,
    hasSend: boolean
): string[] {
    const fits = (t: string) => server.includes(t) && client.transports.includes(t) && t === (hasSend ? 'whip' : 'whep');
    const order = request?.transports?.length ? request.transports : server;
    return [...new Set(order.filter(t => fits(t)))];
}

function errorResult(text: string) {
    return { isError: true, content: [{ type: 'text' as const, text }] };
}

/**
 * The live sessions extension (third-party, experimental): tools that return a live target, a set
 * of timed media and text tracks carried out of band over WebRTC (WHEP or WHIP). The SDK negotiates
 * the session; a {@linkcode LiveBackend} opens it on a media endpoint.
 */
export class LiveExtension {
    readonly id = LIVE_EXTENSION_ID;
    readonly #options: Required<LiveExtensionOptions>;

    constructor(options: LiveExtensionOptions) {
        this.#options = { transports: ['whep', 'whip'], maxSessions: 4, defaultTtlMs: 10 * 60_000, ...options };
    }

    /**
     * Declares the extension on `mcp`. Must run before connecting.
     *
     * @experimental How an extension is wired to a server may change in a minor release.
     */
    attach(mcp: McpServer): void {
        mcp.server.registerCapabilities({
            extensions: { [LIVE_EXTENSION_ID]: { transports: this.#options.transports, maxSessions: this.#options.maxSessions } }
        });
    }

    /** Registers a tool that opens a live session, annotated in its `_meta`. */
    registerLiveTool(mcp: McpServer, name: string, config: LiveToolConfig) {
        const annotation = { tracks: config.tracks.map(t => ({ kind: t.kind, direction: t.direction })), only: true };
        return mcp.registerTool(
            name,
            { title: config.title, description: config.description, _meta: { [LIVE_EXTENSION_ID]: annotation } },
            async ctx => this.#open(config, ctx)
        );
    }

    async #open(config: LiveToolConfig, ctx: ServerContext) {
        const client = liveClientSettings(ctx.mcpReq.envelope as Record<string, unknown> | undefined);
        if (client === undefined) {
            throw new MissingRequiredClientCapabilityError(
                { requiredCapabilities: { extensions: { [LIVE_EXTENSION_ID]: {} } } },
                `Tool requires the ${LIVE_EXTENSION_ID} extension`
            );
        }
        const request = (ctx.mcpReq._meta?.[LIVE_EXTENSION_ID] as { request?: LiveRequest } | undefined)?.request;
        const tracks = grantLiveTracks(config.tracks, client, request).map(t => evenVideoSize(t));
        if (tracks.length === 0) return errorResult('Cannot open a live session: no track the client can handle.');
        const transports = chooseLiveTransports(
            this.#options.transports,
            client,
            request,
            tracks.some(t => t.direction === 'send')
        );
        if (transports.length === 0) return errorResult('Cannot open a live session: no transport type in common with the client.');
        const maxDuration = request?.maxDurationMs;
        const ttlMs =
            maxDuration !== undefined && maxDuration > 0 ? Math.min(this.#options.defaultTtlMs, maxDuration) : this.#options.defaultTtlMs;
        const sources = new Map(config.tracks.map(t => [t.id, t.source]));
        const target: LiveTarget = await this.#options.backend.open({
            bindings: tracks.map(track => ({ track, source: sources.get(track.id) ?? '' })),
            transports,
            ttlMs,
            description: `Live session: ${config.summary}`
        });
        return {
            content: [
                {
                    type: 'text' as const,
                    text: `Live session ${target.sessionId} opened with ${config.summary}. It ends at ${target.expiresAt}.`
                }
            ],
            _meta: { [LIVE_EXTENSION_ID]: { sessions: [target] } }
        };
    }
}

/** Encoders need even sizes; report the sizes actually used. */
function evenVideoSize(track: LiveTrack): LiveTrack {
    if (track.kind !== 'video' || track.granted === undefined) return track;
    const granted = { ...track.granted };
    for (const name of ['maxWidth', 'maxHeight']) {
        const value = granted[name];
        if (value !== undefined) granted[name] = Math.max(64, value - (value % 2));
    }
    return { ...track, granted };
}
