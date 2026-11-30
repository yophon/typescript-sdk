/** The extension identifier. */
export const LIVE_EXTENSION_ID = 'io.github.yophon/live';

export type LiveTrackKind = 'video' | 'audio' | 'text' | 'data';
export type LiveDirection = 'receive' | 'send';

/** Settings a client declares under the extension identifier. */
export interface LiveClientSettings {
    transports: string[];
    directions?: LiveDirection[];
    kinds?: LiveTrackKind[];
}

/** One track a client asks for; numeric fields are ceilings. */
export interface LiveTrackRequest {
    kind: LiveTrackKind;
    direction?: LiveDirection;
    maxFps?: number;
    maxWidth?: number;
    maxHeight?: number;
    maxBitrate?: number;
    sampleRate?: number;
    channels?: number;
}

/** The live request a client puts in a `tools/call` request's `_meta`. */
export interface LiveRequest {
    tracks?: LiveTrackRequest[];
    transports?: string[];
    maxDurationMs?: number;
}

/** A track of an open session, as granted. */
export interface LiveTrack {
    id: string;
    kind: LiveTrackKind;
    direction: LiveDirection;
    reliable: boolean;
    granted?: Record<string, number>;
    label?: string;
}

export interface LiveTransportOffer {
    type: string;
    url?: string;
    path?: string;
    headers?: Record<string, string>;
    credentials: 'omit' | 'include';
    iceServers?: { urls: string[]; username?: string; credential?: string }[];
}

/** A live target, returned in a tool result's `_meta`. */
export interface LiveTarget {
    sessionId: string;
    expiresAt: string;
    tracks: LiveTrack[];
    transports: LiveTransportOffer[];
}

/** What a server can provide for one track; `max` holds its ceilings, such as `maxFps`. */
export interface LiveTrackCapability {
    id: string;
    kind: LiveTrackKind;
    direction: LiveDirection;
    reliable?: boolean;
    label?: string;
    max?: Record<string, number>;
    /** Which media source feeds the track, passed to the backend. */
    source: string;
}

/** A session the backend is asked to open. */
export interface LiveSessionSpec {
    bindings: { track: LiveTrack; source: string }[];
    transports: string[];
    ttlMs: number;
    description: string;
}

/** Opens sessions on a media endpoint. The SDK carries no media itself. */
export interface LiveBackend {
    open(spec: LiveSessionSpec): Promise<LiveTarget>;
}

export interface LiveToolConfig {
    title?: string;
    description: string;
    /** Plain words for the session, used in the result text. */
    summary: string;
    tracks: LiveTrackCapability[];
}

export interface LiveExtensionOptions {
    backend: LiveBackend;
    /** Transport types the media endpoint supports. Default `['whep', 'whip']`. */
    transports?: string[];
    maxSessions?: number;
    /** Session lifetime when the request does not ask for less. Default 10 minutes. */
    defaultTtlMs?: number;
}
